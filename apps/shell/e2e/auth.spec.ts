import { expect, test } from '@playwright/test';
import {
  ACTIVE_TEAM_KEY,
  AUTH_PKCE_KEY,
  AUTH_RETURN_URL_KEY,
  AUTH_SESSION_KEY,
  CORS_HEADERS,
  fulfillJson,
  routeSupabaseToken,
  routeTeamsApi,
  routeTestRuntimeConfig,
  seedAuthenticatedSession,
  tokenResponsePayload,
} from './auth-helpers';

const APP_ORIGIN = 'http://127.0.0.1:4200';
const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};
const unauthorizedProblem = {
  type: 'about:blank',
  title: 'Token expirado',
  status: 401,
  detail: 'El token de acceso ha expirado.',
  requestId: 'req-e2e-401',
  code: 'token_expirado',
};

test.describe('Autenticación del Shell', () => {
  test.beforeEach(async ({ page }) => {
    await routeTeamsApi(page);
  });

  test('un visitante sin sesión va al login y vuelve a la ruta pedida tras entrar con Google', async ({
    page,
  }) => {
    await routeTestRuntimeConfig(page);

    let authorizeUrl: URL | null = null;
    await page.route('**/auth/v1/authorize**', async (route) => {
      authorizeUrl = new URL(route.request().url());
      await route.fulfill({
        status: 302,
        headers: { location: `${APP_ORIGIN}/?code=e2e-auth-code` },
      });
    });

    let tokenBody: Record<string, unknown> | null = null;
    await routeSupabaseToken(page, async (route, body) => {
      tokenBody = body;
      await fulfillJson(route, tokenResponsePayload());
    });

    await page.goto('/calendario');

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inicia sesión en FinTeam' }),
    ).toBeVisible();
    await expect(page.getByTestId('google-login')).toContainText('Continuar con Google');

    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/calendario`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Calendario', exact: true }),
    ).toBeVisible();

    expect(authorizeUrl).not.toBeNull();
    const params = (authorizeUrl as URL | null)?.searchParams;
    expect(params?.get('provider')).toBe('google');
    expect(params?.get('redirect_to')).toBe(APP_ORIGIN);
    expect(params?.get('code_challenge_method')).toBe('s256');
    expect(params?.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43,}$/);

    expect(tokenBody).toMatchObject({ auth_code: 'e2e-auth-code' });
    expect(typeof tokenBody?.code_verifier).toBe('string');
    expect((tokenBody?.code_verifier as string).length).toBeGreaterThanOrEqual(43);

    expect(page.url()).not.toContain('?');
    expect(page.url()).not.toContain('#');
    expect(page.url()).not.toContain('code=');
    await expect(page.getByTestId('current-user')).toContainText('Ana Prueba');

    const stored = await page.evaluate(
      ([sessionKey, pkceKey, returnKey]) => ({
        session: localStorage.getItem(sessionKey),
        pkce: localStorage.getItem(pkceKey),
        returnUrl: localStorage.getItem(returnKey),
      }),
      [AUTH_SESSION_KEY, AUTH_PKCE_KEY, AUTH_RETURN_URL_KEY],
    );
    expect(stored.session).not.toBeNull();
    expect(JSON.parse(stored.session as string)).toMatchObject({
      accessToken: 'e2e-access-token',
      refreshToken: 'e2e-refresh-token',
    });
    expect(stored.pkce).toBeNull();
    expect(stored.returnUrl).toBeNull();
  });

  test('cancelar en Google muestra un mensaje claro y permite reintentar', async ({ page }) => {
    await routeTestRuntimeConfig(page);

    let authorizeAttempts = 0;
    await page.route('**/auth/v1/authorize**', async (route) => {
      authorizeAttempts += 1;
      if (authorizeAttempts === 1) {
        await route.fulfill({
          status: 302,
          headers: {
            location: `${APP_ORIGIN}/?error=access_denied&error_code=oauth_cancelled&error_description=User+denied+access`,
          },
        });
        return;
      }

      await route.fulfill({
        status: 302,
        headers: { location: `${APP_ORIGIN}/?code=retry-code` },
      });
    });
    await routeSupabaseToken(page, async (route) => {
      await fulfillJson(route, tokenResponsePayload({ access_token: 'retry-access-token' }));
    });

    await page.goto('/login');
    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    const error = page.getByTestId('login-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('Cancelaste el inicio de sesión con Google');
    expect(page.url()).not.toContain('error=');
    await expect(page.getByTestId('google-login')).toBeEnabled();

    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/dashboard`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Dashboard', exact: true }),
    ).toBeVisible();
    expect(authorizeAttempts).toBe(2);
  });

  test('si falla el canje del código muestra un mensaje claro y permite reintentar', async ({
    page,
  }) => {
    await routeTestRuntimeConfig(page);
    await page.route('**/auth/v1/authorize**', async (route) => {
      await route.fulfill({
        status: 302,
        headers: { location: `${APP_ORIGIN}/?code=broken-code` },
      });
    });
    await routeSupabaseToken(page, async (route) => {
      await fulfillJson(route, { error: 'invalid_grant' }, 400);
    });

    await page.goto('/login');
    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    const error = page.getByTestId('login-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('No se pudo completar el inicio de sesión con Google');
    expect(page.url()).not.toContain('code=');
    await expect(page.getByTestId('google-login')).toBeEnabled();
    await expect(page.getByTestId('google-login')).toContainText('Continuar con Google');
  });

  test('recupera la sesión al recargar o reabrir la PWA sin pedir login', async ({
    page,
    context,
  }) => {
    await seedAuthenticatedSession(page, {
      user: { name: 'Ana Prueba' },
      extraStorage: { [ACTIVE_TEAM_KEY]: 'equipo-1' },
    });

    await page.goto('/configuracion');
    await expect(page).toHaveURL(`${APP_ORIGIN}/configuracion`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('current-user')).toContainText('Ana Prueba');

    await page.reload();
    await expect(page).toHaveURL(`${APP_ORIGIN}/configuracion`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();

    const reopened = await context.newPage();
    try {
      await reopened.goto('/calendario');
      await expect(reopened).toHaveURL(`${APP_ORIGIN}/calendario`);
      await expect(
        reopened.getByRole('heading', { level: 1, name: 'Calendario', exact: true }),
      ).toBeVisible();
    } finally {
      await reopened.close();
    }
  });

  test('cerrar sesión borra la sesión local y el equipo activo y vuelve al login', async ({
    page,
  }) => {
    let logoutAuthorization: string | undefined;
    await page.route('**/auth/v1/logout**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      logoutAuthorization = request.headers()['authorization'];
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await seedAuthenticatedSession(page, {
      extraStorage: {
        [ACTIVE_TEAM_KEY]: 'equipo-123',
        [AUTH_RETURN_URL_KEY]: '/configuracion',
      },
    });

    await page.goto('/configuracion');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();

    await page.getByTestId('logout').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inicia sesión en FinTeam' }),
    ).toBeVisible();

    const storage = await page.evaluate(
      ([sessionKey, teamKey, returnKey, pkceKey]) => ({
        session: localStorage.getItem(sessionKey),
        activeTeam: localStorage.getItem(teamKey),
        returnUrl: localStorage.getItem(returnKey),
        pkce: localStorage.getItem(pkceKey),
      }),
      [AUTH_SESSION_KEY, ACTIVE_TEAM_KEY, AUTH_RETURN_URL_KEY, AUTH_PKCE_KEY],
    );
    expect(storage).toEqual({
      session: null,
      activeTeam: null,
      returnUrl: null,
      pkce: null,
    });
    await expect.poll(() => logoutAuthorization).toBe('Bearer e2e-access-token');

    await page.goto('/dashboard');
    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
  });

  test('renueva el token por vencer en segundo plano sin sacar al usuario', async ({ page }) => {
    await seedAuthenticatedSession(page, {
      accessToken: 'soon-to-expire-token',
      refreshToken: 'e2e-refresh-token',
      expiresAt: Date.now() + 61_000,
    });

    let refreshBody: Record<string, unknown> | null = null;
    await routeSupabaseToken(page, async (route, body) => {
      refreshBody = body;
      await fulfillJson(
        route,
        tokenResponsePayload({
          access_token: 'renewed-access-token',
          refresh_token: 'renewed-refresh-token',
        }),
      );
    });

    await page.goto('/configuracion');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();

    await expect
      .poll(async () => {
        const stored = await page.evaluate((key) => localStorage.getItem(key), AUTH_SESSION_KEY);
        return stored ? JSON.parse(stored).accessToken : null;
      })
      .toBe('renewed-access-token');

    expect(refreshBody).toEqual({ refresh_token: 'e2e-refresh-token' });
    await expect(page).toHaveURL(`${APP_ORIGIN}/configuracion`);
    await expect(page.getByTestId('current-user')).toContainText('Ana Prueba');
  });

  test('si no puede renovar el token vuelve al login y limpia la sesión y el equipo activo', async ({
    page,
  }) => {
    await seedAuthenticatedSession(page, {
      expiresAt: Date.now() + 61_000,
      extraStorage: { [ACTIVE_TEAM_KEY]: 'equipo-123' },
    });
    await routeSupabaseToken(page, async (route) => {
      await fulfillJson(route, { error: 'invalid_grant' }, 400);
    });

    await page.goto('/configuracion');

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    await expect(page.getByTestId('login-error')).toContainText('Tu sesión expiró');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Inicia sesión en FinTeam' }),
    ).toBeVisible();

    const storage = await page.evaluate(
      ([sessionKey, teamKey]) => ({
        session: localStorage.getItem(sessionKey),
        activeTeam: localStorage.getItem(teamKey),
      }),
      [AUTH_SESSION_KEY, ACTIVE_TEAM_KEY],
    );
    expect(storage).toEqual({ session: null, activeTeam: null });
  });

  test('ante un 401 de la API renueva el token una vez, reintenta y mantiene la sesión', async ({
    page,
  }) => {
    await seedAuthenticatedSession(page, {
      accessToken: 'expired-access-token',
      refreshToken: 'e2e-refresh-token',
    });

    const seenAuthorizations: (string | undefined)[] = [];
    await page.route('**/api/v1/health', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      const authorization = request.headers()['authorization'];
      seenAuthorizations.push(authorization);
      if (authorization === 'Bearer expired-access-token') {
        await fulfillJson(route, unauthorizedProblem, 401);
        return;
      }
      await fulfillJson(route, healthPayload);
    });

    let refreshCount = 0;
    await routeSupabaseToken(page, async (route, body) => {
      refreshCount += 1;
      expect(body).toEqual({ refresh_token: 'e2e-refresh-token' });
      await fulfillJson(
        route,
        tokenResponsePayload({
          access_token: 'renewed-access-token',
          refresh_token: 'renewed-refresh-token',
        }),
      );
    });

    await page.goto('/configuracion');

    await expect(page.getByTestId('api-status')).toHaveAttribute('data-state', 'ok');
    await expect(page).toHaveURL(`${APP_ORIGIN}/configuracion`);
    await expect(page.getByTestId('current-user')).toContainText('Ana Prueba');
    expect(seenAuthorizations).toEqual([
      'Bearer expired-access-token',
      'Bearer renewed-access-token',
    ]);
    expect(refreshCount).toBe(1);

    const stored = await page.evaluate((key) => localStorage.getItem(key), AUTH_SESSION_KEY);
    expect(JSON.parse(stored as string)).toMatchObject({
      accessToken: 'renewed-access-token',
      refreshToken: 'renewed-refresh-token',
    });
  });

  test('si el 401 persiste tras renovar, cierra la sesión y vuelve al login', async ({ page }) => {
    await seedAuthenticatedSession(page, {
      accessToken: 'expired-access-token',
      extraStorage: { [ACTIVE_TEAM_KEY]: 'equipo-123' },
    });

    await page.route('**/api/v1/health', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, unauthorizedProblem, 401);
    });

    let refreshCount = 0;
    await routeSupabaseToken(page, async (route) => {
      refreshCount += 1;
      await fulfillJson(
        route,
        tokenResponsePayload({
          access_token: 'renewed-access-token',
          refresh_token: 'renewed-refresh-token',
        }),
      );
    });

    await page.goto('/configuracion');

    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    await expect(page.getByTestId('login-error')).toContainText('Tu sesión expiró');
    expect(refreshCount).toBe(1);

    const storage = await page.evaluate(
      ([sessionKey, teamKey]) => ({
        session: localStorage.getItem(sessionKey),
        activeTeam: localStorage.getItem(teamKey),
      }),
      [AUTH_SESSION_KEY, ACTIVE_TEAM_KEY],
    );
    expect(storage).toEqual({ session: null, activeTeam: null });
  });

  test('el login es legible sin scroll horizontal en portrait y landscape', async ({ page }) => {
    await routeTestRuntimeConfig(page);

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/login');
      await expect(page.getByTestId('google-login')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
});
