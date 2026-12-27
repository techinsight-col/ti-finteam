# MVP 0 - Línea base de métricas de micro frontends

**Fecha de medición:** 2026-12-27
**Código medido:** rama `dev`, commit `729b4bf` (cierre de US-0.8/US-0.9, antes de la documentación de US-0.10)
**Máquina:** Windows 11 Home (10.0.26300), Intel Core i5-9300H (4 núcleos / 8 hilos)
**Tooling:** Node.js 24.16.0, pnpm 10.34.9, Angular 22.3.0, Native Federation 22.3.3, Chromium de Playwright 1.66.1

Esta línea base registra las métricas de la sección 1 del brief del MVP 0 para
comparar los próximos MVP. Para que las cifras sean comparables, repetir la
medición sin caché de Turborepo (`pnpm build -- --force`) y en la misma máquina
o documentar el cambio de entorno.

## Resumen

| Métrica                                                | Shell                      | Dashboard                  | Movimientos                |
| ------------------------------------------------------ | -------------------------- | -------------------------- | -------------------------- |
| Tamaño total del build (`dist/.../browser`)            | 1.305,58 KiB (43 archivos) | 1.222,54 KiB (30 archivos) | 1.221,40 KiB (30 archivos) |
| Bundle inicial (raw / transferencia estimada)          | 155,04 kB / 47,06 kB       | 148,02 kB / 44,65 kB       | 148,02 kB / 44,62 kB       |
| Tiempo de compilación Angular del reporte              | 5,137 s                    | 2,838 s                    | 2,892 s                    |
| Dependencias compartidas en `remoteEntry.json`         | 7                          | 5                          | 5                          |
| Tiempo de carga del remoto (mediana local, 5 corridas) | —                          | 122 ms                     | 157 ms                     |
| Incompatibilidades de versión detectadas               | 0                          | 0                          | 0                          |

## Tamaño de bundle por app

Medido sobre el build de producción (`pnpm build -- --force`). El total suma
todos los archivos de `apps/<app>/dist/<app>/browser`, incluidos assets e
iconos, en bytes sin comprimir.

| App               | Archivos | Total        | Chunk inicial (raw / estimado transferido) | Observación                                                  |
| ----------------- | -------- | ------------ | ------------------------------------------ | ------------------------------------------------------------ |
| `shell`           | 43       | 1.305,58 KiB | 155,04 kB / 47,06 kB                       | El build incluye `sw.js`, manifest, `offline.html` e iconos. |
| `mfe-dashboard`   | 30       | 1.222,54 KiB | 148,02 kB / 44,65 kB                       | —                                                            |
| `mfe-movimientos` | 30       | 1.221,40 KiB | 148,02 kB / 44,62 kB                       | —                                                            |

Cada build emite copias de referencia de las dependencias compartidas (por
ejemplo `_finteam_http_client` 447,51 KiB y `_angular_core` 278,42 KiB). En
tiempo de ejecución el import map del Shell sirve una sola copia; las e2e
verifican que los remotos no descargan Angular, RxJS ni el cliente HTTP
duplicados. Por eso los totales de las tres apps no se suman como peso de red.

**Observación para próximos MVP:** `_finteam_http_client` es el chunk más grande
(447,51 KiB) y es el primer candidato a revisar cuando se optimicen bundles.

Referencia de la API (no es micro frontend): el Worker compilado ocupa
921,64 KiB y 153,02 KiB gzip según el reporte de `wrangler deploy --dry-run`.

## Tiempo de build

- `pnpm build -- --force` (7 tareas, sin caché): **20,737 s** reportados por
  Turborepo; **22,66 s** de pared medidos con `Measure-Command` en PowerShell.
- Por app (tiempo de generación del bundle del reporte de Angular):
  Shell **5,137 s**, Dashboard **2,838 s**, Movimientos **2,892 s**. La API y
  los paquetes compartidos se compilan en paralelo dentro del mismo Turbo.

