# FinTeam — MVP 0: Brief y User Stories

**Versión:** 0.1 | **Fecha:** 2026-11-29 | **Depende de:** PRD v0.3 | **Estado:** Cerrado (2026-12-27)

## 1. Brief

**Objetivo.** Dejar funcionando la infraestructura, el esqueleto de micro frontends y la base PWA, para que cada MVP posterior se construya sobre un pipeline que ya despliega.

**Criterio de aceptación global.** Una app Angular (Shell más dos remotos) desplegada en Cloudflare Pages, instalable como PWA en Android y escritorio, que consume una API Hono desplegada en Cloudflare Workers. Existen entornos DEV y PROD, CI/CD y migraciones de base de datos automatizadas.

**Dentro del alcance**

- Monorepo, Shell Angular y dos remotos de prueba (`mfe-dashboard`, `mfe-movimientos`). Los demás remotos se crean en el MVP que los necesita.
- API Hono mínima (`/health`), contratos compartidos y cliente HTTP único.
- Proyecto Supabase con migraciones versionadas.
- Manifest y service worker (instalación, caché estático, actualización).
- Entornos, secretos, CI/CD y documentación de arquitectura.

**Fuera del alcance:** login, tablas de negocio, notificaciones push, resto de remotos.

**Decisiones técnicas que se cierran como ADR en este MVP**

- ADR-011: Native Federation frente a Module Federation.
- Gestor del monorepo (pnpm workspaces, con o sin Nx o Turborepo).
- Estrategia de service worker (el de Angular o uno propio con Workbox) compatible con remotos y con un futuro handler `push`.
- Herramientas de prueba (unitarias y e2e).
- Proyectos Supabase: verificar si el plan gratuito permite dos proyectos activos (DEV y PROD). Si no, usar un solo proyecto con esquemas separados y documentarlo.

**Riesgos**

- El service worker puede cachear el manifiesto de federación y servir remotos obsoletos.
- CORS entre Pages y Workers.
- Singletons compartidos con versiones incompatibles.
- Límites gratuitos de builds, minutos de CI y proyectos (verificar cifras vigentes).

**Métricas de aprendizaje (baseline).** Tamaño de bundle por app, tiempo de build, tiempo de carga de un remoto, número de dependencias compartidas e incidencias de versión.

## 2. Definición de terminado (común a todas las stories)

- Código revisado y fusionado en `main` mediante PR con CI en verde.
- Pruebas de los criterios de aceptación (unitarias, de integración o e2e según aplique).
- Cambios de base de datos como migración versionada.
- Contratos actualizados en `packages/contracts` y en `openapi.yaml`.
- Sin secretos en el repositorio ni en el bundle del front.
- Documentación o ADR actualizados si se tomó una decisión.
- Verificado en DEV.

## 3. User stories

### US-0.1 Monorepo y estructura

**Como** desarrollador **quiero** un repositorio con estructura estándar **para** trabajar Shell, remotos, API y base de datos con un solo flujo.

- **Dado** un clon limpio, **cuando** ejecuto `pnpm install` y `pnpm build`, **entonces** todos los paquetes compilan sin errores.
- **Dado** el repositorio, **entonces** existen `apps/shell`, `apps/mfe-dashboard`, `apps/mfe-movimientos`, `apps/api`, `packages/contracts`, `packages/ui`, `supabase/migrations` y `docs/`.
- **Dado** un commit, **cuando** se ejecuta el hook previo, **entonces** se aplican lint, formato y TypeScript estricto.

**Validaciones:** versión de Node fijada; `.env.example` presente; `.gitignore` cubre secretos. **Pruebas:** build en CI sobre un clon limpio. **Depende de:** nada.

### US-0.2 Supabase y migraciones versionadas

**Como** desarrollador **quiero** migraciones versionadas aplicables por entorno **para** evolucionar el esquema sin cambios manuales.

- **Dado** el proyecto DEV, **cuando** se aplican las migraciones, **entonces** se crea el esquema base y la función que mantiene `FechaActualizacion`.
- **Dado** una migración nueva en un PR, **cuando** se fusiona, **entonces** CI la aplica en DEV; en PROD requiere aprobación manual.
- **Dado** una migración fallida, **entonces** el despliegue se detiene y el procedimiento de reversión está documentado.

