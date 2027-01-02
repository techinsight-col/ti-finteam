# Despliegue en Cloudflare

El despliegue está orquestado por `.github/workflows/deploy.yml`, que detecta
qué partes del monorepo cambiaron y llama a `.github/workflows/deploy-env.yml`
para el entorno que corresponda:

| Evento                       | Entorno de GitHub | Despliegue                                                   |
| ---------------------------- | ----------------- | ------------------------------------------------------------ |
| Push a `dev`                 | `development`     | Solo lo afectado, a DEV                                      |
| Push a `main`                | `production`      | Solo lo afectado, a PROD tras aprobación manual              |
| Tag de versión `v*`          | `production`      | Todo el sistema a PROD tras aprobación manual                |
| Manual (`workflow_dispatch`) | Según la rama     | Todo el sistema al entorno de la rama (PROD pide aprobación) |

Dentro de cada ejecución el orden es: **validar migraciones → aplicar
migraciones → API → Shell → Dashboard → Movimientos → Equipo**. Las migraciones se
validan desde cero en un Supabase local si cambió `supabase/**`; si esa
validación falla, no se despliega nada. Un cambio en un paquete compartido
(`packages/contracts`, `packages/http-client`, `packages/ui`, configuración del
monorepo) marca como afectadas las apps que dependen de él; los cambios que no
afectan a ninguna app no construyen ni despliegan nada.

El entorno `production` tiene revisores obligatorios: los despliegues de PROD
esperan la aprobación manual en GitHub. Los entornos tienen además una política
de ramas: `development` solo acepta despliegues desde `dev` y `production`
desde `main` (ver ADR-015).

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
| `dev`  | `development`     | `finteam-equipo-dev`       | `https://finteam-equipo-dev.pages.dev`              |
| `main` | `production`      | `finteam-equipo-prod`      | `https://finteam-equipo-prod.pages.dev`             |

Se usan los dominios que otorga Cloudflare (`*.workers.dev` y `*.pages.dev`); no
hay dominios propios en el MVP 0.

## Protección de ramas y CI

`.github/workflows/ci.yml` corre en cada PR: formato, lint, typecheck, build,
escaneo de secretos en los builds del frontend, verificación de federación,
pruebas unitarias y e2e. Para bloquear la fusión si falla, configura en GitHub →
Settings → Branches (o Rulesets) una regla para `dev` y `main` que exija Pull
Request y el check requerido **CI / Lint, typecheck, build y pruebas**. El
workflow de migraciones (`migrations.yml`) valida además el esquema en los PR
que tocan `supabase/**`.

## Secretos y variables por entorno

Los secretos se configuran una sola vez en GitHub → Settings → Environments,
separados por entorno. Nunca se guardan en el repositorio.

| Entorno       | Secretos                                                                | Variables públicas                                 |
| ------------- | ----------------------------------------------------------------------- | -------------------------------------------------- |
| `development` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SUPABASE_DB_URL_DEV`  | `FT_SUPABASE_URL`, `FT_SUPABASE_ANON_KEY` y `FT_*` |
| `production`  | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SUPABASE_DB_URL_PROD` | `FT_SUPABASE_URL`, `FT_SUPABASE_ANON_KEY` y `FT_*` |

`CLOUDFLARE_ACCOUNT_ID` está en el dashboard de Cloudflare (Workers & Pages) y
`CLOUDFLARE_API_TOKEN` se crea en Cloudflare → My Profile → API Tokens con la
plantilla **Edit Cloudflare Workers** (o permisos equivalentes para desplegar
Workers y Pages en la cuenta).

Las variables públicas de frontend (`FT_API_BASE_URL`,
`FT_REMOTE_DASHBOARD_URL`, `FT_REMOTE_MOVIMIENTOS_URL`, `FT_REMOTE_EQUIPO_URL`,
`FT_SUPABASE_URL` y `FT_SUPABASE_ANON_KEY`) se guardan como **Variables** del
entorno de GitHub; la
clave `anon` es pública por diseño. Si faltan `FT_SUPABASE_URL` o
`FT_SUPABASE_ANON_KEY`, el despliegue del Shell falla antes de publicar. La
referencia completa de variables y dónde vive cada una está en `.env.example`.

En `production` activa **Required reviewers** (al menos una persona) para que
los despliegues esperen aprobación manual.

## Configuración de la API

`apps/api/wrangler.jsonc` define un Worker por entorno y sus variables
públicas:

