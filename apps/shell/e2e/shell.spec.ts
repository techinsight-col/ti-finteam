import { expect, test, type Page } from '@playwright/test';
import { CORS_HEADERS, routeTeamsApi, seedAuthenticatedSession } from './auth-helpers';

const navigationItems = [
  { path: '/dashboard', label: 'Dashboard' },
  { path: '/movimientos', label: 'Movimientos' },
  { path: '/recurrentes', label: 'Recurrentes' },
  { path: '/calendario', label: 'Calendario' },
  { path: '/equipo', label: 'Equipo' },
  { path: '/configuracion', label: 'Configuración' },
] as const;

async function getHorizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

test.beforeEach(async ({ page }) => {
  await seedAuthenticatedSession(page);
  await routeTeamsApi(page);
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

test.describe('Navegación', () => {
  test('la raíz redirige a Dashboard', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  for (const item of navigationItems) {
    test(`navega a ${item.label} y mantiene visible el botón de agregar movimiento`, async ({
      page,
    }) => {
      await page.goto('/dashboard');
      await page.getByRole('link', { name: item.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${item.path}$`));
      await expect(
        page.getByRole('heading', { level: 1, name: item.label, exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId('add-movement')).toBeVisible();
      await expect(page.getByRole('link', { name: item.label, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });
  }

  test('muestra una página 404 con enlace al inicio', async ({ page }) => {
    await page.goto('/ruta-desconocida');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Página no encontrada' }),
    ).toBeVisible();
    await expect(page.getByTestId('add-movement')).toBeVisible();

    await page.getByRole('link', { name: 'Volver al inicio' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });

  test('muestra la configuración de entorno cargada desde config.json', async ({ page }) => {
    await page.goto('/configuracion');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('config-api')).toContainText('http://127.0.0.1:8787/api/v1');
    await expect(page.getByTestId('config-supabase')).toContainText('http://127.0.0.1:54321');
    await expect(page.getByTestId('config-dashboard')).toContainText('http://127.0.0.1:4201');
    await expect(page.getByTestId('config-movimientos')).toContainText('http://127.0.0.1:4202');
    await expect(page.getByTestId('config-equipo')).toContainText('http://127.0.0.1:4203');
  });
});

test.describe('Federación', () => {
  test('carga cada remoto bajo demanda al navegar a su ruta', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));

    await page.goto('/recurrentes');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Recurrentes', exact: true }),
    ).toBeVisible();
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4201'))).toBe(
      false,
    );
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4202'))).toBe(
      false,
    );
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4203'))).toBe(
      false,
    );

    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4201'))).toBe(
      true,
    );
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4202'))).toBe(
      false,
    );

    await page.getByRole('link', { name: 'Movimientos', exact: true }).click();
    await expect(page.getByTestId('remote-movimientos')).toBeVisible();
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4202'))).toBe(
      true,
    );
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4203'))).toBe(
      false,
    );

    await page.getByRole('link', { name: 'Equipo', exact: true }).click();
    await expect(page.getByTestId('remote-equipo')).toBeVisible();
    expect(requests.some((url) => url.includes('/remoteEntry.json') && url.includes(':4203'))).toBe(
      true,
    );
  });

  test('muestra error y reintenta cuando el remoto de Dashboard no está disponible', async ({
    page,
  }) => {
    let dashboardDown = true;
    await page.route(/^http:\/\/127\.0\.0\.1:4201\//, async (route) => {
      if (dashboardDown) {
        await route.abort();
      } else {
        await route.continue();
      }
    });

    await page.goto('/dashboard');
    const error = page.getByTestId('remote-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText('No se pudo cargar Dashboard');
    await expect(page.getByTestId('remote-retry')).toBeVisible();
    await expect(page.getByTestId('add-movement')).toBeVisible();

    await page.getByRole('link', { name: 'Configuración', exact: true }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByTestId('remote-error')).toBeVisible();

    dashboardDown = false;
    await page.getByTestId('remote-retry').click();
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();
    await expect(page.getByTestId('remote-error')).toHaveCount(0);
  });

  test('comparte Angular, RxJS y el cliente HTTP desde el Shell sin copias duplicadas del remoto', async ({
    page,
  }) => {
    const remoteScripts: string[] = [];
    const shellScripts: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!url.endsWith('.js') && !url.includes('.js?')) return;
      if (url.includes(':4201/') || url.includes(':4202/')) {
        remoteScripts.push(url);
      } else if (url.includes(':4200/')) {
        shellScripts.push(url);
      }
    });

    await page.goto('/dashboard');
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();

    expect(remoteScripts.some((url) => url.includes('/Component'))).toBe(true);
    expect(
      remoteScripts.some((url) =>
        /(?:angular_core|angular_common|angular_router|rxjs|finteam_http_client)[._-]/.test(url),
      ),
    ).toBe(false);
    expect(shellScripts.some((url) => /angular_core[._-]/.test(url))).toBe(true);
    expect(shellScripts.some((url) => /rxjs[._-]/.test(url))).toBe(true);
    expect(shellScripts.some((url) => /finteam_http_client[._-]/.test(url))).toBe(true);
  });

  test('consulta de nuevo el remoto al recargar, sin recompilar el Shell', async ({ page }) => {
    const remoteEntryRequests: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (url.includes(':4201/remoteEntry.json')) {
        remoteEntryRequests.push(url);
      }
    });

    await page.goto('/dashboard');
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();
    const initialRequests = remoteEntryRequests.length;
    expect(initialRequests).toBeGreaterThanOrEqual(1);

    await page.reload();
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();
    expect(remoteEntryRequests.length).toBeGreaterThan(initialRequests);
  });
});

test.describe('Estado de la API', () => {
  test('muestra el estado de la API y los remotos reutilizan el cliente compartido', async ({
    page,
  }) => {
    await page.goto('/dashboard');

    const status = page.getByTestId('api-status');
    await expect(status).toHaveAttribute('data-state', 'ok');
    await expect(status).toContainText('API operativa · v0.1.0 · dev');
    await expect(page.getByTestId('remote-dashboard-api')).toContainText(
      'API compartida: operativa (dev v0.1.0)',
    );

    await page.getByRole('link', { name: 'Movimientos', exact: true }).click();
    await expect(page.getByTestId('remote-movimientos')).toBeVisible();
    await expect(page.getByTestId('remote-movimientos-api')).toContainText(
      'API compartida: operativa (dev v0.1.0)',
    );
  });

  test('muestra un mensaje claro cuando la API no responde y permite reintentar', async ({
    page,
  }) => {
    let apiDown = true;
    await page.unroute('**/api/v1/health');
    await page.route('**/api/v1/health', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS_HEADERS });
        return;
      }
      if (apiDown) {
        await route.abort();
      } else {
        await route.fulfill({
          status: 200,
          headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
          body: JSON.stringify(healthPayload),
        });
      }
    });

    await page.goto('/dashboard');

    const status = page.getByTestId('api-status');
    await expect(status).toHaveAttribute('data-state', 'error');
    await expect(status).toContainText('API no disponible');
    await expect(status).toContainText('No se pudo conectar con la API');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(page.getByTestId('add-movement')).toBeVisible();
    await expect(page.getByTestId('remote-dashboard')).toBeVisible();

    apiDown = false;
    await page.getByTestId('api-retry').click();
    await expect(status).toHaveAttribute('data-state', 'ok');
    await expect(status).toContainText('API operativa · v0.1.0 · dev');
  });
});

test.describe('Diseño responsivo', () => {
  test('escritorio: navegación lateral a la izquierda y sin scroll horizontal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.x).toBeLessThanOrEqual(1);
    expect(navBox.y).toBeLessThanOrEqual(80);
    expect(navBox.width).toBeLessThan(320);
    expect(navBox.height).toBeGreaterThanOrEqual(650);

    const firstLink = await page
      .getByRole('link', { name: 'Dashboard', exact: true })
      .boundingBox();
    const lastLink = await page
      .getByRole('link', { name: 'Configuración', exact: true })
      .boundingBox();
    expect(firstLink).not.toBeNull();
    expect(lastLink).not.toBeNull();
    if (!firstLink || !lastLink) return;

    expect(lastLink.y).toBeGreaterThan(firstLink.y);
    expect(Math.abs(lastLink.x - firstLink.x)).toBeLessThan(4);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
  });

  test('móvil portrait: navegación inferior y sin scroll horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/movimientos');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.x).toBeLessThanOrEqual(1);
    expect(navBox.width).toBeGreaterThanOrEqual(388);
    expect(Math.abs(navBox.y + navBox.height - 844)).toBeLessThanOrEqual(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('add-movement')).toBeVisible();
  });

  test('móvil landscape: navegación inferior y sin scroll horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/calendario');

    const nav = page.getByTestId('main-nav');
    await expect(nav).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();
    if (!navBox) return;

    expect(navBox.y).toBeGreaterThan(300);
    expect(Math.abs(navBox.y + navBox.height - 390)).toBeLessThanOrEqual(2);
    expect(await getHorizontalOverflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId('add-movement')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Calendario', exact: true }),
    ).toBeVisible();
  });
});
