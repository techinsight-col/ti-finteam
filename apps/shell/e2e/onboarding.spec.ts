import { expect, test } from '@playwright/test';
import {
  ACTIVE_TEAM_KEY,
  CORS_HEADERS,
  fulfillJson,
  routeTeamsApi,
  seedAuthenticatedSession,
} from './auth-helpers';

const APP_ORIGIN = 'http://127.0.0.1:4200';
const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

test.beforeEach(async ({ page }) => {
  await seedAuthenticatedSession(page);
  await page.route('**/api/v1/health', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await fulfillJson(route, healthPayload);
  });
});

test.describe('Onboarding de equipo', () => {
  test('un usuario sin equipos ve el onboarding y crea su primer equipo', async ({ page }) => {
    const teams: Record<string, unknown>[] = [];
    const createdBodies: (Record<string, unknown> | null)[] = [];

    await routeTeamsApi(page, {
      teams,
      onCreate: async (route, body) => {
        createdBodies.push(body);
        const team = {
          id: '22222222-2222-4222-8222-222222222222',
          name: String(body?.['name'] ?? ''),
          status: 'ACTIVO',
          role: 'ADMIN',
        };
        teams.push(team);
        await fulfillJson(route, team, 201);
      },
    });

    await page.goto('/dashboard');

    await expect(page).toHaveURL(`${APP_ORIGIN}/onboarding`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Crea tu primer equipo' }),
    ).toBeVisible();
    await expect(page.getByTestId('create-team-submit')).toContainText('Crear equipo');

    await page.getByTestId('team-name').fill('  ab  ');
    await page.getByTestId('create-team-submit').click();
    await expect(page.getByTestId('create-team-error')).toContainText('entre 3 y 60 caracteres');
    expect(createdBodies).toHaveLength(0);

    await page.getByTestId('team-name').fill('  Hogar Finanzas  ');
    await page.getByTestId('create-team-submit').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/dashboard`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Dashboard', exact: true }),
    ).toBeVisible();
    expect(createdBodies).toEqual([{ name: 'Hogar Finanzas' }]);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBe('22222222-2222-4222-8222-222222222222');

    await page.reload();
    await expect(page).toHaveURL(`${APP_ORIGIN}/dashboard`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Dashboard', exact: true }),
    ).toBeVisible();
  });

  test('muestra el error de límite de equipos y permite reintentar', async ({ page }) => {
    await routeTeamsApi(page, {
      teams: [],
      onCreate: async (route) => {
        await fulfillJson(
          route,
          {
            type: 'about:blank',
            title: 'Límite de equipos alcanzado',
            status: 409,
            detail: 'Ya alcanzaste el máximo de 5 equipos activos.',
            requestId: 'req-e2e-409',
            code: 'limite_equipos',
          },
          409,
        );
      },
    });

    await page.goto('/onboarding');
    await page.getByTestId('team-name').fill('Hogar');
    await page.getByTestId('create-team-submit').click();

    await expect(page.getByTestId('create-team-error')).toContainText(
      'máximo de 5 equipos activos',
    );
    await expect(page).toHaveURL(`${APP_ORIGIN}/onboarding`);
    await expect(page.getByTestId('create-team-submit')).toBeEnabled();
  });

  test('permite pegar un enlace de invitación desde el onboarding', async ({ page }) => {
    await routeTeamsApi(page, { teams: [] });
    await page.route('**/api/v1/invitations/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, {
        teamName: 'Hogar Finanzas',
        invitedByName: 'Ana Admin',
        maskedEmail: 'i***@example.com',
        status: 'PENDIENTE',
      });
    });
    await page.goto('/onboarding');

    await expect(page.getByTestId('invite-link-input')).toBeVisible();
    await page.getByTestId('invite-link-input').fill('https://finteam.test/otra-ruta');
    await page.getByTestId('invite-link-submit').click();
    await expect(page.getByTestId('invite-link-error')).toContainText(
      'enlace de invitación válido',
    );
    await expect(page).toHaveURL(`${APP_ORIGIN}/onboarding`);

    const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';
    await page.getByTestId('invite-link-input').fill(`https://finteam.test/invitar/${token}`);
    await page.getByTestId('invite-link-submit').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${token}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hogar Finanzas');
    await expect(page.getByTestId('invitation-team')).toContainText('Hogar Finanzas');
  });
});
