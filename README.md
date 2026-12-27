# FinTeam

PWA para administrar de forma colaborativa los ingresos, gastos y obligaciones
recurrentes de equipos (familias, hogares, grupos pequeños).

Este repositorio es un monorepo con el Shell, los micro frontends, la API y las
migraciones de base de datos.

## Requisitos

- **Node.js 24.16.0** (ver `.nvmrc`; usa `nvm use` o `fnm use`).
- **pnpm 10** (`corepack enable pnpm` o `npm install -g pnpm@10`).
- **Docker** en ejecución, solo para la base de datos local (Supabase CLI).
- Git.

## Puesta en marcha

```bash
pnpm install
pnpm build
```

Para desarrollo:

```bash
pnpm dev        # Shell (4200), Dashboard (4201), Movimientos (4202) y API (8787)
```

Ramas y despliegues: los PR se integran en `dev` y cada push a `dev` despliega
en DEV (migraciones primero, luego API, Shell y remotos, solo lo afectado);
`main` es la rama de producción y cada push a `main` o tag `v*` despliega en
PROD tras la aprobación manual del entorno `production` (ver ADR-015).

Copia `.env.example` a `.env` para desarrollo local; ahí está documentada cada
variable, dónde vive y qué es público o secreto. La configuración del Shell
se lee en tiempo de ejecución desde `config.json` (API, Supabase y remotos).

Para las pruebas e2e del Shell (Playwright), instala Chromium la primera vez:

```bash
pnpm --filter @finteam/shell exec playwright install chromium
pnpm test:e2e
```

`pnpm test:e2e` construye el Shell, copia el build de producción a
`.e2e-dist/` y levanta automáticamente el Shell de desarrollo (4200),
`mfe-dashboard` (4201), `mfe-movimientos` (4202) y el build de producción del
Shell (4173); las pruebas cubren carga diferida, remoto caído con reintento,
estado de la API, compartición de Angular/RxJS y del cliente HTTP, manifest
instalable, precaché del service worker, página offline y aviso de nueva
versión.

Para la base de datos local (requiere Docker):

```bash
pnpm db:start    # Supabase local: API 54321, Postgres 54322, Studio 54323
pnpm db:reset    # Recrea la base y aplica migraciones + seed
pnpm db:test     # Pruebas pgTAP del esquema
pnpm db:stop     # Detiene los contenedores
```

## Estructura

```text
apps/
  shell/            Shell Angular: navegación, autenticación y cliente HTTP.
  mfe-dashboard/    Remoto de Dashboard (prueba de federación).
  mfe-movimientos/  Remoto de Movimientos (prueba de federación).
  api/              API REST con Hono sobre Cloudflare Workers.
packages/
  contracts/        Esquemas Zod y tipos compartidos entre API y frontend.
  http-client/      Cliente HTTP singleton e interceptor de errores compartido.
  ui/               Tokens de diseño y componentes compartidos.
supabase/
  config.jsonc      Configuración del entorno local de Supabase.
  migrations/       Migraciones SQL versionadas.
  seed.sql          Datos de desarrollo (solo local).
  tests/            Pruebas pgTAP del esquema.
docs/
  product/          PRD vigente.
  mvp/              Brief y user stories del MVP en curso.
  database/         Guía de migraciones y reversión.
  adr/              Registro de decisiones de arquitectura.
```

## Scripts

| Script                   | Descripción                                               |
| ------------------------ | --------------------------------------------------------- |
| `pnpm dev`               | Levanta todas las apps en paralelo.                       |
| `pnpm build`             | Compila todos los paquetes (Turborepo).                   |
| `pnpm lint`              | Ejecuta ESLint en todos los paquetes.                     |
| `pnpm typecheck`         | Verifica TypeScript en modo estricto.                     |
| `pnpm test`              | Ejecuta las pruebas unitarias.                            |
| `pnpm test:e2e`          | Ejecuta las pruebas e2e del Shell.                        |
| `pnpm verify:federation` | Verifica los manifiestos de Native Federation.            |
| `pnpm verify:secrets`    | Falla si los builds del frontend contienen secretos.      |
| `pnpm test:scripts`      | Prueba los scripts de verificación (escáner de secretos). |
| `pnpm format`            | Formatea con Prettier.                                    |
| `pnpm format:check`      | Verifica el formato sin escribir.                         |
| `pnpm db:start`          | Levanta Supabase local (Docker).                          |
| `pnpm db:reset`          | Recrea la base y aplica migraciones.                      |
| `pnpm db:test`           | Ejecuta las pruebas pgTAP.                                |
| `pnpm db:stop`           | Detiene Supabase local.                                   |
| `pnpm db:push`           | Aplica migraciones al destino indicado.                   |

El hook `pre-commit` (Husky) aplica Prettier y ESLint a los archivos preparados y
verifica TypeScript en todo el monorepo.

## Documentación

- [PRD v0.3](docs/product/PRD%20Especificaci%C3%B3n%20v0.3.md)
- [MVP 0: brief y user stories](docs/mvp/MVP%200%20Brief%20y%20User%20Stories.md)
- [Migraciones y reversión](docs/database/migraciones.md)
- [ADR-011: Native Federation](docs/adr/ADR-011-native-federation.md)
- [ADR-012: monorepo y gestor de paquetes](docs/adr/ADR-012-monorepo-y-gestor-de-paquetes.md)
- [ADR-013: nomenclatura de la base de datos](docs/adr/ADR-013-nomenclatura-base-de-datos.md)
- [ADR-014: proyectos Supabase DEV y PROD](docs/adr/ADR-014-proyectos-supabase-dev-y-prod.md)
- [ADR-015: ramas dev/main y despliegue por entorno](docs/adr/ADR-015-ramas-dev-main-y-despliegue-por-entorno.md)
- [ADR-016: herramientas de prueba](docs/adr/ADR-016-herramientas-de-prueba.md)
- [ADR-017: estrategia de service worker](docs/adr/ADR-017-estrategia-service-worker.md)
- [Despliegue en Cloudflare](docs/deploy/cloudflare.md)
