# ADR-012 — Monorepo y gestor de paquetes

- **Estado:** Aceptada
- **Fecha:** 2026-11-29
- **Contexto:** US-0.1 (monorepo y estructura), MVP 0.

## Contexto

El proyecto necesita un único repositorio con el Shell, dos remotos de prueba,
la API, los contratos compartidos, la UI compartida y las migraciones de
Supabase. El pipeline debe compilar todo en un clon limpio, y más adelante
(US-0.9) solo debe construir y desplegar lo afectado para cuidar los minutos
gratuitos de CI.

Las opciones consideradas fueron:

1. pnpm workspaces solo.
2. pnpm workspaces + Nx.
3. pnpm workspaces + Turborepo.

## Decisión

Usar **pnpm workspaces + Turborepo**.

- **pnpm** por su resolución estricta de dependencias (evita dependencias
  fantasma), su velocidad y el soporte nativo de workspaces con el protocolo
  `workspace:` cuando haga falta.
- **Turborepo** porque aporta grafo de tareas, caché local y builds afectados
  con muy poca configuración, sin imponer generadores ni una estructura de
  proyecto concreta.
- **Sin Nx** en MVP 0: su valor principal (generadores y grafo avanzado) no
  compensa la complejidad para seis paquetes.

### Paquetes internos "source-first"

`packages/contracts` y `packages/ui` se consumen como código TypeScript
directamente (`exports` apunta a `src/index.ts`). Su tarea `build` ejecuta
`tsc --noEmit`, de modo que valida tipos sin generar artefactos. El bundler de
cada consumidor (Angular o Wrangler) compila el código.

Ventajas: no hay `dist` obsoleto, el hot reload funciona sin pasos previos y se
elimina el orden de build entre paquetes. Cuando un paquete necesite publicarse
fuera del monorepo se evaluará un build con emisión de artefactos.

## Consecuencias

- Todos los paquetes declaran sus scripts `build`, `lint`, `typecheck` y, cuando
  aplique, `test`; Turborepo los orquesta.
- El lockfile es único (`pnpm-lock.yaml`) y se instala con
  `pnpm install --frozen-lockfile` en CI.
- La versión de Node se fija en `.nvmrc` y en `engines`; pnpm se fija con
  `packageManager`.
- Los paquetes internos usan el scope `@finteam/*`.
