# ADR-017 — Estrategia de service worker para la PWA

- **Estado:** Aceptada
- **Fecha:** 2026-12-26
- **Contexto:** US-0.7 (PWA base), US-0.5 (Native Federation) y US-0.6 (cliente HTTP).

## Contexto

El Shell debe ser instalable, cachear sus recursos estáticos en producción,
mostrar una página offline mínima, avisar de nuevas versiones y convivir con
dos remotos desplegados de forma independiente. Además, el service worker no
puede servir manifiestos de federación obsoletos y debe permitir añadir más
adelante notificaciones `push` sin rehacer su arquitectura.

## Decisión

- **Service worker propio en TypeScript**, ubicado en
  `apps/shell/service-worker/service-worker.ts`, sin añadir Workbox ni el
  service worker de Angular.
- Un script de build (`apps/shell/scripts/build-service-worker.mjs`) recorre el
  output de producción, calcula una versión a partir del hash del contenido de
  los recursos, genera la lista de precaché y compila el service worker a
  `dist/shell/browser/sw.js`.
- **Estrategias de caché:**
  - Recursos estáticos del Shell precacheados por versión (`cache-first`).
  - Navegaciones (`navigate`) con estrategia de red primero; si falla la red se
    responde `offline.html`, precacheado.
  - `remoteEntry.json` de cualquier origen se pide siempre con
    `cache: 'no-store'` (red primero sin caché), de modo que un remoto
    actualizado se descubre sin reinstalar. Los recursos de remotos y de la API
    (otro origen) no pasan por la caché del Shell.
  - `config.json` tampoco se cachea para que la configuración de runtime se
    pueda cambiar sin reconstruir el Shell.
- **Actualización:** el service worker nuevo queda en estado `waiting`; la
  aplicación detecta `updatefound`/`installed` y muestra «Nueva versión
  disponible». Al pulsar «Actualizar» envía `SKIP_WAITING`; el service worker
  activa, limpia cachés antiguas y la página se recarga tras `controllerchange`.
- **Manifest e iconos:** `manifest.webmanifest` con nombre, `display:
standalone`, colores, iconos 192/512 y variantes `maskable`; el
  service worker solo se registra en producción (`!isDevMode()`).
- **Extensión push:** el registro de listeners separa ciclo de vida, `fetch` y
  `push`/`notificationclick` (`registerPushHandlers`). La carga útil genérica ya
  muestra una notificación y enfoca o abre la app; una suscripción o lógica más
  rica se añade sin tocar la caché ni el ciclo de vida.
- **Cabeceras:** el Shell publica `_headers` con `no-cache` para `index.html`,
  `sw.js`, `config.json`, `remoteEntry.json` y `manifest.webmanifest`. Los
  remotos ya servían `remoteEntry.json` con `Cache-Control: no-cache`.

## Alternativas consideradas

1. **`@angular/service-worker` (ngsw).** Añade dependencia y configuración
   propia; encaja con recursos del Shell, pero la página offline específica y
   el control explícito sobre manifiestos de federación requieren capas
   adicionales. Además su ciclo de actualización está orientado a `SwUpdate`.
2. **Workbox.** Resuelve precaché y estrategias, pero introduce más
   dependencias y build para un alcance que se cubre con pocas reglas propias.
3. **Sin service worker.** No cumple instalación/offline/actualización de
   US-0.7.

## Consecuencias

- El Shell es instalable en Chrome de escritorio y Android, y muestra una página
  offline mínima sin red.
- `sw.js` se sirve sin caché HTTP y cambia cuando cambia el contenido del build,
  por lo que el aviso de nueva versión aparece de forma determinista.
- Las pruebas e2e de PWA se ejecutan contra el build de producción servido en
  `127.0.0.1:4173`, mientras las pruebas de desarrollo siguen usando
  `127.0.0.1:4200`.
- Cualquier recurso nuevo que deba estar disponible sin red se incluye
  automáticamente en el precaché si se copia a `dist/shell/browser`; los
  archivos excluidos (`sw.js`, `config.json`, `remoteEntry.json`, `_headers`,
  `_redirects`) quedan fuera.
