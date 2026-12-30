-- ---------------------------------------------------------------------------
-- FinTeam - Invitaciones por enlace (MVP 1 / US-1.9)
--
-- Crea la tabla Invitaciones, su RLS de lectura para administradores y la
-- funcion RPC crear_invitacion(equipo, email, token_hash, expira).
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * crear_invitacion es SECURITY DEFINER con search_path vacio y nombres
--     calificados; su EXECUTE se revoca a PUBLIC y se concede a authenticated.
--   * La identidad sale siempre de auth.uid(), nunca de un parametro.
--   * Bloquea la fila del equipo (FOR UPDATE) para serializar invitaciones,
--     el limite de 20 integrantes activos + pendientes y la unicidad pendiente.
--   * Solo un ADMIN activo puede invitar; marca EXPIRADA una invitacion
--     pendiente vencida del mismo correo antes de insertar la nueva.
--   * En la base solo se guarda el hash SHA-256 del token (64 hex), nunca el
--     token en claro.
--
-- Las escrituras directas en Invitaciones estan revocadas: solo se puede
-- escribir a traves de funciones RPC.
-- ---------------------------------------------------------------------------

create table public."Invitaciones" (
  "Id" uuid primary key default gen_random_uuid(),
  "EquipoId" uuid not null,
  "Email" text not null,
  "InvitadoPor" uuid not null,
  "TokenHash" text not null,
  "Estado" text not null default 'PENDIENTE',
  "FechaExpiracion" timestamptz not null,
  "FechaRespuesta" timestamptz,
  "FechaCreacion" timestamptz not null default now(),
  "FechaActualizacion" timestamptz not null default now(),
  constraint "FK_Invitaciones_Equipo" foreign key ("EquipoId") references public."Equipos" ("Id") on delete cascade,
  constraint "FK_Invitaciones_InvitadoPor" foreign key ("InvitadoPor") references public."Usuarios" ("Id") on delete cascade,
  constraint "UQ_Invitaciones_TokenHash" unique ("TokenHash"),
  constraint "CHK_Invitaciones_Email" check (
    "Email" = lower(btrim("Email"))
    and char_length("Email") between 3 and 254
  ),
  constraint "CHK_Invitaciones_TokenHash" check ("TokenHash" ~ '^[0-9a-f]{64}$'),
  constraint "CHK_Invitaciones_Estado" check (
    "Estado" in ('PENDIENTE', 'ACEPTADA', 'RECHAZADA', 'EXPIRADA', 'CANCELADA')
  )
);

comment on table public."Invitaciones" is
  'Invitaciones por enlace. Solo se guarda el hash SHA-256 del token. RLS: solo administradores activos del equipo leen; las escrituras van por funciones RPC.';

create unique index "UQ_Invitaciones_EquipoId_Email_Pendiente"
  on public."Invitaciones" ("EquipoId", "Email")
  where "Estado" = 'PENDIENTE';

create index "IX_Invitaciones_EquipoId_Estado"
  on public."Invitaciones" ("EquipoId", "Estado");

create trigger "TR_Invitaciones_FechaActualizacion"
before update on public."Invitaciones"
for each row
execute function private."SetFechaActualizacion"();

-- ---------------------------------------------------------------------------
-- RPC crear_invitacion(equipo, email, token_hash, expira)
-- ---------------------------------------------------------------------------

create or replace function public.crear_invitacion(
  equipo uuid,
  email text,
  token_hash text,
  expira timestamptz
)
returns public."Invitaciones"
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_email text := lower(btrim(coalesce(email, '')));
  v_token_hash text := lower(btrim(coalesce(token_hash, '')));
  v_equipo public."Equipos";
  v_rol text;
  v_estado_miembro text;
  v_ocupados integer;
  v_invitacion public."Invitaciones";
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Bloquea la fila del equipo para serializar invitaciones simultaneas y que
  -- no se superen la unicidad pendiente ni el limite de integrantes.
  select * into v_equipo
  from public."Equipos"
  where "Id" = equipo
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'equipo_no_encontrado';
  end if;

  select i."Rol", i."Estado" into v_rol, v_estado_miembro
  from public."IntegrantesEquipo" as i
  where i."EquipoId" = equipo
    and i."UsuarioId" = v_usuario_id;

  if not found or v_estado_miembro <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_no_encontrado';
  end if;

  if v_rol <> 'ADMIN' then
    raise exception using errcode = 'P0001', message = 'no_autorizado';
  end if;

  if v_equipo."Estado" <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_cerrado';
  end if;

  if v_email = ''
    or char_length(v_email) > 254
    or v_email !~ '^[a-z0-9_.+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'
  then
    raise exception using errcode = 'P0001', message = 'email_invalido';
  end if;

  if v_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'token_invalido';
  end if;

  if expira is null or expira <= now() then
    raise exception using errcode = 'P0001', message = 'expiracion_invalida';
  end if;

  if exists (
    select 1
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = equipo
      and i."Estado" = 'ACTIVO'
      and lower(btrim(u."Email")) = v_email
  ) then
    raise exception using errcode = 'P0001', message = 'ya_es_integrante';
  end if;

  -- Las pendientes vencidas del mismo correo se marcan EXPIRADA antes de
  -- comprobar si queda una pendiente vigente.
  update public."Invitaciones"
  set "Estado" = 'EXPIRADA'
  where "EquipoId" = equipo
    and "Email" = v_email
    and "Estado" = 'PENDIENTE'
    and "FechaExpiracion" <= now();

  if exists (
    select 1
    from public."Invitaciones"
    where "EquipoId" = equipo
      and "Email" = v_email
      and "Estado" = 'PENDIENTE'
  ) then
    raise exception using errcode = 'P0001', message = 'invitacion_pendiente';
  end if;

  select (
    (
      select count(*)
      from public."IntegrantesEquipo"
      where "EquipoId" = equipo
        and "Estado" = 'ACTIVO'
    )
    + (
      select count(*)
      from public."Invitaciones"
      where "EquipoId" = equipo
        and "Estado" = 'PENDIENTE'
    )
  )::integer into v_ocupados;

  if v_ocupados >= 20 then
    raise exception using errcode = 'P0001', message = 'limite_integrantes';
  end if;

  insert into public."Invitaciones" (
    "EquipoId",
    "Email",
    "InvitadoPor",
    "TokenHash",
    "Estado",
    "FechaExpiracion"
  )
  values (
    equipo,
    v_email,
    v_usuario_id,
    v_token_hash,
    'PENDIENTE',
    expira
  )
  returning * into v_invitacion;

  return v_invitacion;
end;
$$;

comment on function public.crear_invitacion(uuid, text, text, timestamptz) is
  'Crea una invitacion PENDIENTE para auth.uid() ADMIN activo; valida correo, hash SHA-256, vencimiento, membresia activa, pendiente vigente y limite de 20 integrantes activos mas pendientes.';

revoke all on function public.crear_invitacion(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.crear_invitacion(uuid, text, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS y permisos de tablas
-- ---------------------------------------------------------------------------

alter table public."Invitaciones" enable row level security;

drop policy if exists "Invitaciones_Select_Admin" on public."Invitaciones";

create policy "Invitaciones_Select_Admin"
on public."Invitaciones"
for select
to authenticated
using (private.es_admin("EquipoId"));

revoke all on table public."Invitaciones" from public, anon, authenticated;
grant select on table public."Invitaciones" to authenticated;