| Variable          | DEV                                   | PROD                                   |
| ----------------- | ------------------------------------- | -------------------------------------- |
| `APP_ENV`         | `dev`                                 | `prod`                                 |
| `APP_VERSION`     | `0.1.0`                               | `0.1.0`                                |
| `ALLOWED_ORIGINS` | `https://finteam-shell-dev.pages.dev` | `https://finteam-shell-prod.pages.dev` |

Los orígenes permitidos corresponden a los proyectos de Cloudflare Pages del
Shell (ver ADR-015). Si cambia el nombre de un proyecto Pages, actualiza
`ALLOWED_ORIGINS` en `apps/api/wrangler.jsonc`.

Los valores de la API viven en **Cloudflare Wrangler** por entorno (no en el
repositorio ni en el bundle del frontend). El módulo HTTP solo usa la clave
pública `anon` y el JWT del usuario en cada petición; la clave de service role
queda reservada al módulo aislado del cron (US-1.18, ADR-005), que la lee en
cada ejecución del Cron Trigger. Se cargan una vez:

```bash
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_URL --env dev
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_ANON_KEY --env dev
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_JWT_ISSUER --env dev
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env dev

pnpm --filter @finteam/api exec wrangler secret put SUPABASE_URL --env production
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_ANON_KEY --env production
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_JWT_ISSUER --env production
pnpm --filter @finteam/api exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env production
```

En local, Wrangler lee esos valores de `apps/api/.dev.vars` (copia
`apps/api/.dev.vars.example`; está ignorado por Git). Para probar el evento
programado en local añade también `SUPABASE_SERVICE_ROLE_KEY` a tu `.dev.vars`
sin versionarlo (la clave de service role no está en el ejemplo porque el módulo
HTTP no la necesita).

### Cron Trigger diario de latido (US-1.18)

`apps/api/wrangler.jsonc` declara un único Cron Trigger diario por entorno,
`0 11 * * *` (06:00 America/Bogota, UTC-5 = 11:00 UTC). En cada ejecución el
módulo `apps/api/src/cron` hace una sola consulta de solo lectura a Supabase
(`GET /rest/v1/Usuarios?select=Id&limit=1`) con la clave de service role en un
cliente aislado y registra en Workers Logs el evento `cron.heartbeat` con
`result` (`ok` o `error`) y `cpuMs`. Si la consulta falla, el error queda
registrado y el evento termina sin afectar a los endpoints HTTP. En el MVP 4 se
amplía esta misma tarea con las recurrencias, sin añadir otro Cron Trigger.

Ejecución manual del evento programado en local:

```bash
pnpm --filter @finteam/api exec wrangler dev --test-scheduled
# En otra terminal:
curl "http://127.0.0.1:8787/__scheduled?cron=0+11+*+*+*"
```

Para verificar la ejecución real en DEV tras las 06:00 (America/Bogota), revisa
Workers Logs en Cloudflare o ejecuta:

```bash
pnpm --filter @finteam/api exec wrangler tail --env dev
```

Debe aparecer `cron.heartbeat` con `result: ok` y un `cpuMs` inferior a 10 ms.

## Configuración de autenticación (Google OAuth y Supabase Auth)

Las credenciales de Google OAuth y la lista de URLs de redirección viven en el
dashboard de Supabase, una por entorno (`finteam-dev` y `finteam-prod`), no en
GitHub Actions ni en Wrangler. Cada entorno usa su propio cliente OAuth de
Google, solo tiene habilitado el proveedor Google (correo/contraseña
deshabilitado) y sus redirecciones permitidas se limitan al Shell de ese
entorno (más `localhost:4200` en DEV). El modo de firma de JWT es asimétrico
con JWKS (ES256), por lo que la API no necesita ningún secreto JWT simétrico.

