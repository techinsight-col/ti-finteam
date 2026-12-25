# ADR-014 — Proyectos Supabase DEV y PROD en el plan gratuito

- **Estado:** Aceptada
- **Fecha:** 2026-11-29
- **Contexto:** US-0.2 (migraciones por entorno), MVP 0.

## Contexto

La historia exige aplicar migraciones en DEV de forma automática y en PROD tras
una aprobación manual. También exige verificar que la solución cabe en los
planes gratuitos y documentar la decisión si dos proyectos no fueran viables.

Opciones consideradas:

1. **Un solo proyecto Supabase con dos esquemas** (`dev` y `prod`).
2. **Dos proyectos gratuitos separados** (DEV y PROD).
3. **Un plan de pago** con proyectos ilimitados y backups.

## Verificación del plan gratuito

Consultado en <https://supabase.com/pricing> el **2026-11-29**:

- El plan Free permite **2 proyectos activos** por organización.
- Cada proyecto incluye 500 MB de base de datos, 1 GB de almacenamiento y
  5 GB de egress.
- Los proyectos se **pausan tras una semana sin actividad**.
- No incluye backups descargables ni Point-in-Time Recovery (PITR).

Los límites pueden cambiar; si Supabase los reduce, esta decisión se revisa.

## Decisión

Usar **dos proyectos gratuitos separados**, uno para DEV y otro para PROD.

- Aislamiento real: un error en DEV (incluido un `db reset` accidental) no puede
  tocar datos de PROD.
- Cada proyecto tiene su propia URL, claves y cadena de conexión; los secretos
  se separan por entorno de GitHub (`development` y `production`).
- El pipeline aplica migraciones a DEV en cada push a `dev` y a PROD en cada
  push a `main` tras la aprobación del entorno `production` (ver ADR-015).
- Se descarta un solo proyecto con dos esquemas: comparte credenciales,
  conexiones y cuota, y un error de configuración puede filtrar datos entre
  entornos.
- Se descarta el plan de pago en MVP 0: el coste no está justificado y los
  requisitos caben en el plan gratuito.

## Consecuencias

- **Pausa por inactividad.** DEV puede pausarse si pasa una semana sin uso. Hay
  que reactivarlo desde el dashboard antes de aplicar migraciones; el pipeline
  fallará de forma visible si la base está pausada. No se programa un ping
  automático porque consumiría minutos de CI sin aportar valor.
- **Sin backups gestionados.** Antes de migraciones destructivas se toma un
  volcado manual con `supabase db dump` (ver `docs/database/migraciones.md`).
  No hay PITR: la recuperación se basa en ese volcado.
- **Cuota compartida por proyecto.** Los 500 MB y 5 GB de egress son por
  proyecto, no por organización; DEV y PROD no se restan entre sí.
- **Límite de dos proyectos.** No hay espacio para un tercer entorno (staging)
  sin actualizar el plan. Si en el futuro se necesita, se evaluará el plan Pro
  o preview branches.
- **Migraciones idénticas.** El mismo historial se aplica en ambos proyectos;
  las diferencias de datos o configuración se gestionan fuera de las
  migraciones.
