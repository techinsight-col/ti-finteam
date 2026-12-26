# Despliegue en Cloudflare

La **API** se despliega en **Cloudflare Workers** desde
`.github/workflows/deploy-api.yml`, el **Shell** en **Cloudflare Pages** desde
`.github/workflows/deploy-shell.yml` y los remotos **Dashboard** y
**Movimientos** desde `.github/workflows/deploy-dashboard.yml` y
`.github/workflows/deploy-movimientos.yml` al hacer push a estas ramas:

| Rama   | Entorno de GitHub | Recurso                    | URL                                                 |
| ------ | ----------------- | -------------------------- | --------------------------------------------------- |
| `dev`  | `development`     | `finteam-api-dev`          | `https://finteam-api-dev.<subdominio>.workers.dev`  |
| `main` | `production`      | `finteam-api-prod`         | `https://finteam-api-prod.<subdominio>.workers.dev` |
| `dev`  | `development`     | `finteam-shell-dev`        | `https://finteam-shell-dev.pages.dev`               |
| `main` | `production`      | `finteam-shell-prod`       | `https://finteam-shell-prod.pages.dev`              |
| `dev`  | `development`     | `finteam-dashboard-dev`    | `https://finteam-dashboard-dev.pages.dev`           |
| `main` | `production`      | `finteam-dashboard-prod`   | `https://finteam-dashboard-prod.pages.dev`          |
| `dev`  | `development`     | `finteam-movimientos-dev`  | `https://finteam-movimientos-dev.pages.dev`         |
| `main` | `production`      | `finteam-movimientos-prod` | `https://finteam-movimientos-prod.pages.dev`        |

El entorno `production` tiene revisores obligatorios: los despliegues de PROD
esperan la aprobación manual en GitHub. Los entornos tienen además una política
de ramas: `development` solo acepta despliegues desde `dev` y `production` solo
desde `main` (ver ADR-015).

Se usan los dominios que otorga Cloudflare (`*.workers.dev` y `*.pages.dev`); no
hay dominios propios en el MVP 0.

El despliegue del Shell solo se ejecuta cuando cambian `apps/shell/**`,
`packages/contracts/**`, `packages/http-client/**`, `packages/ui/**` o los
archivos de configuración del monorepo. Los remotos se despliegan de forma
independiente cuando cambian sus respectivas apps, de modo que un cambio en un
remoto no recompila ni redespliega el Shell. Cada workflow construye primero
las dependencias del workspace con `pnpm --filter <app>... build`.

## Secretos de GitHub

Se configuran una sola vez en GitHub → Settings → Environments. El valor de
`CLOUDFLARE_ACCOUNT_ID` está en el dashboard de Cloudflare (Workers & Pages) y
`CLOUDFLARE_API_TOKEN` se crea en Cloudflare → My Profile → API Tokens con la
plantilla **Edit Cloudflare Workers** (o permisos equivalentes para desplegar
Workers y Pages en la cuenta).

| Entorno       | Secretos                                                      |
| ------------- | ------------------------------------------------------------- |
| `development` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`               |
| `production`  | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (y revisores) |

Los secretos nunca se guardan en el repositorio.

## Configuración de la API

`apps/api/wrangler.jsonc` define un Worker por entorno y sus variables:

| Variable          | DEV                                   | PROD                                   |
| ----------------- | ------------------------------------- | -------------------------------------- |
| `APP_ENV`         | `dev`                                 | `prod`                                 |
| `APP_VERSION`     | `0.1.0`                               | `0.1.0`                                |
| `ALLOWED_ORIGINS` | `https://finteam-shell-dev.pages.dev` | `https://finteam-shell-prod.pages.dev` |

Los orígenes permitidos corresponden a los proyectos de Cloudflare Pages del
Shell (ver ADR-015). Si cambia el nombre de un proyecto Pages, actualiza
`ALLOWED_ORIGINS` en `apps/api/wrangler.jsonc`.

## Configuración del Shell (Cloudflare Pages)

El Shell se construye en GitHub Actions y se sube directamente a Cloudflare
Pages con `wrangler pages deploy` (sin usar los builds de Pages). El contenido
publicado es `apps/shell/dist/shell/browser`, que incluye `_redirects` para que
cualquier ruta del SPA (por ejemplo `/movimientos` o una ruta 404) sirva
`index.html`. El build del Shell genera además `sw.js` a partir de
`apps/shell/service-worker/service-worker.ts` y el listado de precaché (ver
ADR-017), y publica `manifest.webmanifest`, iconos, `offline.html` y `_headers`
con `no-cache` para `index.html`, `sw.js`, `config.json`, `remoteEntry.json` y
`manifest.webmanifest`.

