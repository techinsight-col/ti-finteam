# FinTeam - MVP N: <Título> — Brief

**Versión:** 0.1 | **Fecha:** AAAA-MM-DD | **Depende de:** <PRD v0.3, ADR y MVP anterior> | **Estado:** Borrador | Listo para planificar | En ejecución | Cerrado

## 1. Brief

**Objetivo.** <Qué capacidad deja funcionando el MVP y para qué sirve.>

**Criterio de aceptación global.** <Escenario verificable de extremo a extremo,
idealmente en DEV, que demuestra que el MVP está completo.>

**Dentro del alcance**

- <Funcionalidades, tablas, endpoints, remotos y automatizaciones incluidos.>

**Fuera del alcance:** <Lo que se difiere explícitamente a otro MVP.>

**Decisiones técnicas que se cierran como ADR en este MVP**

- <Decisión pendiente que se resolverá y registrará como ADR.>

**Decisiones tomadas (opcionales, confirmadas el AAAA-MM-DD)**

| Id | Tema | Decisión |
| --- | --- | --- |
| P-N.1 | <Tema> | <Decisión cerrada> |

**Riesgos**

- <Riesgo técnico o de producto y cómo se mitiga.>

**Métricas de aprendizaje (baseline).** <Qué se mide en este MVP (tiempo de
build, tamaño de bundle, tiempo de carga, dependencias compartidas, incidencias
de versión, CPU por petición, etc.) y contra qué línea base se compara.>

## 2. Definición de terminado (común a todas las stories)

- Código revisado y fusionado en `dev` mediante PR con CI en verde; al cerrar el
  MVP, promocionado a `main` mediante PR.
- Pruebas de los criterios de aceptación (unitarias, de integración o e2e según
  aplique).
- Cambios de base de datos como migración versionada.
- Contratos actualizados en `packages/contracts` y en `openapi.yaml`.
- Sin secretos en el repositorio ni en el bundle del frontend
  (`pnpm verify:secrets`).
- Documentación o ADR actualizados si se tomó una decisión.
- Verificado en DEV.
- Línea base de métricas del MVP registrada al cierre.

## 3. Modelo de datos y seguridad

<Si aplica: tablas, columnas, restricciones, funciones SQL/RPC, RLS, permisos y
reglas de aislamiento entre equipos.>

## 4. Contratos de API

<Si aplica: tabla de método y ruta, quién puede llamarla, respuestas y errores
con `application/problem+json` y `requestId`. Enlazar `openapi.yaml` y
`packages/contracts`.>

## 5. User stories

Crear una sección por historia usando la
[plantilla de user story](plantilla-user-story.md):

```text
### US-N.1 Título
...
```

## 6. Dependencias y orden sugerido

| Story | Depende de |
| --- | --- |
| US-N.1 | - |
| US-N.2 | US-N.1 |

## 7. Cierre del MVP

- [ ] Todas las US cumplen la definición de terminado y están verificadas en DEV.
- [ ] ADR de las decisiones del MVP registrados en `docs/adr/`.
- [ ] Contratos y `openapi.yaml` actualizados.
- [ ] Línea base de métricas registrada en `docs/metrics/`.
- [ ] Demostración o comprobación manual documentada (incluidos dispositivos
      reales si aplica).