El procedimiento completo, las URLs exactas y la verificación con
`pnpm verify:auth` están en
[Google OAuth y Supabase Auth](../auth/configuracion-google-oauth.md) y
[ADR-018](../adr/ADR-018-firma-jwt-supabase-jwks.md).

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
pnpm --filter @finteam/mfe-equipo exec wrangler pages project create finteam-equipo-dev --production-branch=dev
pnpm --filter @finteam/mfe-equipo exec wrangler pages project create finteam-equipo-prod --production-branch=main
```

Si un proyecto ya existe en Cloudflare, no hace falta repetir el comando.

## Configuración de los remotos (Cloudflare Pages)

Cada remoto se construye con Native Federation y se publica en su propio
proyecto de Pages; el contenido publicado es
`apps/mfe-dashboard/dist/mfe-dashboard/browser`,
`apps/mfe-movimientos/dist/mfe-movimientos/browser` y
`apps/mfe-equipo/dist/mfe-equipo/browser`. Todos incluyen `_headers`
con `Access-Control-Allow-Origin: *` para que el Shell pueda importar sus
módulos desde otro origen. Además, `remoteEntry.json` se sirve con
`Cache-Control: no-cache`.

El Shell lee en tiempo de ejecución desde `config.json` (servido junto a
`index.html`) la URL base de la API, la URL y clave pública de Supabase y las
URLs de los remotos. El workflow genera ese archivo con
`apps/shell/scripts/write-remote-config.mjs` a partir de las variables
`FT_API_BASE_URL`, `FT_REMOTE_DASHBOARD_URL`, `FT_REMOTE_MOVIMIENTOS_URL`,
`FT_REMOTE_EQUIPO_URL`, `FT_SUPABASE_URL` y `FT_SUPABASE_ANON_KEY`. Para las URLs de API y remotos usa
los dominios DEV/PROD de la tabla anterior si no hay variable configurada; para
Supabase exige las variables. Para cambiar la configuración de un entorno basta
con actualizar las variables en GitHub o desplegar de nuevo el Shell; no hace
falta recompilar los remotos.

## Escaneo de secretos

`pnpm verify:secrets` (`scripts/scan-secrets.mjs`) recorre los builds de
Shell, Dashboard, Movimientos y Equipo y falla si encuentra claves `service_role`,
claves `sb_secret_`, cadenas de conexión con credenciales, tokens de GitHub,
claves privadas o nombres/variables secretas del servidor. Se ejecuta en CI
sobre el build completo y en cada despliegue antes de publicar. La clave
pública `anon` de Supabase está permitida porque viaja al navegador.

## Comprobación manual

```bash
# Escaneo de secretos sobre los builds locales (requiere pnpm build)
pnpm build
pnpm verify:secrets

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
pnpm --filter @finteam/mfe-equipo build

# Verificar versiones compartidas de Angular, RxJS y el cliente HTTP en los manifiestos
pnpm verify:federation

# Despliegue manual de la API (requiere wrangler autenticado o CLOUDFLARE_API_TOKEN)
pnpm --filter @finteam/api exec wrangler deploy --env dev

# Despliegue manual del Shell (antes genera config.json con write-remote-config.mjs)
pnpm --filter @finteam/shell exec wrangler pages deploy dist/shell/browser --project-name=finteam-shell-dev --branch=dev

# Despliegue manual de los remotos
pnpm --filter @finteam/mfe-dashboard exec wrangler pages deploy dist/mfe-dashboard/browser --project-name=finteam-dashboard-dev --branch=dev
pnpm --filter @finteam/mfe-movimientos exec wrangler pages deploy dist/mfe-movimientos/browser --project-name=finteam-movimientos-dev --branch=dev
pnpm --filter @finteam/mfe-equipo exec wrangler pages deploy dist/mfe-equipo/browser --project-name=finteam-equipo-dev --branch=dev
```

Tras el primer despliegue, comprueba:

```bash
curl https://finteam-api-dev.<subdominio>.workers.dev/api/v1/health
```

Y abre `https://finteam-shell-dev.pages.dev` en escritorio y móvil: debe
mostrar la navegación lateral o inferior según el ancho, indicar que la API está
operativa (versión y entorno), cargar Dashboard desde
`https://finteam-dashboard-dev.pages.dev`, Movimientos desde
`https://finteam-movimientos-dev.pages.dev` y Equipo desde
`https://finteam-equipo-dev.pages.dev`, y responder también en rutas
profundas como `/movimientos` o `/equipo`. En «Configuración» debe verse la URL de la API,
la URL de Supabase y las URLs de los remotos del entorno. Si la API no responde,
el Shell muestra un aviso claro con opción de reintentar sin bloquear la
navegación.

Para comprobar la PWA en el build de producción local (`127.0.0.1:4173`):
desde Chrome, confirma que «Instalar FinTeam» aparece en la barra de
direcciones o en el menú; en DevTools → Application revisa Manifest, Service
Workers y Cache Storage (`finteam-shell-<versión>`). Activa el modo offline en
Network y recarga una ruta: debe aparecer la página «Sin conexión». Tras
modificar un archivo estático y reconstruir, la app debe mostrar «Nueva versión
disponible» y recargarse al pulsar «Actualizar».
