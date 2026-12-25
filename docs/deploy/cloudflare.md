# Despliegue en Cloudflare

La API se despliega en **Cloudflare Workers** desde `.github/workflows/deploy-api.yml`
al hacer push a estas ramas:

| Rama   | Entorno de GitHub | Worker             | URL                                                 |
| ------ | ----------------- | ------------------ | --------------------------------------------------- |
| `dev`  | `development`     | `finteam-api-dev`  | `https://finteam-api-dev.<subdominio>.workers.dev`  |
| `main` | `production`      | `finteam-api-prod` | `https://finteam-api-prod.<subdominio>.workers.dev` |

El entorno `production` tiene revisores obligatorios: el despliegue de PROD
espera la aprobación manual en GitHub. Los entornos tienen además una política
de ramas: `development` solo acepta despliegues desde `dev` y `production` solo
desde `main`.

Se usan los dominios que otorga Cloudflare (`*.workers.dev`); no hay dominios
propios en el MVP 0.

## Secretos de GitHub

Se configuran una sola vez en GitHub → Settings → Environments. El valor de
`CLOUDFLARE_ACCOUNT_ID` está en el dashboard de Cloudflare (Workers & Pages) y
`CLOUDFLARE_API_TOKEN` se crea en Cloudflare → My Profile → API Tokens con la
plantilla **Edit Cloudflare Workers** (o permisos equivalentes para desplegar
Workers en la cuenta).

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

## Comprobación manual

```bash
# Desarrollo local del Worker
pnpm dev --filter @finteam/api

# Build sin desplegar
pnpm --filter @finteam/api build

# Despliegue manual (requiere wrangler autenticado o CLOUDFLARE_API_TOKEN)
pnpm --filter @finteam/api exec wrangler deploy --env dev
```

Tras el primer despliegue, comprueba:

```bash
curl https://finteam-api-dev.<subdominio>.workers.dev/api/v1/health
```