Los dos proyectos de Pages se crean una sola vez antes del primer despliegue
automático (requiere Wrangler autenticado con `wrangler login` o
`CLOUDFLARE_API_TOKEN` en el entorno):

```bash
pnpm --filter @finteam/shell exec wrangler pages project create finteam-shell-dev --production-branch=dev
pnpm --filter @finteam/shell exec wrangler pages project create finteam-shell-prod --production-branch=main
pnpm --filter @finteam/mfe-dashboard exec wrangler pages project create finteam-dashboard-dev --production-branch=dev
pnpm --filter @finteam/mfe-dashboard exec wrangler pages project create finteam-dashboard-prod --production-branch=main
pnpm --filter @finteam/mfe-movimientos exec wrangler pages project create finteam-movimientos-dev --production-branch=dev
pnpm --filter @finteam/mfe-movimientos exec wrangler pages project create finteam-movimientos-prod --production-branch=main
```

Si un proyecto ya existe en Cloudflare, no hace falta repetir el comando.

## Configuración de los remotos (Cloudflare Pages)

Cada remoto se construye con Native Federation y se publica en su propio
proyecto de Pages; el contenido publicado es
`apps/mfe-dashboard/dist/mfe-dashboard/browser` y
`apps/mfe-movimientos/dist/mfe-movimientos/browser`. Ambos incluyen `_headers`
con `Access-Control-Allow-Origin: *` para que el Shell pueda importar sus
módulos desde otro origen. Además, `remoteEntry.json` se sirve con
`Cache-Control: no-cache`.

El Shell lee en tiempo de ejecución desde `config.json` (servido junto a
`index.html`) tanto la URL base de la API como las URLs de los remotos. El
workflow del Shell genera ese archivo con
`apps/shell/scripts/write-remote-config.mjs` a partir de las variables
`FT_API_BASE_URL`, `FT_REMOTE_DASHBOARD_URL` y `FT_REMOTE_MOVIMIENTOS_URL`. Si
no existen, usa los valores locales o los dominios DEV/PROD de la tabla
anterior. Para cambiar la URL de la API o de un remoto basta con actualizar la
variable en el entorno de GitHub o desplegar de nuevo el Shell; no hace falta
recompilar los remotos.

## Comprobación manual

```bash
# Desarrollo local del Worker
pnpm dev --filter @finteam/api

# Desarrollo local del Shell
pnpm dev --filter @finteam/shell

# Shell de producción (service worker, manifest y offline) en http://127.0.0.1:4173
pnpm --filter @finteam/shell build
pnpm --filter @finteam/shell exec node scripts/serve-dist.mjs

# Build sin desplegar
pnpm --filter @finteam/api build
pnpm --filter @finteam/shell build
pnpm --filter @finteam/mfe-dashboard build
pnpm --filter @finteam/mfe-movimientos build

# Verificar versiones compartidas de Angular, RxJS y el cliente HTTP en los manifiestos
pnpm verify:federation

# Despliegue manual de la API (requiere wrangler autenticado o CLOUDFLARE_API_TOKEN)
pnpm --filter @finteam/api exec wrangler deploy --env dev

# Despliegue manual del Shell
pnpm --filter @finteam/shell exec wrangler pages deploy dist/shell/browser --project-name=finteam-shell-dev --branch=dev

# Despliegue manual de los remotos
pnpm --filter @finteam/mfe-dashboard exec wrangler pages deploy dist/mfe-dashboard/browser --project-name=finteam-dashboard-dev --branch=dev
pnpm --filter @finteam/mfe-movimientos exec wrangler pages deploy dist/mfe-movimientos/browser --project-name=finteam-movimientos-dev --branch=dev
```

Tras el primer despliegue, comprueba:

```bash
curl https://finteam-api-dev.<subdominio>.workers.dev/api/v1/health
```

Y abre `https://finteam-shell-dev.pages.dev` en escritorio y móvil: debe
mostrar la navegación lateral o inferior según el ancho, indicar que la API está
operativa (versión y entorno), cargar Dashboard desde
`https://finteam-dashboard-dev.pages.dev` y Movimientos desde
`https://finteam-movimientos-dev.pages.dev`, y responder también en rutas
profundas como `/movimientos`. Si la API no responde, el Shell muestra un aviso
claro con opción de reintentar sin bloquear la navegación.

Para comprobar la PWA en el build de producción local (`127.0.0.1:4173`):
desde Chrome, confirma que «Instalar FinTeam» aparece en la barra de
direcciones o en el menú; en DevTools → Application revisa Manifest, Service
Workers y Cache Storage (`finteam-shell-<versión>`). Activa el modo offline en
Network y recarga una ruta: debe aparecer la página «Sin conexión». Tras
modificar un archivo estático y reconstruir, la app debe mostrar «Nueva versión
disponible» y recargarse al pulsar «Actualizar».
