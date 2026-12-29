-- ---------------------------------------------------------------------------
-- FinTeam - Equipos e integrantes (MVP 1 / US-1.6)
--
-- Crea las tablas Equipos e IntegrantesEquipo, las funciones auxiliares que
-- usan las politicas RLS, las politicas de lectura y la funcion RPC
-- crear_equipo(nombre).
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * crear_equipo es SECURITY DEFINER con search_path vacio y nombres
--     calificados; su EXECUTE se revoca a PUBLIC y se concede a authenticated.
--   * La identidad sale siempre de auth.uid(), nunca de un parametro.
--   * El equipo y la membresia ADMIN se crean en la misma transaccion.
--   * El limite de 5 equipos activos creados por usuario se comprueba con la
--     fila de Usuarios bloqueada (FOR UPDATE) para evitar carreras.
--
-- Las escrituras directas en Equipos e IntegrantesEquipo estan revocadas: solo
-- se puede escribir a traves de funciones RPC.
-- ---------------------------------------------------------------------------

create table public."Equipos" (
  "Id" uuid primary key default gen_random_uuid(),
  "Nombre" text not null,
  "CreadoPor" uuid not null,
  "Estado" text not null default 'ACTIVO',
  "FechaCreacion" timestamptz not null default now(),
  "FechaActualizacion" timestamptz not null default now(),
  constraint "FK_Equipos_CreadoPor" foreign key ("CreadoPor") references public."Usuarios" ("Id") on delete cascade,
  constraint "CHK_Equipos_Nombre" check (char_length(btrim("Nombre")) between 3 and 60),
  constraint "CHK_Equipos_Estado" check ("Estado" in ('ACTIVO', 'CERRADO'))
);

comment on table public."Equipos" is
  'Equipos (hogares o grupos). RLS: solo los integrantes activos leen; las escrituras van por funciones RPC.';

create index "IX_Equipos_CreadoPor_Estado"
  on public."Equipos" ("CreadoPor", "Estado");

create trigger "TR_Equipos_FechaActualizacion"
before update on public."Equipos"
for each row
execute function private."SetFechaActualizacion"();

create table public."IntegrantesEquipo" (
  "Id" uuid primary key default gen_random_uuid(),
  "EquipoId" uuid not null,
  "UsuarioId" uuid not null,
  "Rol" text not null,
  "Estado" text not null default 'ACTIVO',
  "FechaIngreso" timestamptz not null default now(),
  "FechaRetiro" timestamptz,
  "FechaCreacion" timestamptz not null default now(),
  "FechaActualizacion" timestamptz not null default now(),
  constraint "FK_IntegrantesEquipo_Equipo" foreign key ("EquipoId") references public."Equipos" ("Id") on delete cascade,
  constraint "FK_IntegrantesEquipo_Usuario" foreign key ("UsuarioId") references public."Usuarios" ("Id") on delete cascade,
  constraint "UQ_IntegrantesEquipo_EquipoId_UsuarioId" unique ("EquipoId", "UsuarioId"),
  constraint "CHK_IntegrantesEquipo_Rol" check ("Rol" in ('ADMIN', 'INTEGRANTE')),
  constraint "CHK_IntegrantesEquipo_Estado" check ("Estado" in ('ACTIVO', 'RETIRADO')),
  constraint "CHK_IntegrantesEquipo_FechaRetiro" check (
    ("Estado" = 'ACTIVO' and "FechaRetiro" is null)
    or ("Estado" = 'RETIRADO' and "FechaRetiro" is not null)
  )
);

comment on table public."IntegrantesEquipo" is
  'Membresias de usuarios en equipos. UNIQUE (EquipoId, UsuarioId): al volver a entrar se reactiva la fila. RLS: lectura para integrantes activos del mismo equipo.';

create index "IX_IntegrantesEquipo_UsuarioId_Estado"
  on public."IntegrantesEquipo" ("UsuarioId", "Estado");

create index "IX_IntegrantesEquipo_EquipoId_Estado"
  on public."IntegrantesEquipo" ("EquipoId", "Estado");

create trigger "TR_IntegrantesEquipo_FechaActualizacion"
before update on public."IntegrantesEquipo"
for each row
execute function private."SetFechaActualizacion"();

