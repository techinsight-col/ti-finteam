# Arquitectura de FinTeam (MVP 0)

**Fecha:** 2026-12-27 | **Alcance:** MVP 0 | **Referencia:** [PRD v0.3](product/PRD%20Especificaci%C3%B3n%20v0.3.md)

## Vista general

```mermaid
flowchart TB
  subgraph Browser["Navegador (escritorio o Android)"]
    Shell["Shell Angular<br/>Cloudflare Pages<br/>rutas, navegación, estado de API,<br/>config.json y PWA"]
    Dashboard["mfe-dashboard<br/>Cloudflare Pages<br/>remoto Native Federation"]
    Movimientos["mfe-movimientos<br/>Cloudflare Pages<br/>remoto Native Federation"]
    Equipo["mfe-equipo<br/>Cloudflare Pages<br/>remoto Native Federation"]
    Shared["Compartidos singleton<br/>Angular, RxJS y @finteam/http-client"]
    Shell -.->|carga perezosa| Dashboard
    Shell -.->|carga perezosa| Movimientos
    Shell -.->|carga perezosa| Equipo
    Shell --- Shared
    Dashboard --- Shared
    Movimientos --- Shared
    Equipo --- Shared
  end

  API["API Hono<br/>Cloudflare Workers<br/>/api/v1/health, CORS y RFC 9457"]
  DB["Supabase<br/>PostgreSQL + Auth<br/>migraciones versionadas"]
  CI["GitHub Actions<br/>CI en PR; deploy.yml<br/>valida migraciones y despliega<br/>API, Shell y remotos"]
  GHSecrets["Secretos y variables de GitHub<br/>development / production"]
  WranglerSecrets["Secretos de Wrangler<br/>dev / production"]

  Shell -->|fetch /api/v1/health| API
  Dashboard -->|ApiClient compartido| API
  Movimientos -->|ApiClient compartido| API
  Equipo -->|ApiClient compartido| API
  API -->|PostgreSQL, RLS con JWT en MVP posteriores| DB
  CI -->|Pages, subida directa| Shell
  CI -->|Pages, subida directa| Dashboard
  CI -->|Pages, subida directa| Movimientos
  CI -->|Pages, subida directa| Equipo
  CI -->|wrangler deploy| API
  CI -->|supabase db push| DB
  CI --- GHSecrets
  WranglerSecrets --- API
```

## Componentes

| Componente           | Ubicación                                                       | Responsabilidad                                                                                                                               |
| -------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Shell                | `apps/shell`                                                    | Navegación lateral/inferior, rutas y placeholders, estado de la API, configuración de runtime (`config.json`), service worker y manifest PWA. |
| Remotos              | `apps/mfe-dashboard`, `apps/mfe-movimientos`, `apps/mfe-equipo` | Micro frontends desplegados por separado; exponen `./Component` y consumen `@finteam/http-client` como singleton compartido.                  |
| Paquetes compartidos | `packages/contracts`, `packages/http-client`, `packages/ui`     | Contratos Zod (`HealthResponse`, `ProblemDetails`), cliente HTTP con interceptor de errores y tokens de diseño.                               |
| API                  | `apps/api`                                                      | Hono sobre Cloudflare Workers: `GET /api/v1/health`, CORS por entorno, errores `application/problem+json` con `requestId`.                    |
| Base de datos        | `supabase/`                                                     | Migraciones SQL versionadas, pruebas pgTAP y seed solo local.                                                                                 |
| CI/CD                | `.github/workflows/`                                            | Validación en PR; despliegue ordenado a DEV/PROD, solo de lo afectado y con subida directa a Cloudflare.                                      |
| Documentación        | `docs/`                                                         | PRD, ADRs, arquitectura, migraciones, despliegue, plantillas y línea base de métricas.                                                        |

## Flujo de una petición

1. El Shell carga `config.json` (URL de la API, Supabase y remotos) y arranca Angular.
2. Al navegar a Dashboard, Movimientos o Equipo, el Shell resuelve la URL del remoto desde
   `config.json` y pide su `remoteEntry.json` sin caché; si el remoto falla o
   tarda demasiado, muestra un estado de error con botón de reintento.
3. El Shell consulta `GET /api/v1/health` (y los remotos reutilizan el mismo
   `ApiClient`) usando el interceptor que normaliza timeouts, errores de red y
   `ProblemDetails` a `ApiError`.
4. La API valida y serializa con los esquemas de `packages/contracts`; los
   errores incluyen `requestId` y nunca exponen detalles internos.

## Micro frontends y PWA

- **Native Federation** (ADR-011): el Shell y los remotos comparten
  `@angular/core`, `@angular/common`, `@angular/router`, `rxjs`, `tslib` y
  `@finteam/http-client` como singleton con `strictVersion`. `pnpm verify:federation`
  y las e2e comprueban versiones y ausencia de copias duplicadas.
- **Equipo activo (US-1.7):** el Shell lo restaura desde almacenamiento local con
  respaldo en el primer equipo de la lista, lo muestra en un selector y lo
  publica en `ActiveTeamService` de `@finteam/http-client`. Al ser un singleton
  compartido, los remotos se actualizan al cambiar de equipo sin recargar la
  página.
