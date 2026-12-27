# Migraciones de base de datos

Las migraciones viven en `supabase/migrations/` y son la única fuente de verdad
del esquema. Ningún cambio se hace a mano en DEV o PROD: se escribe una
migración, se valida en local, se integra en `dev`, se promociona a `main` y el
pipeline la aplica.

## Entorno local

Requisitos: Docker en ejecución y dependencias instaladas (`pnpm install`).

```bash
pnpm db:start    # Levanta Postgres, Auth, API, Studio y Mailpit locales
pnpm db:reset    # Recrea la base y aplica todas las migraciones + seed
pnpm db:test     # Ejecuta las pruebas pgTAP de supabase/tests/
pnpm db:stop     # Detiene los contenedores conservando los datos
```

`pnpm db:start` publica la base en
`postgresql://postgres:postgres@127.0.0.1:54322/postgres` y Studio en
<http://127.0.0.1:54323>. `pnpm supabase stop --no-backup` borra también los
volúmenes locales.

Para crear una migración:

```bash
pnpm supabase migration new nombre_descriptivo
```

La CLI genera `supabase/migrations/<YYYYMMDDHHmmss>_nombre_descriptivo.sql`.
Escribe el SQL ahí y valida con `pnpm db:reset && pnpm db:test`.

## Reglas de las migraciones

- **Solo hacia adelante.** Una migración aplicada no se edita ni se borra:
  los entornos ya la registraron en `supabase_migrations.schema_migrations`.
  Para corregir algo se crea otra migración.
- **Orden por timestamp.** Los nombres deben ser crecientes. Si una migración
  se inserta con un timestamp anterior al último aplicado, `db push` la omite.
- **Atómica.** La CLI ejecuta cada archivo como un único lote: si una sentencia
  falla, no se confirma nada de ese archivo. No incluyas `commit;` a mitad de
  archivo, porque rompe esa garantía.
- **Sin datos de producción.** `seed.sql` es solo para local; `db push` no lo
  aplica salvo que se pase `--include-seed`, y el pipeline no lo hace.
- **Sin secretos.** Las migraciones no contienen contraseñas ni claves.
- **Operaciones largas.** Para tablas grandes, define `lock_timeout` y
  `statement_timeout` al inicio del archivo para no bloquear la aplicación.

Los identificadores siguen PascalCase entre comillas (ADR-013); las funciones
internas viven en el esquema `private`, que no se expone por la API.

## Puesta en marcha de DEV y PROD

Los dos proyectos se crean una sola vez (plan gratuito, ver ADR-014):

1. En Supabase, crea dos proyectos en la misma organización: `finteam-dev` y
   `finteam-prod`, en la región más cercana a los usuarios.
2. Comprueba la versión de Postgres con `show server_version;` y ajústala en
   `supabase/config.jsonc` (`db.major_version`) si no coincide con la local.
3. Guarda la contraseña de cada base en un gestor de contraseñas.
4. En GitHub → Settings → Environments crea `development` y `production`.
   - En `production`, activa **Required reviewers** (al menos una persona).
   - Añade los secretos de la tabla siguiente a cada entorno.
5. Abre un PR de la rama de trabajo a `dev`; al fusionarlo, el pipeline valida
   desde cero y aplica en DEV. Para llevar el cambio a PROD, promociona `dev`
   a `main` mediante otro PR y aprueba el despliegue en el entorno
   `production`.
6. Verifica con `pnpm supabase migration list --remote="$SUPABASE_DB_URL_DEV"` y
   con las consultas de comprobación del final.

Si un proyecto gratuito lleva más de una semana sin actividad, Supabase lo
pausa. Reactívalo desde el dashboard antes de lanzar el pipeline.

## Pipeline

Hay dos workflows implicados:

- `.github/workflows/migrations.yml` valida desde cero en PRs que tocan
  `supabase/**` y en ejecuciones manuales (`workflow_dispatch`).
- `.github/workflows/deploy.yml` se activa con push a `dev`, push a `main` o tag
  `v*`. Si cambió `supabase/**`, primero valida desde cero en un Supabase local
  y solo entonces aplica las migraciones pendientes, antes de desplegar la API,
  el Shell y los remotos.

| Evento                       | Qué ocurre                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pull request                 | `migrations.yml` levanta Supabase local, aplica todo desde cero y corre pgTAP.                                  |
| Push a `dev`                 | `deploy.yml` valida desde cero si hay cambios de esquema y luego aplica en DEV.                                 |
| Push a `main` o tag `v*`     | `deploy.yml` valida desde cero si hay cambios de esquema y aplica en PROD tras aprobar el entorno `production`. |
| Manual (`workflow_dispatch`) | `migrations.yml` solo valida desde cero; `deploy.yml` despliega el entorno de la rama.                          |