-- ---------------------------------------------------------------------------
-- Funciones auxiliares para RLS. Viven en private para no exponerse como RPC,
-- son STABLE y SECURITY DEFINER para evitar recursion entre politicas.
-- ---------------------------------------------------------------------------

create or replace function private.es_integrante(equipo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public."IntegrantesEquipo" as i
    where i."EquipoId" = equipo
      and i."UsuarioId" = (select auth.uid())
      and i."Estado" = 'ACTIVO'
  );
$$;

comment on function private.es_integrante(uuid) is
  'Devuelve true si auth.uid() es integrante ACTIVO del equipo indicado.';

create or replace function private.es_admin(equipo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public."IntegrantesEquipo" as i
    where i."EquipoId" = equipo
      and i."UsuarioId" = (select auth.uid())
      and i."Estado" = 'ACTIVO'
      and i."Rol" = 'ADMIN'
  );
$$;

comment on function private.es_admin(uuid) is
  'Devuelve true si auth.uid() es integrante ACTIVO con rol ADMIN del equipo indicado.';

revoke all on function private.es_integrante(uuid) from public, anon, authenticated;
revoke all on function private.es_admin(uuid) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.es_integrante(uuid) to authenticated;
grant execute on function private.es_admin(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- RPC crear_equipo(nombre)
-- ---------------------------------------------------------------------------

create or replace function public.crear_equipo(nombre text)
returns public."Equipos"
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_nombre text := btrim(coalesce(nombre, ''));
  v_bloqueo uuid;
  v_activos integer;
  v_equipo public."Equipos";
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  if char_length(v_nombre) < 3 or char_length(v_nombre) > 60 then
    raise exception using errcode = 'P0001', message = 'nombre_invalido';
  end if;

  -- Bloquea el perfil del usuario para serializar creaciones simultaneas del
  -- mismo usuario y que el limite de 5 equipos activos no se supere.
  select "Id" into v_bloqueo
  from public."Usuarios"
  where "Id" = v_usuario_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  select count(*)::integer into v_activos
  from public."Equipos"
  where "CreadoPor" = v_usuario_id
    and "Estado" = 'ACTIVO';

  if v_activos >= 5 then
    raise exception using errcode = 'P0001', message = 'limite_equipos';
  end if;

  insert into public."Equipos" ("Nombre", "CreadoPor", "Estado")
  values (v_nombre, v_usuario_id, 'ACTIVO')
  returning * into v_equipo;

  insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
  values (v_equipo."Id", v_usuario_id, 'ADMIN', 'ACTIVO');

  return v_equipo;
end;
$$;

comment on function public.crear_equipo(text) is
  'Crea un equipo ACTIVO y la membresia ADMIN de auth.uid() en una transaccion; valida nombre (3-60) y limite de 5 equipos activos creados.';

revoke all on function public.crear_equipo(text) from public, anon, authenticated;
grant execute on function public.crear_equipo(text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS y permisos de tablas
-- ---------------------------------------------------------------------------

alter table public."Equipos" enable row level security;
alter table public."IntegrantesEquipo" enable row level security;

drop policy if exists "Equipos_Select_IntegranteActivo" on public."Equipos";

create policy "Equipos_Select_IntegranteActivo"
on public."Equipos"
for select
to authenticated
using (private.es_integrante("Id"));

drop policy if exists "IntegrantesEquipo_Select_MismoEquipo" on public."IntegrantesEquipo";

create policy "IntegrantesEquipo_Select_MismoEquipo"
on public."IntegrantesEquipo"
for select
to authenticated
using (private.es_integrante("EquipoId"));

-- Usuarios: ademas del perfil propio, se puede leer el perfil de quienes
-- comparten un equipo con el usuario autenticado (seccion 3.3 del brief).
drop policy if exists "Usuarios_Select_Propio" on public."Usuarios";

create policy "Usuarios_Select_Propio"
on public."Usuarios"
for select
to authenticated
using (
  "Id" = (select auth.uid())
  or exists (
    select 1
    from public."IntegrantesEquipo" as i
    where i."UsuarioId" = "Usuarios"."Id"
      and i."Estado" = 'ACTIVO'
      and private.es_integrante(i."EquipoId")
  )
);

revoke all on table public."Equipos" from public, anon, authenticated;
grant select on table public."Equipos" to authenticated;

revoke all on table public."IntegrantesEquipo" from public, anon, authenticated;
grant select on table public."IntegrantesEquipo" to authenticated;
