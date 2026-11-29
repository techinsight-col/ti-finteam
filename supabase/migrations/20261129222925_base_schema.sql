-- ---------------------------------------------------------------------------
-- FinTeam — Esquema base (MVP 0 / US-0.2)
--
-- Convenciones del PRD v0.3:
--   * Identificadores en PascalCase: siempre deben citarse con comillas dobles.
--   * Id UUID.
--   * FechaCreacion y FechaActualizacion TIMESTAMPTZ en todas las tablas.
--   * Importes NUMERIC(15,2) (se incorporan a partir del MVP 2).
-- ---------------------------------------------------------------------------

-- Esquema privado para funciones internas que no deben exponerse por la API.
create schema if not exists private;
revoke all on schema private from public;

-- Función genérica que mantiene FechaActualizacion al día en cada UPDATE.
-- No usa SECURITY DEFINER: no necesita privilegios elevados.
create or replace function private."SetFechaActualizacion"()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new."FechaActualizacion" = now();
  return new;
end;
$$;

comment on function private."SetFechaActualizacion"() is
  'Actualiza FechaActualizacion con now() antes de cada UPDATE.';

revoke all on function private."SetFechaActualizacion"() from public, anon, authenticated;

-- Usuarios: perfil público del usuario de Supabase Auth.
-- Id coincide con auth.users.id, de modo que el JWT identifica la fila.
create table public."Usuarios" (
  "Id" uuid primary key references auth.users (id) on delete cascade,
  "Nombre" text not null,
  "Email" text not null,
  "Avatar" text,
  "FechaCreacion" timestamptz not null default now(),
  "FechaActualizacion" timestamptz not null default now(),
  constraint "UQ_Usuarios_Email" unique ("Email")
);

comment on table public."Usuarios" is
  'Perfil del usuario; Id = auth.users.id. RLS habilitado; las políticas llegan en MVP 1.';

alter table public."Usuarios" enable row level security;

create trigger "TR_Usuarios_FechaActualizacion"
before update on public."Usuarios"
for each row
execute function private."SetFechaActualizacion"();
