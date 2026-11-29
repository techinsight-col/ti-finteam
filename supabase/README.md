# Supabase

Migraciones versionadas y configuración local del proyecto Supabase.

- `migrations/`: migraciones SQL versionadas. Se aplican por entorno (DEV y PROD)
  en el pipeline de CI/CD.
- La creación del esquema base y la función que mantiene `FechaActualizacion`
  llegan en **US-0.2**.

No se versionan secretos: las claves viven en los secretos de GitHub y de
Wrangler (ver `.env.example`).
