# Despliegue en Cloudflare

La **API** se despliega en **Cloudflare Workers** desde
`.github/workflows/deploy-api.yml` y el **Shell** en **Cloudflare Pages** desde
`.github/workflows/deploy-shell.yml` al hacer push a estas ramas:

| Rama   | Entorno de GitHub | Recurso              | URL                                                 |
| ------ | ----------------- | -------------------- | --------------------------------------------------- |
| `dev`  | `development`     | `finteam-api-dev`    | `https://finteam-api-dev.<subdominio>.workers.dev`  |
| `main` | `production`      | `finteam-api-prod`   | `https://finteam-api-prod.<subdominio>.workers.dev` |
| `dev`  | `development`     | `finteam-shell-dev`  | `https://finteam-shell-dev.pages.dev`               |
| `main` | `production`      | `finteam-shell-prod` | `https://finteam-shell-prod.pages.dev`              |

El entorno `production` tiene revisores obligatorios: los despliegues de PROD
esperan la aprobación manual en GitHub. Los entornos tienen además una política
de ramas: `development` solo acepta despliegues desde `dev` y `production` solo
desde `main` (ver ADR-015).

Se usan los dominios que otorga Cloudflare (`*.workers.dev` y `*.pages.dev`); no
hay dominios propios en el MVP 0.

El despliegue del Shell solo se ejecuta cuando cambian `apps/shell/**`,
`packages/ui/**` o los archivos de configuración del monorepo.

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
`index.html`.

Los dos proyectos de Pages se crean una sola vez antes del primer despliegue
automático (requiere Wrangler autenticado con `wrangler login` o
`CLOUDFLARE_API_TOKEN` en el entorno):

```bash
pnpm --filter @finteam/shell exec wrangler pages project create finteam-shell-dev --production-branch=dev
pnpm --filter @finteam/shell exec wrangler pages project create finteam-shell-prod --production-branch=main
```

Si el proyecto ya existe en Cloudflare, no hace falta repetir el comando.

## Comprobación manual

```bash
# Desarrollo local del Worker
pnpm dev --filter @finteam/api

# Desarrollo local del Shell
pnpm dev --filter @finteam/shell

# Build sin desplegar
pnpm --filter @finteam/api build
pnpm --filter @finteam/shell build

# Despliegue manual de la API (requiere wrangler autenticado o CLOUDFLARE_API_TOKEN)
pnpm --filter @finteam/api exec wrangler deploy --env dev

# Despliegue manual del Shell
pnpm --filter @finteam/shell exec wrangler pages deploy dist/shell/browser --project-name=finteam-shell-dev --branch=dev
```

Tras el primer despliegue, comprueba:

```bash
curl https://finteam-api-dev.<subdominio>.workers.dev/api/v1/health
```

Y abre `https://finteam-shell-dev.pages.dev` en escritorio y móvil: debe
mostrar la navegación lateral o inferior según el ancho y responder también en
rutas profundas como `/movimientos`.
