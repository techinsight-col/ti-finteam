# ADR-015 — Ramas `dev` y `main` y despliegue por entorno

- **Estado:** Aceptada
- **Fecha:** 2026-12-25
- **Contexto:** US-0.2, US-0.3 y US-0.9; entornos DEV y PROD.

## Contexto

Los entornos DEV y PROD deben desplegarse desde ramas distintas para que un
cambio no llegue a producción sin pasar antes por desarrollo. Además, las
aplicaciones se despliegan en Cloudflare sin dominio propio en el MVP 0.

## Decisión

- **`dev`** es la rama de integración y despliega automáticamente al entorno
  `development`: migraciones Supabase en DEV, API en el Worker DEV y, cuando
  existan, Shell y remotos en sus proyectos Pages DEV.
- **`main`** es la rama de producción y despliega al entorno `production`:
  migraciones Supabase en PROD, API en el Worker PROD y, cuando existan, Shell
  y remotos en sus proyectos Pages PROD. Los despliegues de `production`
  requieren aprobación manual. Un tag de versión `v*` también dispara un
  despliegue completo a PROD con la misma aprobación.
- El pipeline de despliegue (`deploy.yml`) aplica primero las migraciones
  (validándolas antes desde cero) y después la API, el Shell y los remotos,
  construyendo solo lo afectado por los cambios.
- Las ramas de trabajo salen de `dev` y se integran en `dev` mediante PR. Para
  llevar un cambio a producción se promociona `dev` a `main` mediante otro PR.
- Los workflows de migraciones y de API usan `environment: development` o
  `environment: production` según la rama, de modo que cada entorno de GitHub
  guarda sus propios secretos.
- Se usan los dominios que otorga Cloudflare (`*.workers.dev` para la API y
  `*.pages.dev` para el Shell y los remotos). No se configuran dominios propios
  en el MVP 0.

## Recursos y URLs

| Recurso             | Entorno | Nombre del recurso         | URL pública                                         |
| ------------------- | ------- | -------------------------- | --------------------------------------------------- |
| API (Workers)       | DEV     | `finteam-api-dev`          | `https://finteam-api-dev.<subdominio>.workers.dev`  |
| API (Workers)       | PROD    | `finteam-api-prod`         | `https://finteam-api-prod.<subdominio>.workers.dev` |
| Shell (Pages)       | DEV     | `finteam-shell-dev`        | `https://finteam-shell-dev.pages.dev`               |
| Shell (Pages)       | PROD    | `finteam-shell-prod`       | `https://finteam-shell-prod.pages.dev`              |
| Dashboard (Pages)   | DEV     | `finteam-dashboard-dev`    | `https://finteam-dashboard-dev.pages.dev`           |
| Dashboard (Pages)   | PROD    | `finteam-dashboard-prod`   | `https://finteam-dashboard-prod.pages.dev`          |
| Movimientos (Pages) | DEV     | `finteam-movimientos-dev`  | `https://finteam-movimientos-dev.pages.dev`         |
| Movimientos (Pages) | PROD    | `finteam-movimientos-prod` | `https://finteam-movimientos-prod.pages.dev`        |

## Consecuencias

- Los secretos de Cloudflare (`CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`),
  los de Supabase (`SUPABASE_DB_URL_DEV`, `SUPABASE_DB_URL_PROD`) y los de la
  API en Wrangler se cargan por separado en los entornos `development` y
  `production`. Las variables públicas del Shell (`FT_SUPABASE_URL`,
  `FT_SUPABASE_ANON_KEY`, URLs de API y remotos) se definen también por entorno.
- El CI valida y escanea los builds del frontend en cada PR; la protección de
  ramas en GitHub debe exigir ese check para bloquear la fusión.
- Los orígenes CORS de la API se fijan por entorno con las URLs del Shell:
  `https://finteam-shell-dev.pages.dev` en DEV y
  `https://finteam-shell-prod.pages.dev` en PROD.
- Si se cambia el nombre de un proyecto de Pages o se añade un dominio propio,
  hay que actualizar las variables de entorno y los orígenes permitidos.
- Un PR a `dev` no despliega nada; el despliegue ocurre al fusionar en `dev`.
  Para PROD siempre hay un paso adicional de promoción a `main` y la aprobación
  del entorno `production`.