Cada etapa depende de la validación: si falla, no se aplica nada en el
entorno. `dev` es la rama de integración y despliega automáticamente a DEV;
`main` es la rama de producción y sus cambios llegan desde `dev` mediante un
PR (ver ADR-015). El grupo de concurrencia no cancela ejecuciones en curso, así
que dos merges seguidos se aplican en orden.

### Configuración de secretos

Se configuran una sola vez en GitHub → Settings → Environments:

| Entorno       | Secreto                | Protección                            |
| ------------- | ---------------------- | ------------------------------------- |
| `development` | `SUPABASE_DB_URL_DEV`  | Sin revisores (despliegue automático) |
| `production`  | `SUPABASE_DB_URL_PROD` | Required reviewers ≥ 1                |

La cadena se copia de Supabase → Connect → **Direct connection**
(`postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres`). Si la
red bloquea el puerto 5432 o la conexión falla con `ECONNREFUSED`, usa la
**Session pooler** (puerto 5432); los runners de GitHub solo tienen IPv4 y la
conexión directa suele resolver a IPv6. No uses el Transaction pooler (6543),
que no soporta migraciones. Codifica la contraseña con URL encoding (`@` → `%40`,
`#` → `%23`, etc.).

### Aplicación manual

Para aplicar o revisar migraciones sin esperar al pipeline:

```bash
# Ver qué falta por aplicar (no modifica nada)
pnpm supabase db push --remote="$SUPABASE_DB_URL_DEV" --dry-run --skip-vault

# Aplicar
pnpm supabase db push --remote="$SUPABASE_DB_URL_DEV" --yes --skip-vault

# Comparar archivos locales con el historial remoto
pnpm supabase migration list --remote="$SUPABASE_DB_URL_DEV"
```

## Reversión

### Si una migración falla en CI

1. El job falla y las etapas siguientes (PROD) no se ejecutan.
2. La migración fallida no deja cambios parciales: la CLI aplica cada archivo
   como un lote único y Postgres revierte el lote completo.
3. Se corrige **con una migración nueva** en un PR. No se edita la que falló.
4. Se valida en local (`pnpm db:reset && pnpm db:test`) y se vuelve a fusionar.

### Si hay que deshacer un cambio ya aplicado

El procedimiento normal es **corregir hacia adelante**: una migración nueva que
revierta el efecto (por ejemplo, `drop column` de una columna añadida, o
`alter column` para restaurar un tipo). Se aplica primero en DEV y luego en PROD
con la aprobación habitual.

Nunca se ejecuta `supabase db reset --remote`: borra la base remota completa.

### Cambios destructivos o con pérdida de datos

Antes de fusionar una migración que elimine columnas, tablas o datos:

```bash
pnpm supabase db dump --remote="$SUPABASE_DB_URL_PROD" --file=prod-antes.sql
```

Guarda el volcado fuera del repositorio (nunca se versiona). Si tras el
despliegue hay que volver atrás y la corrección hacia adelante no es viable:

1. Detén los despliegues de aplicación que dependan del esquema nuevo.
2. Restaura el volcado con un cliente `psql`:
   `psql "$SUPABASE_DB_URL_PROD" -f prod-antes.sql`.
3. Corrige la migración en un PR y vuelve a desplegar.

El plan gratuito de Supabase no incluye backups descargables ni Point-in-Time
Recovery (ver ADR-014), por eso el volcado previo es obligatorio en cambios
destructivos. En DEV, si el estado local queda inconsistente, basta con
`pnpm db:reset`; en DEV remoto se corrige con otra migración.

### Comprobaciones posteriores

```sql
-- Historial aplicado
select version, name, inserted_at
from supabase_migrations.schema_migrations
order by version;

-- RLS activo en las tablas de negocio
select relname, relrowsecurity
from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r';
```

## Referencias

- [Supabase — Database migrations](https://supabase.com/docs/guides/deployment/database-migrations)
- [Supabase — Managing environments](https://supabase.com/docs/guides/deployment/managing-environments)
- [ADR-013 — Nomenclatura de la base de datos](../adr/ADR-013-nomenclatura-base-de-datos.md)
- [ADR-014 — Proyectos Supabase DEV y PROD en el plan gratuito](../adr/ADR-014-proyectos-supabase-dev-y-prod.md)
