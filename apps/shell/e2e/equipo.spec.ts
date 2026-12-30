import { expect, test, type Page, type Route } from '@playwright/test';
import {
  CORS_HEADERS,
  DEFAULT_TEST_MEMBERS,
  DEFAULT_TEST_TEAM,
  fulfillJson,
  routeTeamsApi,
  seedAuthenticatedSession,
} from './auth-helpers';

const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

async function getHorizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function routeMembers(
  page: Page,
  handler: (route: Route, teamId: string) => Promise<void>,
): Promise<void> {
  await page.unroute('**/api/v1/teams/*/members');
  await page.route('**/api/v1/teams/*/members', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(route.request().url());
    const match = /\/api\/v1\/teams\/([^/]+)\/members$/.exec(url.pathname);
    const teamId = match?.[1] ? decodeURIComponent(match[1]) : '';
    await handler(route, teamId);
  });
}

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

test.describe('Ver integrantes (mfe-equipo)', () => {
  test('carga el remoto al entrar en Equipo y muestra integrantes con administradores primero', async ({
    page,
  }) => {
    const remoteRequests: string[] = [];
    let membersAuthorization: string | undefined;
    page.on('request', (request) => {
      if (request.url().includes(':4203/')) {
        remoteRequests.push(request.url());
      }
      if (request.url().includes(`/api/v1/teams/${DEFAULT_TEST_TEAM.id}/members`)) {
        membersAuthorization = request.headers()['authorization'];
      }
    });
    await routeTeamsApi(page);

    await page.goto('/dashboard');
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();
    expect(remoteRequests).toEqual([]);

    await page.getByRole('link', { name: 'Equipo', exact: true }).click();
    await expect(page.getByTestId('remote-equipo')).toBeVisible();
    await expect(page.getByTestId('remote-equipo-team')).toContainText('Equipo activo: Hogar');
    await expect(page.getByTestId('equipo-members')).toBeVisible();

    expect(remoteRequests.some((url) => url.includes('/remoteEntry.json'))).toBe(true);
    expect(membersAuthorization).toBe('Bearer e2e-access-token');

    const items = page.getByTestId('equipo-member');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByTestId('equipo-member-name')).toHaveText('Ana Admin');
    await expect(items.nth(0).getByTestId('equipo-member-email')).toHaveText('ana@example.com');
    await expect(items.nth(0).getByTestId('equipo-member-role')).toHaveText('Administrador');
    await expect(items.nth(0).getByTestId('equipo-member-joined')).toContainText('2026');
    await expect(items.nth(0).locator('img')).toHaveAttribute(
      'src',
      DEFAULT_TEST_MEMBERS[0].avatar,
    );

    await expect(items.nth(1).getByTestId('equipo-member-name')).toHaveText('Beto Integrante');
    await expect(items.nth(1).getByTestId('equipo-member-role')).toHaveText('Integrante');
    await expect(items.nth(1).locator('img')).toHaveCount(0);
    await expect(items.nth(1).locator('.member-card__avatar--fallback')).toHaveText('BI');
  });

  test('muestra estado de carga y error 404, y permite reintentar', async ({ page }) => {
    let releaseRetry: (() => void) | undefined;
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    let attempts = 0;
    await routeTeamsApi(page);
    await routeMembers(page, async (route) => {
      attempts += 1;
      if (attempts === 1) {
        await fulfillJson(
          route,
          {
            type: 'about:blank',
            title: 'No encontrado',
            status: 404,
            detail: 'El equipo no existe o no tienes acceso a sus integrantes.',
            requestId: 'req-404',
            code: 'equipo_no_encontrado',
          },
          404,
        );
        return;
      }
      await retryGate;
      await fulfillJson(route, DEFAULT_TEST_MEMBERS);
    });

    await page.goto('/equipo');

    const error = page.getByTestId('equipo-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('no tienes acceso a sus integrantes');
    await expect(page.getByTestId('equipo-retry')).toBeVisible();

    await page.getByTestId('equipo-retry').click();
    await expect(page.getByTestId('equipo-loading')).toBeVisible();
    await expect(page.getByTestId('equipo-loading')).toContainText('Cargando integrantes');

    releaseRetry?.();
    await expect(page.getByTestId('equipo-members')).toBeVisible();
    await expect(error).toHaveCount(0);
    expect(attempts).toBe(2);
  });

  test('recarga los integrantes al cambiar el equipo activo sin recargar la página', async ({
    page,
  }) => {
    const secondTeam = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    const membersByTeam: Record<string, readonly Record<string, unknown>[]> = {
      [DEFAULT_TEST_TEAM.id]: DEFAULT_TEST_MEMBERS,
      [secondTeam.id]: [
        {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Carla Pareja',
          email: 'carla@example.com',
          avatar: null,
          role: 'ADMIN',
          joinedAt: '2026-12-28T09:00:00.000Z',
        },
      ],
    };
    const requestedTeams: string[] = [];
    page.on('request', (request) => {
      const match = /\/api\/v1\/teams\/([^/]+)\/members/.exec(request.url());
      if (match?.[1]) {
        requestedTeams.push(match[1]);
      }
    });

    await routeTeamsApi(page, {
      teams: [{ ...DEFAULT_TEST_TEAM }, secondTeam],
      members: (teamId) => membersByTeam[teamId] ?? [],
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toContainText('Ana Admin');

    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>)['__ftMarker'] = 'sin-recarga';
    });
    await page.getByTestId('team-selector').selectOption(secondTeam.id);

    await expect(page.getByTestId('remote-equipo-team')).toContainText('Equipo activo: Pareja');
    await expect(page.getByTestId('equipo-members')).toContainText('Carla Pareja');
    await expect(page.getByTestId('equipo-members')).not.toContainText('Ana Admin');
    expect(requestedTeams).toContain(secondTeam.id);
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>)['__ftMarker']),
    ).toBe('sin-recarga');
  });

  test('es legible en portrait y landscape sin scroll horizontal', async ({ page }) => {
    await routeTeamsApi(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toBeVisible();
    await expect(page.getByTestId('equipo-member')).toHaveCount(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByTestId('equipo-members')).toBeVisible();
    await expect(page.getByTestId('equipo-member')).toHaveCount(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);

    const cards = page.getByTestId('equipo-member');
    for (let index = 0; index < 2; index += 1) {
      const box = await cards.nth(index).boundingBox();
      expect(box).not.toBeNull();
      if (!box) continue;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(845);
    }
  });
});
