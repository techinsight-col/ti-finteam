# Supabase

Configuración local, migraciones versionadas y pruebas del esquema.

- `config.jsonc`: configuración del stack local (puertos, Auth, seed, etc.).
  El acceso solo usa Google OAuth: el proveedor de correo está deshabilitado y
  las credenciales locales de Google se inyectan desde `.env`
  (`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` y
  `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`). Ver
  [`docs/auth/configuracion-google-oauth.md`](../docs/auth/configuracion-google-oauth.md).
- `migrations/`: migraciones SQL versionadas. Son la única fuente de verdad del
  esquema y se aplican por entorno desde GitHub Actions.
- `seed.sql`: datos de desarrollo; solo se cargan en local.
- `tests/`: pruebas pgTAP que validan el esquema tras un `db reset`.

Comandos habituales:

```bash
pnpm db:start
pnpm db:reset
pnpm db:test
pnpm db:stop
```

El procedimiento completo (pipeline, secretos y reversión) está en
[`docs/database/migraciones.md`](../docs/database/migraciones.md).
`pnpm verify:auth` valida que `config.jsonc` mantenga Google habilitado, el
correo deshabilitado y las redirecciones locales restringidas.

No se versionan secretos: las cadenas de conexión viven en los entornos de
GitHub (`development` y `production`) y las claves de la aplicación en los
secretos de Wrangler (ver `.env.example`).
