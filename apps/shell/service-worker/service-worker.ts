declare const __SW_CONFIG__: SwConfig;

interface SwConfig {
  readonly version: string;
  readonly precacheUrls: readonly string[];
}

interface PushPayload {
  readonly title?: unknown;
  readonly body?: unknown;
  readonly url?: unknown;
}

interface NotificationLinkData {
  readonly url?: unknown;
}

const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const CACHE_PREFIX = 'finteam-shell-';
const CACHE_NAME = `${CACHE_PREFIX}${__SW_CONFIG__.version}`;
const OFFLINE_URL = '/offline.html';
const REMOTE_MANIFEST_PATH = '/remoteEntry.json';
const RUNTIME_CONFIG_PATH = '/config.json';
const PRECACHE_URLS = __SW_CONFIG__.precacheUrls;

function isRemoteManifest(url: URL): boolean {
  return url.pathname === REMOTE_MANIFEST_PATH || url.pathname.endsWith(REMOTE_MANIFEST_PATH);
}

function isRuntimeConfig(url: URL): boolean {
  return url.pathname === RUNTIME_CONFIG_PATH;
}

async function precacheStaticAssets(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' })));
}

async function cleanOldCaches(): Promise<void> {
  const cacheNames = await caches.keys();
  await Promise.all(
    cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)),
  );
}

async function handleNavigation(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const offlinePage = await cache.match(OFFLINE_URL);
    if (offlinePage) {
      return offlinePage;
    }
    return new Response('Sin conexión', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function handleStaticAsset(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  return fetch(request);
}

/**
 * Los manifiestos de federación se piden siempre a la red sin usar caché HTTP
 * para que un remoto actualizado se descubra sin reinstalar la aplicación.
 * Los recursos de remotos y API (otro origen) no pasan por la caché del Shell.
 */
function handleFetch(event: FetchEvent): void {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  if (isRemoteManifest(url)) {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    return;
  }

  if (url.origin !== sw.location.origin) {
    return;
  }

  if (isRuntimeConfig(url)) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleStaticAsset(request));
}

async function handlePush(event: PushEvent): Promise<void> {
  let payload: PushPayload = {};

  if (event.data) {
    try {
      payload = (await event.data.json()) as PushPayload;
    } catch {
      const text = event.data.text();
      if (text) {
        payload = { body: text };
      }
    }
  }

  const title =
    typeof payload.title === 'string' && payload.title.trim().length > 0
      ? payload.title
      : 'FinTeam';
  const body =
    typeof payload.body === 'string' && payload.body.trim().length > 0
      ? payload.body
      : 'Tienes una novedad en FinTeam.';
  const url =
    typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/dashboard';

  const options: NotificationOptions = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url } satisfies NotificationLinkData,
  };

  await sw.registration.showNotification(title, options);
}

async function openNotificationTarget(url: unknown): Promise<void> {
  const targetPath = typeof url === 'string' && url.startsWith('/') ? url : '/dashboard';
  const targetUrl = new URL(targetPath, sw.location.origin).href;
  const windowClients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });

  for (const client of windowClients) {
    if ('focus' in client) {
      await client.focus();
    }
  }

  if (windowClients.length === 0) {
    await sw.clients.openWindow(targetUrl);
  }
}

/**
 * Punto de extensión para notificaciones push. El listener ya queda registrado
 * para que añadir la suscripción o una carga útil más rica no obligue a
 * reescribir el ciclo de vida ni la estrategia de caché del service worker.
 */
function registerPushHandlers(): void {
  sw.addEventListener('push', (event) => {
    event.waitUntil(handlePush(event));
  });

  sw.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification.data as NotificationLinkData | undefined;
    event.waitUntil(openNotificationTarget(data?.url));
  });
}

function registerLifecycleHandlers(): void {
  sw.addEventListener('install', (event) => {
    event.waitUntil(precacheStaticAssets());
  });

  sw.addEventListener('activate', (event) => {
    event.waitUntil(
      (async () => {
        await cleanOldCaches();
        await sw.clients.claim();
      })(),
    );
  });

  sw.addEventListener('message', (event) => {
    const data = event.data as { type?: unknown } | null;
    if (data?.type === 'SKIP_WAITING') {
      event.waitUntil(sw.skipWaiting());
    }
  });
}

registerLifecycleHandlers();
sw.addEventListener('fetch', handleFetch);
registerPushHandlers();