## Tiempo de carga de un remoto

Método: build de producción servido en local (`127.0.0.1`: Shell en 4173,
Dashboard en 4201, Movimientos en 4202, sin latencia de red). Para cada corrida
se abre un contexto nuevo de Chromium, se navega a `/recurrentes` (sin cargar
remotos) y se hace clic en el enlace del remoto; se mide con `performance.mark`/
`performance.measure` desde el clic hasta que el componente remoto está visible.
No se incluye el tiempo de arranque del Shell.

| Remoto            | Mediana | Corridas (ms)           | Solicitudes de red                        | Manifiesto + componente |
| ----------------- | ------- | ----------------------- | ----------------------------------------- | ----------------------- |
| `mfe-dashboard`   | 122 ms  | 83, 121, 124, 155, 122  | 2 (`remoteEntry.json` + `Component-*.js`) | 2,48 KiB + 4,39 KiB     |
| `mfe-movimientos` | 157 ms  | 136, 162, 159, 157, 157 | 2 (`remoteEntry.json` + `Component-*.js`) | 2,48 KiB + 3,82 KiB     |

Al ser una medición en loopback y con la API simulada, sirve como línea base de
regresión local; en DEV/PROD el tiempo incluirá latencia real, CDN y tamaño de
los assets compartidos.

## Dependencias compartidas

| App               | Cantidad | Paquetes                                                                                                                    |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `shell`           | 7        | `@angular/common`, `@angular/core`, `@angular/platform-browser`, `@angular/router`, `@finteam/http-client`, `rxjs`, `tslib` |
| `mfe-dashboard`   | 5        | `@angular/common`, `@angular/core`, `@finteam/http-client`, `rxjs`, `tslib`                                                 |
| `mfe-movimientos` | 5        | `@angular/common`, `@angular/core`, `@finteam/http-client`, `rxjs`, `tslib`                                                 |

Todas se declaran `singleton: true` con `strictVersion: true`.
`pnpm verify:federation` comprueba que las versiones de los remotos coinciden
con las del Shell, que cada remoto expone `./Component` y que el módulo
expuesto importa `@angular/core` como externo compartido.

## Incidencias de versión

- **0 incompatibilidades** detectadas por `pnpm verify:federation` y las pruebas
  e2e de federación (Angular 22.3.0, Native Federation 22.3.3, RxJS 7.8.2,
  TypeScript 6.0.3, Zod 4.6.7).
- **Aviso conocido de tooling:** `ng test` usa `@angular/build:unit-test` y
  emite un aviso de que el `buildTarget` con
  `@angular-architects/native-federation:build` no está soportado oficialmente
  por ese builder. Las pruebas unitarias pasan y no afecta al build ni al
  runtime; se revisará al actualizar Angular o Native Federation.

## Estado de calidad al cierre del MVP 0

Comprobado el 2026-12-27 sobre el mismo código:

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`: correctos.
- `pnpm build -- --force`, `pnpm verify:secrets`, `pnpm test:scripts`,
  `pnpm verify:federation`: correctos.
- `pnpm test` (56 pruebas unitarias en 6 paquetes) y `pnpm test:e2e` (23 pruebas
  en Chromium): correctos.
- `pnpm db:start`, `pnpm db:reset`, `pnpm db:test` (11 pruebas pgTAP) y
  `pnpm db:stop`: correctos en local con Docker.
- DEV desplegado y en verde: workflow de despliegue de `dev` exitoso, Shell
  responde 200 en `https://finteam-shell-dev.pages.dev` y
  `GET https://finteam-api-dev.anmrodriguezga1308.workers.dev/api/v1/health`
  devuelve 200 con `status: ok`, `env: dev` y versión `0.1.0`.
- **Pendiente manual en dispositivo real:** la prueba de instalación/offline de
  la PWA en un Android físico (US-0.7). Las pruebas automáticas de manifest,
  service worker, página offline y actualización sí están cubiertas en Chromium.