**Pruebas:** aplicar desde cero en una base vacía. **Depende de:** US-0.1.

### US-0.3 API Hono mínima

**Como** desarrollador **quiero** una API desplegada con convenciones base **para** construir sobre ella los demás módulos.

- **Dado** la API desplegada, **cuando** llamo `GET /api/v1/health`, **entonces** recibo 200 con `status`, `version`, `env` y `time`.
- **Dado** una entrada inválida, **entonces** la validación Zod responde 400 con formato de error uniforme (`application/problem+json`) y un `requestId`.
- **Dado** una solicitud desde un origen no permitido, **entonces** CORS la rechaza; solo se aceptan los orígenes del Shell de cada entorno.
- **Dado** un error interno, **entonces** la respuesta no expone detalles internos.

**Pruebas:** unitarias de health, errores y CORS. **Depende de:** US-0.1.

### US-0.4 Shell Angular responsivo y desplegado

**Como** usuario **quiero** abrir la aplicación desde escritorio o Android **para** ver la estructura de navegación.

- **Dado** una pantalla de escritorio, **entonces** se muestra navegación lateral; **dado** un móvil, **entonces** navegación inferior; en portrait y landscape sin scroll horizontal innecesario.
- **Dado** la app, **entonces** existen rutas para Dashboard, Movimientos, Recurrentes, Calendario, Equipo y Configuración (placeholders) y el botón de agregar movimiento es visible en todas.
- **Dado** una ruta desconocida, **entonces** se muestra una página 404 con enlace al inicio.
- **Dado** un push a `main`, **entonces** el Shell queda desplegado en Cloudflare Pages DEV.

**Pruebas:** e2e de navegación y de breakpoints. **Depende de:** US-0.1.

### US-0.5 Federación: Shell más dos remotos

**Como** desarrollador **quiero** que el Shell cargue remotos desplegados de forma independiente **para** validar la arquitectura de micro frontends.

- **Dado** el Shell, **cuando** navego a Dashboard o Movimientos, **entonces** se carga el remoto correspondiente bajo demanda (lazy) desde la URL definida por entorno.
- **Dado** un remoto no disponible, **entonces** el Shell muestra un mensaje con botón de reintento sin romper el resto de la aplicación.
- **Dado** Angular y RxJS, **entonces** se comparten como singletons compatibles y no hay copias duplicadas en los bundles (verificado).
- **Dado** un cambio en un remoto, **cuando** se despliega, **entonces** el Shell lo muestra sin recompilarse.

**Pruebas:** e2e con remoto activo y con remoto caído. **Depende de:** US-0.4, US-0.6.

### US-0.6 Contratos compartidos y cliente HTTP

**Como** desarrollador **quiero** contratos tipados compartidos entre API y front **para** evitar divergencias.

- **Dado** `packages/contracts`, **entonces** define los esquemas Zod `HealthResponse` y `ProblemDetails` y exporta sus tipos.
- **Dado** la API, **entonces** valida y serializa con esos esquemas, y se genera `openapi.yaml` a partir de ellos.
- **Dado** el Shell, **entonces** existe un único cliente HTTP (servicio singleton) que los remotos reutilizan, con interceptor de errores unificado.
- **Dado** el Shell cargado, **cuando** la API responde, **entonces** se muestra el estado de la API; **cuando** no responde, un mensaje claro.

**Pruebas:** unitarias de contratos; e2e del estado de la API. **Depende de:** US-0.3, US-0.4.

### US-0.7 PWA base

**Como** usuario **quiero** instalar la aplicación en Android y escritorio **para** abrirla como una app.

- **Dado** Chrome en Android o escritorio, **entonces** la app es instalable (manifest con nombre, iconos 192 y 512 más maskable, `display: standalone` y colores).
- **Dado** el service worker en producción, **entonces** cachea los recursos estáticos del Shell.
- **Dado** un nuevo despliegue de un remoto, **entonces** los manifiestos de federación no se sirven obsoletos (estrategia de red primero o revalidación) y el remoto actualizado aparece sin reinstalar.
- **Dado** que no hay red, **entonces** se muestra una página offline mínima.
- **Dado** una nueva versión de la app, **entonces** se avisa «Nueva versión disponible» y se recarga al aceptar.
- **Dado** el diseño del service worker, **entonces** admite añadir después un handler `push` sin reescribirlo.