- **Configuración por entorno:** las URLs de API, Supabase y remotos se generan
  en `config.json` durante el despliegue; cambiar un remoto o una URL no exige
  recompilar el Shell.
- **PWA** (ADR-017): manifest instalable con iconos 192/512 y maskable; service
  worker propio en TypeScript que precachea los estáticos del Shell, sirve
  `offline.html` sin red, no cachea `remoteEntry.json` ni `config.json`, avisa
  de nuevas versiones y deja registrado un handler `push` extensible.

## Entornos y despliegue

- `dev` despliega automáticamente en `development` (DEV) al fusionar un PR.
- `main` y los tags `v*` despliegan en `production` (PROD) tras aprobación
  manual del entorno de GitHub.
- Cada ejecución de `deploy.yml` detecta cambios por rutas y solo construye lo
  afectado. Si cambió `supabase/**`, primero valida las migraciones desde cero en
  local; después aplica migraciones, API, Shell, Dashboard, Movimientos y
  Equipo, en ese orden.
- Los secretos viven en GitHub Environments y en secretos de Wrangler; el
  frontend solo recibe valores públicos. El CI y cada despliegue escanean los
  builds del frontend con `pnpm verify:secrets`.

Detalles operativos: [Despliegue en Cloudflare](deploy/cloudflare.md) y
[Migraciones](database/migraciones.md).

## Autenticación

- El acceso es solo con Google a través de Supabase Auth; el registro con correo
  y contraseña está deshabilitado en todos los entornos (US-1.1).
- Cada entorno (DEV y PROD) tiene su proyecto Supabase, su cliente OAuth de
  Google y su lista de URLs de redirección limitada al Shell correspondiente.
- El Shell protege las rutas con un guard: sin sesión activa redirige a
  `/login` y, tras entrar, regresa a la ruta solicitada (US-1.3).
- El inicio de sesión usa el flujo PKCE de Supabase Auth: el Shell canjea el
  `code` del callback, limpia la URL y guarda la sesión en almacenamiento local
  con try/catch. En el frontend solo viaja la clave `anon` pública, nunca
  secretos.
- La sesión se restaura al recargar o reabrir la PWA; el token se renueva en
  segundo plano antes de vencer y, si la renovación falla, se vuelve al login.
- Cerrar sesión revoca la sesión en Supabase, borra la sesión local y el
  equipo activo guardado, y vuelve a `/login`.
- La API valida los JWT con las claves públicas asimétricas (ES256/JWKS) del
  proyecto, sin usar el secreto compartido (ADR-018).
- Cada petición autenticada crea su propio cliente de datos contra PostgREST
  con el JWT del usuario y la clave pública `anon`; RLS se evalúa con ese JWT
  como segunda capa real (ADR-005, US-1.5). El entorno del módulo HTTP no
  contiene la clave de service role: solo el módulo del cron puede usar el
  cliente privilegiado, y una regla de ESLint más una prueba de arquitectura
  lo impiden fuera de `apps/api/src/cron`. Cada petición admite como máximo 3
  llamadas a Supabase (presupuesto del cliente de datos).
- El Worker declara un único Cron Trigger diario por entorno (`0 11 * * *`,
  06:00 America/Bogota) para mantener activo el proyecto de Supabase (US-1.18,
  P-1.5). El manejador `scheduled` delega en `apps/api/src/cron`: ejecuta una
  única consulta de solo lectura con el cliente aislado de service role y
  registra `cron.heartbeat` con resultado y CPU en Workers Logs. Un fallo del
  latido se registra y no afecta a los endpoints HTTP; en el MVP 4 la misma
  tarea se amplía con las recurrencias sin crear otro Cron Trigger.
- Guía de configuración y verificación:
  [Google OAuth y Supabase Auth](auth/configuracion-google-oauth.md).

## Decisiones registradas

- [ADR-011: Native Federation](adr/ADR-011-native-federation.md)
- [ADR-012: monorepo con pnpm y Turborepo](adr/ADR-012-monorepo-y-gestor-de-paquetes.md)
- [ADR-013: nomenclatura de la base de datos](adr/ADR-013-nomenclatura-base-de-datos.md)
- [ADR-014: proyectos Supabase DEV y PROD](adr/ADR-014-proyectos-supabase-dev-y-prod.md)
- [ADR-015: ramas `dev`/`main` y despliegue por entorno](adr/ADR-015-ramas-dev-main-y-despliegue-por-entorno.md)
- [ADR-016: Vitest y Playwright](adr/ADR-016-herramientas-de-prueba.md)
- [ADR-017: estrategia del service worker](adr/ADR-017-estrategia-service-worker.md)
- [ADR-018: firma asimétrica de JWT de Supabase y JWKS en Workers](adr/ADR-018-firma-jwt-supabase-jwks.md)

## Límites del MVP 0

Quedan fuera de este alcance el login, las tablas de negocio (solo existe el
esquema base `Usuarios` y la función `FechaActualizacion`), las notificaciones
push efectivas y el resto de remotos. Se abordan en los siguientes MVP.
