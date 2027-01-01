import { expect, test } from '@playwright/test';
import {
  ACTIVE_TEAM_KEY,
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
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';
const EXPIRED_TOKEN = 'E'.repeat(43);
const summary = {
  teamName: 'Hogar Finanzas',
  invitedByName: 'Ana Admin',
  maskedEmail: 'i***@example.com',
  status: 'PENDIENTE',
};
const acceptedTeam = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Hogar Finanzas',
  status: 'ACTIVO',
  role: 'INTEGRANTE',
};

function invitationRoutePattern(): RegExp {
  return new RegExp(`/api/v1/invitations/${TOKEN.replace(/[-_]/g, (char) => `\\${char}`)}$`);
}

test.describe('Consulta pública de invitación', () => {
  test.beforeEach(async ({ page }) => {
    await routeTestRuntimeConfig(page);
    await routeTeamsApi(page);
  });

  test('muestra el resumen sin sesión, inicia con Google y vuelve a la misma pantalla', async ({
    page,
  }) => {
    const apiRequests: { url: string; referer?: string; authorization?: string }[] = [];
    await page.route('**/api/v1/invitations/**', async (route) => {
      const request = route.request();
      apiRequests.push({
        url: request.url(),
        ...(request.headers()['referer'] === undefined
          ? {}
          : { referer: request.headers()['referer'] }),
        ...(request.headers()['authorization'] === undefined
          ? {}
          : { authorization: request.headers()['authorization'] }),
      });
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, summary);
    });

    let authorizeHeaders: Record<string, string> = {};
    await page.route('**/auth/v1/authorize**', async (route) => {
      authorizeHeaders = route.request().headers();
      await route.fulfill({
        status: 302,
        headers: { location: `${APP_ORIGIN}/?code=e2e-invitation-code` },
      });
    });
    await routeSupabaseToken(page, async (route) => {
      await fulfillJson(route, tokenResponsePayload());
    });

    await page.goto(`/invitar/${TOKEN}`);

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hogar Finanzas');
    await expect(page.getByTestId('invitation-team')).toContainText('Hogar Finanzas');
    await expect(page.getByTestId('invitation-inviter')).toContainText('Ana Admin');
    await expect(page.getByTestId('invitation-email')).toContainText('i***@example.com');
    await expect(page.getByTestId('invitation-status')).toContainText('PENDIENTE');
    await expect(page.getByTestId('invitation-authenticated')).toHaveCount(0);
    await expect(page.getByTestId('google-login')).toContainText('Continuar con Google');

    expect(await page.locator('meta[name="referrer"]').getAttribute('content')).toBe('no-referrer');
    expect(apiRequests).toHaveLength(1);
    expect(apiRequests[0]?.url).toContain(`/api/v1/invitations/${TOKEN}`);
    expect(apiRequests[0]?.referer).toBeUndefined();
    expect(apiRequests[0]?.authorization).toBeUndefined();

    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${TOKEN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hogar Finanzas');
    await expect(page.getByTestId('current-user')).toContainText('Ana Prueba');
    await expect(page.getByTestId('invitation-authenticated')).toBeVisible();
    await expect(page.getByTestId('google-login')).toHaveCount(0);

    expect(authorizeHeaders['referer']).toBeUndefined();
    expect(JSON.stringify(authorizeHeaders)).not.toContain(TOKEN);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), AUTH_RETURN_URL_KEY))
      .toBeNull();
  });

  test('acepta la invitación autenticada, activa el equipo y navega al dashboard', async ({
    page,
  }) => {
    await seedAuthenticatedSession(page);
    await routeTeamsApi(page, { teams: [acceptedTeam] });

    let acceptCalls = 0;
    let releaseAccept: (() => void) | undefined;
    const acceptGate = new Promise<void>((resolve) => {
      releaseAccept = resolve;
    });
    await page.route('**/api/v1/invitations/**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'GET' && pathname.endsWith(`/invitations/${TOKEN}`)) {
        await fulfillJson(route, summary);
        return;
      }
      if (request.method() === 'POST' && pathname.endsWith(`/invitations/${TOKEN}/accept`)) {
        acceptCalls += 1;
        expect(request.headers()['authorization']).toBe('Bearer e2e-access-token');
        await acceptGate;
        await fulfillJson(route, { status: 'ACEPTADA', team: acceptedTeam });
        return;
      }
      await fulfillJson(route, { message: 'not found' }, 404);
    });

    await page.goto(`/invitar/${TOKEN}`);
    await expect(page.getByTestId('invitation-accept')).toBeVisible();
    await expect(page.getByTestId('invitation-reject')).toBeVisible();

    await page.getByTestId('invitation-accept').dblclick();
    await expect.poll(() => acceptCalls).toBe(1);
    releaseAccept?.();

    await expect(page).toHaveURL(`${APP_ORIGIN}/dashboard`);
    await expect(page.getByTestId('team-selector')).toHaveValue(acceptedTeam.id);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBe(acceptedTeam.id);
    expect(acceptCalls).toBe(1);
  });

  test('rechaza la invitación autenticada sin activar ni crear un equipo', async ({ page }) => {
    await seedAuthenticatedSession(page);
    let rejectCalls = 0;
    await page.route('**/api/v1/invitations/**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'GET' && pathname.endsWith(`/invitations/${TOKEN}`)) {
        await fulfillJson(route, summary);
        return;
      }
      if (request.method() === 'POST' && pathname.endsWith(`/invitations/${TOKEN}/reject`)) {
        rejectCalls += 1;
        expect(request.headers()['authorization']).toBe('Bearer e2e-access-token');
        await fulfillJson(route, { status: 'RECHAZADA' });
        return;
      }
      await fulfillJson(route, { message: 'not found' }, 404);
    });

    await page.goto(`/invitar/${TOKEN}`);
    await page.getByTestId('invitation-reject').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${TOKEN}`);
    await expect(page.getByTestId('invitation-gone-title')).toContainText('Invitación rechazada');
    await expect(page.getByTestId('invitation-gone-status')).toContainText('RECHAZADA');
    expect(rejectCalls).toBe(1);
    const stored = await page.evaluate(
      ([teamKey, sessionKey]) => ({
        activeTeam: localStorage.getItem(teamKey),
        session: localStorage.getItem(sessionKey),
      }),
      [ACTIVE_TEAM_KEY, AUTH_SESSION_KEY],
    );
    expect(stored.activeTeam).toBeNull();
    expect(stored.session).not.toBeNull();
  });

  test('dos cuentas de Google: un correo distinto recibe 403 enmascarado, cierra sesión y la cuenta correcta acepta', async ({
    page,
  }) => {
    await routeTeamsApi(page, { teams: [acceptedTeam] });

    const acceptAuthorizations: string[] = [];
    await page.route('**/api/v1/invitations/**', async (route) => {
      const request = route.request();
      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      const pathname = new URL(request.url()).pathname;
      if (request.method() === 'GET' && pathname.endsWith(`/invitations/${TOKEN}`)) {
        await fulfillJson(route, summary);
        return;
      }
      if (request.method() === 'POST' && pathname.endsWith(`/invitations/${TOKEN}/accept`)) {
        const authorization = request.headers()['authorization'] ?? '';
        acceptAuthorizations.push(authorization);
        if (authorization === 'Bearer token-otro') {
          await fulfillJson(
            route,
            {
              type: 'about:blank',
              title: 'Correo no coincide',
              status: 403,
              detail: 'La invitación fue enviada a otro correo electrónico.',
              instance: '/api/v1/invitations/{token}',
              requestId: 'req-e2e-403',
              code: 'correo_no_coincide',
              maskedEmail: 'i***@example.com',
            },
            403,
          );
          return;
        }
        if (authorization === 'Bearer token-bueno') {
          await fulfillJson(route, { status: 'ACEPTADA', team: acceptedTeam });
          return;
        }
        await fulfillJson(
          route,
          {
            type: 'about:blank',
            title: 'No autorizado',
            status: 401,
            detail: 'Token inválido.',
            instance: '/api/v1/invitations/{token}',
            requestId: 'req-e2e-401',
            code: 'token_invalido',
          },
          401,
        );
        return;
      }
      await fulfillJson(route, { message: 'not found' }, 404);
    });

    let authorizeAttempts = 0;
    await page.route('**/auth/v1/authorize**', async (route) => {
      authorizeAttempts += 1;
      await route.fulfill({
        status: 302,
        headers: {
          location: `${APP_ORIGIN}/?code=${authorizeAttempts === 1 ? 'code-otro' : 'code-bueno'}`,
        },
      });
    });
    await routeSupabaseToken(page, async (route, body) => {
      if (body?.['auth_code'] === 'code-otro') {
        await fulfillJson(
          route,
          tokenResponsePayload({
            access_token: 'token-otro',
            refresh_token: 'refresh-otro',
            user: {
              id: 'user-otro',
              email: 'otro@example.com',
              user_metadata: { full_name: 'Otro Usuario' },
            },
          }),
        );
        return;
      }
      await fulfillJson(
        route,
        tokenResponsePayload({
          access_token: 'token-bueno',
          refresh_token: 'refresh-bueno',
          user: {
            id: 'user-bueno',
            email: 'invitada@example.com',
            user_metadata: { full_name: 'Invitada Correcta' },
          },
        }),
      );
    });
    await page.route('**/auth/v1/logout**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
    });

    await page.goto(`/invitar/${TOKEN}`);
    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${TOKEN}`);
    await expect(page.getByTestId('current-user')).toContainText('Otro Usuario');
    await page.getByTestId('invitation-accept').click();

    await expect(page.getByTestId('invitation-mismatch')).toBeVisible();
    await expect(page.getByTestId('invitation-mismatch-email')).toContainText('i***@example.com');
    await expect(page.getByTestId('invitation-accept')).toHaveCount(0);
    expect(acceptAuthorizations).toEqual(['Bearer token-otro']);

    await page.getByTestId('invitation-sign-out').click();
    await expect(page).toHaveURL(`${APP_ORIGIN}/login`);
    expect(await page.evaluate((key) => localStorage.getItem(key), AUTH_SESSION_KEY)).toBeNull();

    await page.goto(`/invitar/${TOKEN}`);
    await expect(page.getByTestId('google-login')).toBeVisible();
    await page.getByTestId('google-login').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/invitar/${TOKEN}`);
    await expect(page.getByTestId('current-user')).toContainText('Invitada Correcta');
    await page.getByTestId('invitation-accept').click();

    await expect(page).toHaveURL(`${APP_ORIGIN}/dashboard`);
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), ACTIVE_TEAM_KEY))
      .toBe(acceptedTeam.id);
    expect(acceptAuthorizations).toEqual(['Bearer token-otro', 'Bearer token-bueno']);
    expect(authorizeAttempts).toBe(2);
  });

  test('muestra 410 con el estado y 404 para enlaces inválidos sin llamar a la API', async ({
    page,
  }) => {
    let invalidRequests = 0;
    await page.route('**/api/v1/invitations/**', async (route) => {
      const request = route.request();
      if (request.url().includes('/api/v1/invitations/corto')) {
        invalidRequests += 1;
      }
      if (request.url().includes(`/api/v1/invitations/${EXPIRED_TOKEN}`)) {
        await route.fulfill({
          status: 410,
          headers: { ...CORS_HEADERS, 'content-type': 'application/problem+json' },
          body: JSON.stringify({
            type: 'about:blank',
            title: 'Invitación no disponible',
            status: 410,
            detail: 'La invitación está en estado EXPIRADA y ya no está disponible.',
            instance: '/api/v1/invitations/{token}',
            requestId: 'req-e2e-410',
            code: 'invitacion_expirada',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        headers: { ...CORS_HEADERS, 'content-type': 'application/problem+json' },
        body: JSON.stringify({
          type: 'about:blank',
          title: 'No encontrado',
          status: 404,
          detail: 'La invitación no existe o el enlace no es válido.',
          instance: '/api/v1/invitations/{token}',
          requestId: 'req-e2e-404',
          code: 'invitacion_no_encontrada',
        }),
      });
    });

    await page.goto(`/invitar/${EXPIRED_TOKEN}`);
    await expect(page.getByTestId('invitation-gone-title')).toContainText('Invitación expirada');
    await expect(page.getByTestId('invitation-gone-status')).toContainText('EXPIRADA');
    await expect(page.getByTestId('google-login')).toHaveCount(0);

    await page.goto('/invitar/no-existe-esta-invitacion');
    await expect(page.getByTestId('invitation-not-found')).toContainText('no es válido');
    await expect(page.getByTestId('google-login')).toHaveCount(0);

    await page.goto('/invitar/corto');
    await expect(page.getByTestId('invitation-not-found')).toBeVisible();
    expect(invalidRequests).toBe(0);
  });

  test('no desborda horizontalmente en móvil vertical y horizontal', async ({ page }) => {
    await page.route(invitationRoutePattern(), async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      await fulfillJson(route, {
        ...summary,
        teamName: 'Equipo con un nombre bastante largo para comprobar el diseño',
      });
    });

    for (const viewport of [
      { width: 375, height: 667 },
      { width: 667, height: 375 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(`/invitar/${TOKEN}`);
      await expect(page.getByTestId('invitation-team')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });
});
