import { expect, test, type Page, type Route } from '@playwright/test';
import {
  ACTIVE_TEAM_KEY,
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

const invitationResponse = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  teamId: DEFAULT_TEST_TEAM.id,
  email: 'invitado@example.com',
  status: 'PENDIENTE',
  expiresAt: '2027-01-06T12:00:00.000Z',
  link: 'https://finteam.test/invitar/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd',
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

  test('un administrador cambia el rol de un integrante y la lista lo refleja', async ({
    page,
  }) => {
    const target = DEFAULT_TEST_MEMBERS[1];
    let method = '';
    let authorization: string | undefined;
    let body: Record<string, unknown> | null = null;
    let requestedPath = '';
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      method = request.method();
      authorization = request.headers()['authorization'];
      requestedPath = new URL(request.url()).pathname;
      body = request.postDataJSON() as Record<string, unknown>;
      await fulfillJson(route, { ...target, role: 'ADMIN' });
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toBeVisible();
    const selector = page.getByTestId('equipo-member-role-select').nth(1);
    await expect(selector).toHaveValue('INTEGRANTE');

    await selector.selectOption('ADMIN');

    await expect(
      page.getByTestId('equipo-member').nth(1).getByTestId('equipo-member-role'),
    ).toHaveText('Administrador');
    expect(method).toBe('PATCH');
    expect(authorization).toBe('Bearer e2e-access-token');
    expect(requestedPath).toBe(`/api/v1/teams/${DEFAULT_TEST_TEAM.id}/members/${target.id}`);
    expect(body).toEqual({ role: 'ADMIN' });
  });

  test('un administrador cambia su propio rol y la lista lo refleja', async ({ page }) => {
    const target = DEFAULT_TEST_MEMBERS[0];
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, { ...target, role: 'INTEGRANTE' });
    });

    await page.goto('/equipo');
    const selector = page.getByTestId('equipo-member-role-select').nth(0);
    await selector.selectOption('INTEGRANTE');

    await expect(
      page.getByTestId('equipo-member').nth(0).getByTestId('equipo-member-role'),
    ).toHaveText('Integrante');
  });

  test('muestra 409 ultimo_administrador y restaura el selector al fallar el cambio de rol', async ({
    page,
  }) => {
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(
        route,
        {
          type: 'about:blank',
          title: '\u00daltimo administrador',
          status: 409,
          detail: 'El equipo debe conservar al menos un administrador activo.',
          requestId: 'req-409-rol',
          code: 'ultimo_administrador',
        },
        409,
      );
    });

    await page.goto('/equipo');
    const selector = page.getByTestId('equipo-member-role-select').nth(0);
    await selector.selectOption('INTEGRANTE');

    await expect(page.getByTestId('equipo-role-error')).toContainText(
      'El equipo debe conservar al menos un administrador activo.',
    );
    await expect(selector).toHaveValue('ADMIN');
    await expect(
      page.getByTestId('equipo-member').nth(0).getByTestId('equipo-member-role'),
    ).toHaveText('Administrador');
  });

  test('un administrador retira a un integrante tras confirmar y desaparece de la lista', async ({
    page,
  }) => {
    const target = DEFAULT_TEST_MEMBERS[1];
    let method = '';
    let authorization: string | undefined;
    let requestedPath = '';
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      method = request.method();
      authorization = request.headers()['authorization'];
      requestedPath = new URL(request.url()).pathname;
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-member')).toHaveCount(2);
    const beto = page.getByTestId('equipo-member').nth(1);
    await beto.getByTestId('equipo-member-remove').click();

    await expect(beto.getByTestId('equipo-member-remove-confirmation')).toContainText(
      'Beto Integrante',
    );
    expect(method).toBe('');
    await beto.getByTestId('equipo-member-remove-confirm').click();

    await expect(page.getByTestId('equipo-member')).toHaveCount(1);
    await expect(page.getByTestId('equipo-member-name')).toHaveText('Ana Admin');
    expect(method).toBe('DELETE');
    expect(authorization).toBe('Bearer e2e-access-token');
    expect(requestedPath).toBe(`/api/v1/teams/${DEFAULT_TEST_TEAM.id}/members/${target.id}`);
  });

  test('cancelar la confirmación de retiro no envía la petición', async ({ page }) => {
    let deleteRequests = 0;
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      deleteRequests += 1;
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await page.goto('/equipo');
    const beto = page.getByTestId('equipo-member').nth(1);
    await beto.getByTestId('equipo-member-remove').click();
    await beto.getByTestId('equipo-member-remove-cancel').click();

    await expect(page.getByTestId('equipo-member')).toHaveCount(2);
    await expect(beto.getByTestId('equipo-member-remove')).toBeVisible();
    expect(deleteRequests).toBe(0);
  });

  test('muestra 409 ultimo_administrador y conserva al integrante al fallar el retiro', async ({
    page,
  }) => {
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(
        route,
        {
          type: 'about:blank',
          title: '\u00daltimo administrador',
          status: 409,
          detail: 'El equipo debe conservar al menos un administrador activo.',
          requestId: 'req-409-retiro',
          code: 'ultimo_administrador',
        },
        409,
      );
    });

    await page.goto('/equipo');
    const ana = page.getByTestId('equipo-member').nth(0);
    await ana.getByTestId('equipo-member-remove').click();
    await ana.getByTestId('equipo-member-remove-confirm').click();

    await expect(page.getByTestId('equipo-remove-error')).toContainText(
      'El equipo debe conservar al menos un administrador activo.',
    );
    await expect(page.getByTestId('equipo-member')).toHaveCount(2);
    await ana.getByTestId('equipo-member-remove').click();
    await expect(ana.getByTestId('equipo-member-remove-confirm')).toBeVisible();
  });

  test('e2e con dos cuentas: el integrante retirado recibe 404 y el Shell quita el equipo del selector', async ({
    browser,
  }) => {
    const secondTeam = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    let retired = false;

    const adminContext = await browser.newContext();
    const adminPage = await adminContext.newPage();
    await seedAuthenticatedSession(adminPage);
    await adminPage.route('**/api/v1/health', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, healthPayload);
    });
    await routeTeamsApi(adminPage);
    await adminPage.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      retired = true;
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    await seedAuthenticatedSession(memberPage, {
      accessToken: 'member-access-token',
      user: { id: 'user-beto', name: 'Beto Integrante', email: 'beto@example.com' },
      extraStorage: { [ACTIVE_TEAM_KEY]: DEFAULT_TEST_TEAM.id },
    });
    await memberPage.route('**/api/v1/health', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, healthPayload);
    });
    await routeTeamsApi(memberPage, {
      teams: [{ ...DEFAULT_TEST_TEAM, role: 'INTEGRANTE' }, secondTeam],
    });
    await memberPage.route('**/api/v1/me/teams', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(
        route,
        retired ? [secondTeam] : [{ ...DEFAULT_TEST_TEAM, role: 'INTEGRANTE' }, secondTeam],
      );
    });
    await memberPage.route('**/api/v1/teams/*/members', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      if (retired) {
        await fulfillJson(
          route,
          {
            type: 'about:blank',
            title: 'No encontrado',
            status: 404,
            detail: 'El equipo no existe o no tienes acceso a sus integrantes.',
            requestId: 'req-404-retirado',
            code: 'equipo_no_encontrado',
          },
          404,
        );
        return;
      }
      await fulfillJson(route, DEFAULT_TEST_MEMBERS);
    });

    try {
      await adminPage.goto('http://127.0.0.1:4200/equipo');
      await memberPage.goto('http://127.0.0.1:4200/equipo');
      await expect(adminPage.getByTestId('equipo-member')).toHaveCount(2);
      await expect(memberPage.getByTestId('equipo-member')).toHaveCount(2);
      await expect(memberPage.getByTestId('equipo-member-remove')).toHaveCount(0);

      const beto = adminPage.getByTestId('equipo-member').nth(1);
      await beto.getByTestId('equipo-member-remove').click();
      await beto.getByTestId('equipo-member-remove-confirm').click();
      await expect(adminPage.getByTestId('equipo-member')).toHaveCount(1);

      await memberPage.getByRole('link', { name: 'Dashboard', exact: true }).click();
      await expect(memberPage.getByTestId('remote-dashboard')).toBeVisible();
      await memberPage.getByRole('link', { name: 'Equipo', exact: true }).click();
      await expect(memberPage.getByTestId('equipo-error')).toContainText(
        'no tienes acceso a sus integrantes',
      );

      await memberPage.reload();
      const selector = memberPage.getByTestId('team-selector');
      await expect(selector.locator('option')).toHaveText(['Pareja']);
      await expect(selector).toHaveValue(secondTeam.id);
      await expect
        .poll(() => memberPage.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
        .toBe(secondTeam.id);
    } finally {
      await adminContext.close();
      await memberContext.close();
    }
  });

  test('un integrante abandona su equipo activo y el Shell activa el siguiente sin recargar', async ({
    page,
  }) => {
    const secondTeam = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    const membersByTeam: Record<string, readonly Record<string, unknown>[]> = {
      [DEFAULT_TEST_TEAM.id]: [
        DEFAULT_TEST_MEMBERS[0],
        { ...DEFAULT_TEST_MEMBERS[1], role: 'ADMIN' },
      ],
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
    let deleteMethod = '';
    let deletePath = '';
    let deleteAuthorization: string | undefined;

    await routeTeamsApi(page, {
      teams: [{ ...DEFAULT_TEST_TEAM }, secondTeam],
      members: (teamId) => membersByTeam[teamId] ?? [],
    });
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      deleteMethod = request.method();
      deletePath = new URL(request.url()).pathname;
      deleteAuthorization = request.headers()['authorization'];
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toContainText('Ana Admin');
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>)['__ftMarker'] = 'sin-recarga';
    });

    await page.getByTestId('equipo-leave').click();
    await expect(page.getByTestId('equipo-leave-confirmation')).toContainText('Hogar');
    expect(deleteMethod).toBe('');

    await page.getByTestId('equipo-leave-confirm').click();

    const selector = page.getByTestId('team-selector');
    await expect(selector.locator('option')).toHaveText(['Pareja']);
    await expect(selector).toHaveValue(secondTeam.id);
    await expect(page.getByTestId('remote-equipo-team')).toContainText('Equipo activo: Pareja');
    await expect(page.getByTestId('equipo-members')).toContainText('Carla Pareja');
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBe(secondTeam.id);
    expect(deleteMethod).toBe('DELETE');
    expect(deleteAuthorization).toBe('Bearer e2e-access-token');
    expect(deletePath).toBe(
      `/api/v1/teams/${DEFAULT_TEST_TEAM.id}/members/${DEFAULT_TEST_MEMBERS[0].id}`,
    );
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>)['__ftMarker']),
    ).toBe('sin-recarga');
  });

  test('el único integrante ve que debe cerrar el equipo y el último administrador recibe 409 al abandonar', async ({
    page,
  }) => {
    await routeTeamsApi(page, {
      members: () => [DEFAULT_TEST_MEMBERS[0]],
    });
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(
        route,
        {
          type: 'about:blank',
          title: 'Último administrador',
          status: 409,
          detail:
            'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.',
          requestId: 'req-409-abandono',
          code: 'ultimo_administrador',
        },
        409,
      );
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-leave-only-member')).toContainText('cerrar el equipo');

    await page.getByTestId('equipo-leave').click();
    await page.getByTestId('equipo-leave-confirm').click();

    const error = page.getByTestId('equipo-leave-error');
    await expect(error).toContainText('nombrar a otro administrador');
    await expect(error).toContainText('cerrar el equipo');
    const selector = page.getByTestId('team-selector');
    await expect(selector.locator('option')).toHaveText(['Hogar']);
    await expect(selector).toHaveValue(DEFAULT_TEST_TEAM.id);
  });

  test('al abandonar el último equipo el Shell lleva al onboarding', async ({ page }) => {
    await routeTeamsApi(page, {
      members: () => [DEFAULT_TEST_MEMBERS[0], { ...DEFAULT_TEST_MEMBERS[1], role: 'ADMIN' }],
    });
    await page.route('**/api/v1/teams/*/members/*', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await page.goto('/equipo');
    await page.getByTestId('equipo-leave').click();
    await page.getByTestId('equipo-leave-confirm').click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.locator('h1')).toContainText('Crea tu primer equipo');
    await expect(page.getByTestId('team-selector')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBeNull();
  });

  test('un administrador genera una invitación, ve el enlace una sola vez y lo copia', async ({
    page,
  }) => {
    let postedBody: Record<string, unknown> | null = null;
    let postedAuthorization: string | undefined;
    let postedTeamId = '';
    await page.addInitScript(() => {
      const state = { text: null as string | null };
      Object.defineProperty(window, '__copiedInvitationLink', {
        get: () => state.text,
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            state.text = text;
          },
        },
      });
    });
    let created = false;
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/invitations', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      if (request.method() === 'GET') {
        await fulfillJson(
          route,
          created
            ? [
                {
                  id: invitationResponse.id,
                  teamId: DEFAULT_TEST_TEAM.id,
                  email: invitationResponse.email,
                  status: 'PENDIENTE',
                  expiresAt: invitationResponse.expiresAt,
                  createdAt: '2026-12-30T10:00:00.000Z',
                  invitedBy: {
                    id: DEFAULT_TEST_MEMBERS[0].id,
                    name: DEFAULT_TEST_MEMBERS[0].name,
                    email: DEFAULT_TEST_MEMBERS[0].email,
                  },
                },
              ]
            : [],
        );
        return;
      }
      postedAuthorization = request.headers()['authorization'];
      try {
        postedBody = request.postDataJSON() as Record<string, unknown>;
      } catch {
        postedBody = null;
      }
      const url = new URL(request.url());
      postedTeamId = /\/api\/v1\/teams\/([^/]+)\/invitations$/.exec(url.pathname)?.[1] ?? '';
      created = true;
      await fulfillJson(route, invitationResponse, 201);
    });

    await page.goto('/equipo');

    const panel = page.getByTestId('invite-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(
      'El enlace solo funciona con la cuenta de Google del correo invitado',
    );

    await page.getByTestId('invite-email').fill('  Invitado@Example.COM  ');
    await page.getByTestId('invite-submit').click();

    await expect(page.getByTestId('invite-result')).toBeVisible();
    await expect(page.getByTestId('invite-link')).toHaveValue(invitationResponse.link);
    await expect(page.getByTestId('invite-result')).toContainText('invitado@example.com');
    expect(postedAuthorization).toBe('Bearer e2e-access-token');
    expect(postedTeamId).toBe(DEFAULT_TEST_TEAM.id);
    expect(postedBody).toEqual({ email: 'Invitado@Example.COM' });

    await page.getByTestId('invite-copy').click();
    await expect(page.getByTestId('invite-copy')).toHaveText('Copiado');
    expect(
      await page.evaluate(
        () => (window as unknown as Record<string, unknown>)['__copiedInvitationLink'],
      ),
    ).toBe(invitationResponse.link);

    await page.reload();
    await expect(page.getByTestId('invite-panel')).toBeVisible();
    await expect(page.getByTestId('invite-link')).toHaveCount(0);
    await expect(page.getByTestId('invite-result')).toHaveCount(0);
  });

  test('muestra el error de la API al generar una invitación', async ({ page }) => {
    await routeTeamsApi(page);
    await page.route('**/api/v1/teams/*/invitations', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      if (request.method() === 'GET') {
        await fulfillJson(route, []);
        return;
      }
      await fulfillJson(
        route,
        {
          type: 'about:blank',
          title: 'Invitación pendiente',
          status: 409,
          detail: 'Ya existe una invitación pendiente y vigente para ese correo.',
          requestId: 'req-409',
          code: 'invitacion_pendiente',
        },
        409,
      );
    });

    await page.goto('/equipo');
    await page.getByTestId('invite-email').fill('invitado@example.com');
    await page.getByTestId('invite-submit').click();

    await expect(page.getByTestId('invite-error')).toContainText(
      'Ya existe una invitación pendiente y vigente para ese correo.',
    );
    await expect(page.getByTestId('invite-result')).toHaveCount(0);
  });

  test('un administrador lista invitaciones y cancela una pendiente', async ({ page }) => {
    const pendingInvitation = {
      id: invitationResponse.id,
      teamId: DEFAULT_TEST_TEAM.id,
      email: 'invitado@example.com',
      status: 'PENDIENTE',
      expiresAt: '2027-01-06T12:00:00.000Z',
      createdAt: '2026-12-30T10:00:00.000Z',
      invitedBy: {
        id: DEFAULT_TEST_MEMBERS[0].id,
        name: DEFAULT_TEST_MEMBERS[0].name,
        email: DEFAULT_TEST_MEMBERS[0].email,
      },
    };
    const expiredInvitation = {
      ...pendingInvitation,
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      email: 'vencida@example.com',
      status: 'EXPIRADA',
      expiresAt: '2026-12-20T12:00:00.000Z',
      createdAt: '2026-12-13T10:00:00.000Z',
    };
    let cancelled = false;
    let deleteAuthorization: string | undefined;
    let deletedPath = '';
    await routeTeamsApi(page, {
      invitations: () =>
        cancelled
          ? [{ ...pendingInvitation, status: 'CANCELADA' }, expiredInvitation]
          : [pendingInvitation, expiredInvitation],
    });
    await page.route('**/api/v1/teams/*/invitations/*', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      deleteAuthorization = request.headers()['authorization'];
      deletedPath = new URL(request.url()).pathname;
      cancelled = true;
      await fulfillJson(route, {
        id: pendingInvitation.id,
        teamId: pendingInvitation.teamId,
        email: pendingInvitation.email,
        status: 'CANCELADA',
        expiresAt: pendingInvitation.expiresAt,
      });
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('invitations-panel')).toBeVisible();
    const items = page.getByTestId('invitation-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0).getByTestId('invitation-email')).toHaveText('invitado@example.com');
    await expect(items.nth(0).getByTestId('invitation-status')).toHaveText('Pendiente');
    await expect(items.nth(0).getByTestId('invitation-inviter')).toContainText('Ana Admin');
    await expect(items.nth(0).getByTestId('invitation-created')).toContainText('2026');
    await expect(items.nth(0).getByTestId('invitation-expires')).toContainText('2027');
    await expect(items.nth(1).getByTestId('invitation-status')).toHaveText('Expirada');
    await expect(items.nth(1).getByTestId('invitation-cancel')).toHaveCount(0);

    await items.nth(0).getByTestId('invitation-cancel').click();
    await expect(items.nth(0).getByTestId('invitation-status')).toHaveText('Cancelada');
    await expect(items.nth(0).getByTestId('invitation-cancel')).toHaveCount(0);
    expect(deleteAuthorization).toBe('Bearer e2e-access-token');
    expect(deletedPath).toBe(
      `/api/v1/teams/${DEFAULT_TEST_TEAM.id}/invitations/${pendingInvitation.id}`,
    );
  });

  test('un integrante no administrador no ve el formulario ni la lista de invitaciones', async ({
    page,
  }) => {
    await routeTeamsApi(page, {
      teams: [{ ...DEFAULT_TEST_TEAM, role: 'INTEGRANTE' }],
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('remote-equipo')).toBeVisible();
    await expect(page.getByTestId('invite-panel')).toHaveCount(0);
    await expect(page.getByTestId('invitations-panel')).toHaveCount(0);
    await expect(page.getByTestId('equipo-member-role-select')).toHaveCount(0);
    await expect(page.getByTestId('equipo-member-remove')).toHaveCount(0);
    await expect(page.getByTestId('rename-panel')).toHaveCount(0);
    await expect(page.getByTestId('close-panel')).toHaveCount(0);
    await expect(page.getByTestId('equipo-close')).toHaveCount(0);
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

  test('un administrador renombra el equipo y el selector y el remoto lo reflejan sin recargar', async ({
    page,
  }) => {
    let method = '';
    let authorization: string | undefined;
    let requestedPath = '';
    let body: Record<string, unknown> | null = null;
    await routeTeamsApi(page);
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'PATCH' && path === `/api/v1/teams/${DEFAULT_TEST_TEAM.id}`) {
        method = request.method();
        authorization = request.headers()['authorization'];
        requestedPath = path;
        body = request.postDataJSON() as Record<string, unknown>;
      }
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toBeVisible();
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>)['__ftMarker'] = 'sin-recarga';
    });

    const input = page.getByTestId('rename-input');
    await expect(input).toHaveValue('Hogar');
    await input.fill('  Hogar Renombrado  ');
    await page.getByTestId('rename-submit').click();

    await expect(page.getByTestId('rename-success')).toContainText('Nombre actualizado');
    await expect(page.getByTestId('remote-equipo-team')).toContainText(
      'Equipo activo: Hogar Renombrado',
    );
    await expect(page.getByTestId('team-selector').locator('option')).toHaveText([
      'Hogar Renombrado',
    ]);
    await expect(input).toHaveValue('Hogar Renombrado');
    expect(method).toBe('PATCH');
    expect(authorization).toBe('Bearer e2e-access-token');
    expect(requestedPath).toBe(`/api/v1/teams/${DEFAULT_TEST_TEAM.id}`);
    expect(body).toEqual({ name: 'Hogar Renombrado' });
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>)['__ftMarker']),
    ).toBe('sin-recarga');
  });

  test('el formulario de renombrado valida en cliente y muestra errores de la API', async ({
    page,
  }) => {
    let patchRequests = 0;
    let rejectWithError = false;
    const updated: Record<string, unknown>[] = [];
    await routeTeamsApi(page, {
      onUpdate: async (route, body, request) => {
        patchRequests += 1;
        updated.push(body ?? {});
        if (rejectWithError) {
          await fulfillJson(
            route,
            {
              type: 'about:blank',
              title: 'Equipo cerrado',
              status: 409,
              detail: 'El equipo está cerrado y no admite cambios.',
              requestId: 'req-409-cerrado',
              code: 'equipo_cerrado',
            },
            409,
          );
          return;
        }
        if (request.method() === 'OPTIONS') {
          await route.fulfill({ status: 204, headers: CORS_HEADERS });
          return;
        }
        await fulfillJson(route, {
          ...DEFAULT_TEST_TEAM,
          name: typeof body?.['name'] === 'string' ? body['name'] : DEFAULT_TEST_TEAM.name,
        });
      },
    });

    await page.goto('/equipo');
    const input = page.getByTestId('rename-input');
    await input.fill('  ab  ');
    await page.getByTestId('rename-submit').click();
    await expect(page.getByTestId('rename-error')).toContainText('entre 3 y 60 caracteres');
    expect(patchRequests).toBe(0);

    rejectWithError = true;
    await input.fill('Otro Nombre');
    await page.getByTestId('rename-submit').click();
    await expect(page.getByTestId('rename-error')).toContainText(
      'El equipo está cerrado y no admite cambios.',
    );
    await expect(page.getByTestId('rename-success')).toHaveCount(0);
    await expect(page.getByTestId('remote-equipo-team')).toContainText('Equipo activo: Hogar');
    expect(patchRequests).toBe(1);
    expect(updated).toEqual([{ name: 'Otro Nombre' }]);
  });

  test('un administrador cierra el equipo escribiendo su nombre y el Shell activa el siguiente', async ({
    page,
  }) => {
    const secondTeam = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    let method = '';
    let authorization: string | undefined;
    let requestedPath = '';
    let body: Record<string, unknown> | null = null;
    await routeTeamsApi(page, {
      teams: [{ ...DEFAULT_TEST_TEAM }, secondTeam],
      members: (teamId) =>
        teamId === secondTeam.id
          ? [
              {
                id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
                name: 'Carla Pareja',
                email: 'carla@example.com',
                avatar: null,
                role: 'ADMIN',
                joinedAt: '2026-12-28T09:00:00.000Z',
              },
            ]
          : DEFAULT_TEST_MEMBERS,
    });
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (request.method() === 'PATCH' && path === `/api/v1/teams/${DEFAULT_TEST_TEAM.id}`) {
        method = request.method();
        authorization = request.headers()['authorization'];
        requestedPath = path;
        body = request.postDataJSON() as Record<string, unknown>;
      }
    });

    await page.goto('/equipo');
    await expect(page.getByTestId('equipo-members')).toContainText('Ana Admin');
    await expect(page.getByTestId('rename-input')).toHaveValue('Hogar');
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>)['__ftMarker'] = 'sin-recarga';
    });

    await page.getByTestId('equipo-close').click();
    await expect(page.getByTestId('equipo-close-confirmation')).toContainText('Hogar');
    expect(method).toBe('');

    await page.getByTestId('equipo-close-input').fill('Otro Nombre');
    await page.getByTestId('equipo-close-confirm').click();
    await expect(page.getByTestId('equipo-close-error')).toContainText('nombre exacto');
    expect(method).toBe('');

    await page.getByTestId('equipo-close-input').fill('  Hogar  ');
    await page.getByTestId('equipo-close-confirm').click();

    await expect(page.getByTestId('remote-equipo-team')).toContainText('Equipo activo: Pareja');
    await expect(page.getByTestId('rename-panel')).toHaveCount(0);
    await expect(page.getByTestId('close-panel')).toHaveCount(0);
    await expect(page.getByTestId('equipo-members')).toContainText('Carla Pareja');
    const selector = page.getByTestId('team-selector');
    await expect(selector.locator('option')).toHaveText(['Pareja']);
    await expect(selector).toHaveValue(secondTeam.id);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBe(secondTeam.id);
    expect(method).toBe('PATCH');
    expect(authorization).toBe('Bearer e2e-access-token');
    expect(requestedPath).toBe(`/api/v1/teams/${DEFAULT_TEST_TEAM.id}`);
    expect(body).toEqual({ status: 'CERRADO', name: 'Hogar' });
    expect(
      await page.evaluate(() => (window as unknown as Record<string, unknown>)['__ftMarker']),
    ).toBe('sin-recarga');
  });

  test('al cerrar el último equipo el Shell lleva al onboarding', async ({ page }) => {
    await routeTeamsApi(page);

    await page.goto('/equipo');
    await page.getByTestId('equipo-close').click();
    await page.getByTestId('equipo-close-cancel').click();
    await expect(page.getByTestId('equipo-close-confirmation')).toHaveCount(0);

    await page.getByTestId('equipo-close').click();
    await page.getByTestId('equipo-close-input').fill('Hogar');
    await page.getByTestId('equipo-close-confirm').click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.locator('h1')).toContainText('Crea tu primer equipo');
    await expect(page.getByTestId('team-selector')).toHaveCount(0);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBeNull();
  });
});
