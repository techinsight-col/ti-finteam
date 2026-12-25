# FinTeam

PWA para administrar de forma colaborativa los ingresos, gastos y obligaciones
recurrentes de equipos (familias, hogares, grupos pequeños).

Este repositorio es un monorepo con el Shell, los micro frontends, la API y las
migraciones de base de datos.

## Requisitos

- **Node.js 24.16.0** (ver `.nvmrc`; usa `nvm use` o `fnm use`).
- **pnpm 10** (`corepack enable pnpm` o `npm install -g pnpm@10`).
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

Copia `.env.example` a `.env` para desarrollo local. La inyección de variables
por entorno (DEV/PROD) se completa en US-0.8.

## Estructura

```text
apps/
  shell/            Shell Angular: navegación, autenticación y cliente HTTP.
  mfe-dashboard/    Remoto de Dashboard (prueba de federación).
  mfe-movimientos/  Remoto de Movimientos (prueba de federación).
  api/              API REST con Hono sobre Cloudflare Workers.
packages/
  contracts/        Esquemas Zod y tipos compartidos entre API y frontend.
  ui/               Tokens de diseño y componentes compartidos.
supabase/
  migrations/       Migraciones SQL versionadas.
docs/
  product/          PRD vigente.
  mvp/              Brief y user stories del MVP en curso.
  adr/              Registro de decisiones de arquitectura.
```

## Scripts

| Script              | Descripción                             |
| ------------------- | --------------------------------------- |
| `pnpm dev`          | Levanta todas las apps en paralelo.     |
| `pnpm build`        | Compila todos los paquetes (Turborepo). |
| `pnpm lint`         | Ejecuta ESLint en todos los paquetes.   |
| `pnpm typecheck`    | Verifica TypeScript en modo estricto.   |
| `pnpm test`         | Ejecuta las pruebas unitarias.          |
| `pnpm format`       | Formatea con Prettier.                  |
| `pnpm format:check` | Verifica el formato sin escribir.       |

El hook `pre-commit` (Husky) aplica Prettier y ESLint a los archivos preparados y
verifica TypeScript en todo el monorepo.

## Documentación

- [PRD v0.3](docs/product/PRD%20Especificaci%C3%B3n%20v0.3.md)
- [MVP 0: brief y user stories](docs/mvp/MVP%200%20Brief%20y%20User%20Stories.md)
- [ADR-011: Native Federation](docs/adr/ADR-011-native-federation.md)
- [ADR-012: monorepo y gestor de paquetes](docs/adr/ADR-012-monorepo-y-gestor-de-paquetes.md)