**Pruebas:** manual en Android real y escritorio; e2e de la página offline. **Depende de:** US-0.4 (idealmente US-0.5).

### US-0.8 Entornos y secretos

**Como** desarrollador **quiero** entornos DEV y PROD separados con secretos gestionados **para** no exponer credenciales.

- **Dado** cada entorno, **entonces** tiene sus URLs de API, de Supabase y su clave pública (anon) configuradas por entorno.
- **Dado** los secretos de la API, **entonces** viven en secretos de Wrangler y de GitHub, nunca en el repositorio.
- **Dado** un build del front, **cuando** CI escanea el resultado, **entonces** falla si encuentra el service role u otro secreto.
- **Dado** `.env.example`, **entonces** documenta cada variable.

**Pruebas:** script de verificación en CI. **Depende de:** US-0.2, US-0.3.

### US-0.9 CI/CD

**Como** desarrollador **quiero** un pipeline que valide y despliegue **para** entregar cambios de forma repetible.

- **Dado** un PR, **entonces** corren lint, pruebas y build, y se bloquea la fusión si fallan.
- **Dado** un merge a `main`, **entonces** se despliega a DEV (migraciones primero, luego API, Shell y remotos).
- **Dado** un tag de versión, **entonces** se despliega a PROD tras aprobación manual.
- **Dado** el despliegue, **entonces** se hace por subida directa desde GitHub Actions (sin depender del límite de builds de Pages) y solo se construye lo afectado, para cuidar los minutos gratuitos.

**Pruebas:** ejecución completa en DEV. **Depende de:** US-0.1, US-0.8.

### US-0.10 Documentación y línea base

**Como** desarrollador **quiero** documentación mínima y métricas base **para** retomar el proyecto y evaluar los micro frontends.

- **Dado** `docs/`, **entonces** contiene el PRD v0.3, los ADR de las decisiones tomadas hasta ahora (incluido ADR-011) y un diagrama de arquitectura.
- **Dado** el `README`, **entonces** una persona nueva levanta el entorno local en menos de 15 minutos siguiendo solo ese archivo.
- **Dado** el cierre del MVP, **entonces** queda registrada la línea base de métricas de micro frontends (sección 1).
- **Dado** los siguientes MVP, **entonces** existen plantillas de brief y de user story.

**Pruebas:** seguir el README en un clon limpio. **Depende de:** todas.

**Cierre de la US-0.10:** [Arquitectura y diagrama](../arquitectura.md) ·
[Línea base de métricas](../metrics/linea-base-mvp-0.md) ·
[Plantilla de brief](plantillas/plantilla-brief-mvp.md) ·
[Plantilla de user story](plantillas/plantilla-user-story.md).

## 4. Dependencias y orden sugerido

| Story | Depende de |
| --- | --- |
| US-0.1 | — |
| US-0.2, US-0.3, US-0.4 | US-0.1 |
| US-0.6 | US-0.3, US-0.4 |
| US-0.5 | US-0.4, US-0.6 |
| US-0.7 | US-0.4 (idealmente US-0.5) |
| US-0.8 | US-0.2, US-0.3 |
| US-0.9 | US-0.1, US-0.8 |
| US-0.10 | todas |

En US-0.1 se deja un CI mínimo (lint y build); US-0.9 lo completa con los despliegues.

## 5. Plantilla de user story (para los siguientes MVP)

```text
### US-X.Y Título
Como <rol> quiero <capacidad> para <beneficio>.
- Dado / Cuando / Entonces (2 a 5 criterios verificables)
Validaciones y errores: <reglas, mensajes, códigos HTTP>
Permisos: <quién puede y quién no; en front, API y RLS>
Datos y API: <tablas, migración, endpoints, contratos>
Pruebas: <unitarias, integración, aislamiento entre equipos, e2e>
Depende de: <stories>
```
