import { expect, test } from '@playwright/test';
import {
  ACTIVE_TEAM_KEY,
  CORS_HEADERS,
  DEFAULT_TEST_TEAM,
  routeTeamsApi,
  seedAuthenticatedSession,
} from './auth-helpers';

const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

const secondTeam = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Pareja',
  status: 'ACTIVO',
  role: 'INTEGRANTE',
} as const;

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/health', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
      body: JSON.stringify(healthPayload),
    });
  });
});

test('cambia el equipo activo, lo recuerda y actualiza todos los remotos sin recargar', async ({
  page,
}) => {
  await seedAuthenticatedSession(page);
  await routeTeamsApi(page, { teams: [{ ...DEFAULT_TEST_TEAM }, { ...secondTeam }] });

  await page.goto('/dashboard');
  const selector = page.getByTestId('team-selector');
  await expect(selector).toBeVisible();
  await expect(selector.locator('option')).toHaveText(['Hogar', 'Pareja']);
  await expect(selector).toHaveValue(DEFAULT_TEST_TEAM.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Hogar');

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>)['__ftMarker'] = 'sin-recarga';
  });

  await selector.selectOption(secondTeam.id);
  await expect(selector).toHaveValue(secondTeam.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Pareja');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
    .toBe(secondTeam.id);
  expect(
    await page.evaluate(() => (window as unknown as Record<string, unknown>)['__ftMarker']),
  ).toBe('sin-recarga');

  await page.getByRole('link', { name: 'Movimientos', exact: true }).click();
  await expect(page.getByTestId('remote-movimientos-team')).toContainText('Equipo activo: Pareja');

  await page.getByTestId('team-selector').selectOption(DEFAULT_TEST_TEAM.id);
  await expect(page.getByTestId('remote-movimientos-team')).toContainText('Equipo activo: Hogar');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
    .toBe(DEFAULT_TEST_TEAM.id);
});

test('restaura el equipo activo guardado y usa el primero si ya no es válido', async ({ page }) => {
  await seedAuthenticatedSession(page, { extraStorage: { [ACTIVE_TEAM_KEY]: secondTeam.id } });
  await routeTeamsApi(page, { teams: [{ ...DEFAULT_TEST_TEAM }, { ...secondTeam }] });

  await page.goto('/dashboard');
  await expect(page.getByTestId('team-selector')).toHaveValue(secondTeam.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Pareja');

  await page.getByTestId('team-selector').selectOption(DEFAULT_TEST_TEAM.id);
  await page.evaluate((key) => localStorage.setItem(key, 'equipo-inexistente'), ACTIVE_TEAM_KEY);
  await page.reload();

  await expect(page.getByTestId('team-selector')).toHaveValue(DEFAULT_TEST_TEAM.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Hogar');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
    .toBe(DEFAULT_TEST_TEAM.id);
});

test('un equipo retirado o cerrado desaparece del selector en la siguiente carga', async ({
  page,
}) => {
  const teams = [{ ...DEFAULT_TEST_TEAM }, { ...secondTeam }];
  await seedAuthenticatedSession(page);
  await routeTeamsApi(page, { teams });

  await page.goto('/dashboard');
  await page.getByTestId('team-selector').selectOption(secondTeam.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Pareja');

  teams.splice(1, 1);
  await page.reload();

  const selector = page.getByTestId('team-selector');
  await expect(selector.locator('option')).toHaveText(['Hogar']);
  await expect(selector).toHaveValue(DEFAULT_TEST_TEAM.id);
  await expect(page.getByTestId('remote-dashboard-team')).toContainText('Equipo activo: Hogar');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
    .toBe(DEFAULT_TEST_TEAM.id);
});
