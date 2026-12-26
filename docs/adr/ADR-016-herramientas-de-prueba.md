# ADR-016 — Herramientas de prueba: Vitest y Playwright

- **Estado:** Aceptada
- **Fecha:** 2026-12-25
- **Contexto:** US-0.4 (Shell responsivo y pruebas e2e), US-0.1 y US-0.9.

## Contexto

El monorepo necesita pruebas unitarias rápidas y pruebas end-to-end que
verifiquen la navegación y el comportamiento responsivo del Shell en un
navegador real, ejecutables en CI dentro de la capa gratuita.

## Decisión

- **Pruebas unitarias y de integración:** Vitest. El builder `@angular/build`
  de Angular 22 ya lo usa en el Shell; la API y los contratos usan Vitest con
  Node. Una sola herramienta para todo el monorepo.
- **Pruebas end-to-end:** Playwright en `apps/shell/e2e`, con la aplicación
  levantada por `ng serve` mediante `webServer`. En CI se instala solo Chromium
  con `playwright install --with-deps chromium` y se ejecuta `pnpm test:e2e`.
- Las pruebas e2e cubren la navegación entre secciones, la página 404, el botón
  de agregar movimiento, el estado de la API con respuesta y sin respuesta, la
  reutilización del cliente HTTP compartido y los breakpoints de escritorio,
  móvil portrait y móvil landscape (incluido que no haya scroll horizontal).

## Alternativas consideradas

1. **Jasmine + Karma.** Requiere navegador para pruebas unitarias y tiene más
   configuración en Angular 22; el builder actual ya integra Vitest.
2. **Jest.** Añade un segundo runner y transformaciones que Angular 22 no
   necesita.
3. **Cypress.** Cumple el objetivo, pero es más pesado para CI y para este
   alcance Playwright ofrece manejo de viewports y servidor de pruebas con menor
   configuración.

## Consecuencias

- Las pruebas unitarias corren en jsdom con Vitest y las e2e en Chromium real.
- CI descarga Chromium en cada ejecución; se puede cachear más adelante si el
  tiempo de ejecución lo justifica.
- Los futuros remotos pueden añadir pruebas Playwright reutilizando el mismo
  enfoque de `webServer`.
