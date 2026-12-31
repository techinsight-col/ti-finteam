import { expect, test } from '@playwright/test';
import {
  AUTH_RETURN_URL_KEY,
  CORS_HEADERS,
  fulfillJson,
  routeSupabaseToken,
  routeTeamsApi,
  routeTestRuntimeConfig,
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
