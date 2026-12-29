import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { CORS_HEADERS, routeTeamsApi, seedAuthenticatedSession } from './auth-helpers';

const PWA_BASE_URL = 'http://127.0.0.1:4173';
const serviceWorkerPath = path.resolve(process.cwd(), '.e2e-dist/sw.js');

const healthPayload = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: string;
}

interface WebManifest {
  readonly name: string;
  readonly short_name: string;
  readonly start_url: string;
  readonly display: string;
  readonly background_color: string;
  readonly theme_color: string;
  readonly icons: readonly ManifestIcon[];
}

test.describe.configure({ mode: 'serial' });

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

async function waitForServiceWorkerController(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

async function expectPngDimensions(
  request: APIRequestContext,
  url: string,
  expectedSize: string,
): Promise<void> {
  const response = await request.get(url);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('image/png');

  const body = await response.body();
  expect(body.subarray(1, 4).toString('ascii')).toBe('PNG');
  const width = body.readUInt32BE(16);
  const height = body.readUInt32BE(20);
  expect(`${width}x${height}`).toBe(expectedSize);
}

test('expone un manifest instalable con iconos 192, 512 y maskable', async ({ request }) => {
  const response = await request.get(`${PWA_BASE_URL}/manifest.webmanifest`);
  expect(response.status()).toBe(200);

  const manifest = (await response.json()) as WebManifest;
  expect(manifest.name).toBe('FinTeam');
  expect(manifest.short_name).toBe('FinTeam');
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/dashboard');
  expect(manifest.theme_color).toBe('#0f766e');
  expect(manifest.background_color).toBe('#f8fafc');

  const expectedIcons = [
    { sizes: '192x192', purpose: 'any' },
    { sizes: '512x512', purpose: 'any' },
    { sizes: '192x192', purpose: 'maskable' },
    { sizes: '512x512', purpose: 'maskable' },
  ];

  for (const expected of expectedIcons) {
    const icon = manifest.icons.find(
      (candidate) => candidate.sizes === expected.sizes && candidate.purpose === expected.purpose,
    );
    expect(icon, `Falta el icono ${expected.sizes} (${expected.purpose})`).toBeDefined();
    if (!icon) continue;

    expect(icon.type).toBe('image/png');
    await expectPngDimensions(request, new URL(icon.src, response.url()).href, expected.sizes);
  }
});

test('el service worker precachea los recursos estáticos del Shell', async ({ page }) => {
  await page.goto(`${PWA_BASE_URL}/configuracion`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
  ).toBeVisible();
  await waitForServiceWorkerController(page);

  const cachedPaths = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    const shellCacheName = cacheNames.find((name) => name.startsWith('finteam-shell-'));
    if (!shellCacheName) {
      return null;
    }

    const cache = await caches.open(shellCacheName);
    const requests = await cache.keys();
    return requests.map((request) => new URL(request.url).pathname);
  });

  expect(cachedPaths).not.toBeNull();
  if (!cachedPaths) return;

  expect(cachedPaths).toEqual(
    expect.arrayContaining([
      '/index.html',
      '/offline.html',
      '/manifest.webmanifest',
      '/icons/icon-192.png',
    ]),
  );
  expect(cachedPaths.some((url) => url.endsWith('.js'))).toBe(true);
  expect(cachedPaths.some((url) => url.endsWith('.css'))).toBe(true);
  expect(cachedPaths).not.toContain('/sw.js');
  expect(cachedPaths).not.toContain('/config.json');
  expect(cachedPaths).not.toContain('/remoteEntry.json');
});

test('muestra la página offline mínima sin red y vuelve al reconectar', async ({
  page,
  context,
}) => {
  await page.goto(`${PWA_BASE_URL}/configuracion`);
  await waitForServiceWorkerController(page);

  await context.setOffline(true);
  try {
    await page.goto(`${PWA_BASE_URL}/movimientos`);

    await expect(page.getByTestId('offline-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Sin conexión' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }

  await page.goto(`${PWA_BASE_URL}/configuracion`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
  ).toBeVisible();
});

test('los manifiestos de federación se piden a la red y no se guardan en caché', async ({
  page,
}) => {
  const remoteEntryRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes(':4201/remoteEntry.json')) {
      remoteEntryRequests.push(request.url());
    }
  });

  await page.goto(`${PWA_BASE_URL}/configuracion`);
  await waitForServiceWorkerController(page);

  const firstStatus = await page.evaluate(async () => {
    const response = await fetch('http://127.0.0.1:4201/remoteEntry.json?cacheTag=e2e-1');
    return response.status;
  });
  expect(firstStatus).toBe(200);
  expect(remoteEntryRequests).toHaveLength(1);

  const cachedRemoteManifest = await page.evaluate(async () => {
    const cacheNames = await caches.keys();
    for (const name of cacheNames) {
      const cache = await caches.open(name);
      const requests = await cache.keys();
      if (requests.some((request) => new URL(request.url).pathname.endsWith('/remoteEntry.json'))) {
        return true;
      }
    }
    return false;
  });
  expect(cachedRemoteManifest).toBe(false);

  const secondStatus = await page.evaluate(async () => {
    const response = await fetch('http://127.0.0.1:4201/remoteEntry.json?cacheTag=e2e-2');
    return response.status;
  });
  expect(secondStatus).toBe(200);
  expect(remoteEntryRequests).toHaveLength(2);
});

test('avisa de una nueva versión y recarga al aceptar', async ({ page }) => {
  const originalServiceWorker = await readFile(serviceWorkerPath);

  try {
    await page.goto(`${PWA_BASE_URL}/configuracion`);
    await waitForServiceWorkerController(page);

    await writeFile(
      serviceWorkerPath,
      `${originalServiceWorker.toString('utf8')}\n// actualización de prueba e2e\n`,
      'utf8',
    );

    await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration?.update();
    });

    const notice = page.getByTestId('update-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Nueva versión disponible');

    await Promise.all([page.waitForEvent('load'), page.getByTestId('update-accept').click()]);

    await expect(page.getByTestId('update-notice')).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Configuración', exact: true }),
    ).toBeVisible();
  } finally {
    await writeFile(serviceWorkerPath, originalServiceWorker);
  }
});
