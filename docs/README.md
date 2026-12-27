# Documentación de FinTeam

Punto de entrada para retomar el proyecto.

## Producto y MVP

- [PRD v0.3](product/PRD%20Especificaci%C3%B3n%20v0.3.md): especificación vigente.
- [MVP 0: brief y user stories](mvp/MVP%200%20Brief%20y%20User%20Stories.md): cerrado el 2026-12-27.
- [MVP 0: línea base de métricas](metrics/linea-base-mvp-0.md): tamaño de bundles, tiempos de build y carga de remotos, dependencias compartidas e incidencias de versión.
- [MVP 1: autenticación y equipos — brief y user stories](mvp/MVP%201%20Autenticaci%C3%B3n%20y%20equipos%20%E2%80%94%20Brief%20y%20User%20Stories.md).
- [Plantilla de brief de MVP](mvp/plantillas/plantilla-brief-mvp.md).
- [Plantilla de user story](mvp/plantillas/plantilla-user-story.md).

## Arquitectura y operación

- [Arquitectura y diagrama](arquitectura.md).
- [Google OAuth y Supabase Auth](auth/configuracion-google-oauth.md).
- [Despliegue en Cloudflare](deploy/cloudflare.md).
- [Migraciones y reversión](database/migraciones.md).

## Decisiones (ADR)

- [ADR-011: Native Federation](adr/ADR-011-native-federation.md)
- [ADR-012: monorepo y gestor de paquetes](adr/ADR-012-monorepo-y-gestor-de-paquetes.md)
- [ADR-013: nomenclatura de la base de datos](adr/ADR-013-nomenclatura-base-de-datos.md)
- [ADR-014: proyectos Supabase DEV y PROD](adr/ADR-014-proyectos-supabase-dev-y-prod.md)
- [ADR-015: ramas `dev`/`main` y despliegue por entorno](adr/ADR-015-ramas-dev-main-y-despliegue-por-entorno.md)
- [ADR-016: herramientas de prueba](adr/ADR-016-herramientas-de-prueba.md)
- [ADR-017: estrategia del service worker](adr/ADR-017-estrategia-service-worker.md)
- [ADR-018: firma asimétrica de JWT de Supabase y JWKS en Workers](adr/ADR-018-firma-jwt-supabase-jwks.md)
