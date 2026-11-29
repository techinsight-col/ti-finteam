# ADR-013 — Nomenclatura de la base de datos

- **Estado:** Aceptada
- **Fecha:** 2026-11-29
- **Contexto:** US-0.2 (esquema base y migraciones), PRD v0.3 §5.

## Contexto

El PRD define las entidades y columnas en PascalCase: `Usuarios`, `Equipos`,
`Id`, `Nombre`, `FechaCreacion`, `FechaActualizacion`. PostgreSQL, en cambio,
pliega a minúsculas todo identificador que no vaya entre comillas dobles. La
convención por defecto de Supabase y de su documentación es `snake_case`.

Había que elegir una única convención para tablas, columnas, restricciones,
índices, disparadores y funciones, y aplicarla en todas las migraciones.

## Decisión

Usar **PascalCase entre comillas dobles** para los identificadores de negocio,
tal como los nombra el PRD:

```sql
create table public."Usuarios" (
  "Id" uuid primary key,
  "Nombre" text not null,
  "FechaCreacion" timestamptz not null default now()
);
```

Reglas concretas:

- Esquemas en minúsculas: `public` (expuesto por la API) y `private` (funciones
  internas, no expuesto).
- Tablas, columnas y funciones de negocio en PascalCase y siempre citadas.
- Restricciones e índices con prefijo y PascalCase: `"UQ_Usuarios_Email"`,
  `"IX_Movimientos_EquipoId"`, `"FK_Movimientos_Equipo"`.
- Disparadores con prefijo `TR_`: `"TR_Usuarios_FechaActualizacion"`.
- Las tablas gestionadas por Supabase (`auth.users`, `storage.objects`) se
  referencian tal cual, en minúsculas.
- La función que mantiene la auditoría es `private."SetFechaActualizacion"()`
  y se reutiliza en todas las tablas con `FechaActualizacion`.

## Alternativas consideradas

1. **`snake_case` en la base y mapeo a PascalCase en la API.** Es la convención
   nativa de Postgres y evita comillas, pero obliga a traducir nombres en cada
   capa (SQL, PostgREST, tipos generados, contratos Zod) y a mantener dos
   vocabularios. Se descartó por el coste de sincronización y porque el PRD ya
   fija los nombres.
2. **PascalCase sin comillas.** Postgres lo convertiría a minúsculas y las
   consultas escritas con mayúsculas fallarían. No es viable.
3. **PascalCase entre comillas (elegida).** Mantiene un solo vocabulario entre
   PRD, SQL, API y frontend.

## Consecuencias

- Todo el SQL debe citar los identificadores. Un `select Id from Usuarios` sin
  comillas falla; el error es explícito y se detecta en local con `db:reset`.
- En PostgREST las columnas en mayúsculas también se citan dentro de `select`:
  `supabase.from('Usuarios').select('"Id", "Nombre"')`. Las tablas se pueden
  pasar sin comillas al cliente (`from('Usuarios')`), pero las columnas no.
- Los tipos generados por Supabase conservan los nombres exactos, de modo que
  TypeScript y Zod detectan erratas en tiempo de compilación.
- Las funciones internas se aíslan en `private` para que no aparezcan como RPC
  en la API; solo se conceden permisos de ejecución a los roles necesarios.
- Cualquier herramienta nueva (ORM, generador de tipos, consultas ad hoc) debe
  respetar las comillas; se documenta en `docs/database/migraciones.md`.
