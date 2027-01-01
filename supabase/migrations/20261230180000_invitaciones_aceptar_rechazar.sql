-- ---------------------------------------------------------------------------
-- FinTeam - Aceptar o rechazar una invitacion (MVP 1 / US-1.12)
--
-- Funciones RPC aceptar_invitacion(token_hash) y rechazar_invitacion(token_hash)
-- para que una persona autenticada acepte o rechace la invitacion de su correo.
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * SECURITY DEFINER con search_path vacio y nombres calificados.
--   * EXECUTE revocado a PUBLIC y anon, concedido a authenticated.
--   * La identidad sale siempre de auth.uid(); el correo se compara de forma
--     exacta (en minusculas, sin normalizar puntos ni alias con +) contra
--     public."Usuarios"."Email".
--   * Mismo orden de bloqueo que crear_invitacion y cancelar_invitacion:
--     primero la fila del equipo (FOR UPDATE) y despues la invitacion, para
--     serializar aceptaciones, rechazos y cancelaciones simultaneas.
--   * Aceptar marca la invitacion ACEPTADA y crea o reactiva la membresia
--     ACTIVA con rol INTEGRANTE; si ya estaba RETIRADO no duplica la fila y
--     asigna una nueva FechaIngreso. Rechazar solo marca RECHAZADA.
--   * Un reintento de la misma operacion es idempotente.
--   * Si el correo no coincide se devuelve correo_no_coincide con el correo
--     esperado enmascarado en DETAIL (nunca el correo completo).
-- ---------------------------------------------------------------------------

create or replace function public.aceptar_invitacion(
  token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_token_hash text := lower(btrim(coalesce(token_hash, '')));
  v_equipo_id uuid;
  v_equipo public."Equipos";
  v_invitacion public."Invitaciones";
  v_email text;
  v_rol text;
  v_estado_miembro text;
  v_miembro_existe boolean := false;
  v_ocupados integer;
  v_email_enmascarado text;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  if v_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  -- Se lee el equipo de la invitacion sin bloquear para respetar el orden de
  -- bloqueo: primero Equipos y luego Invitaciones.
  select i."EquipoId" into v_equipo_id
  from public."Invitaciones" as i
  where i."TokenHash" = v_token_hash;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select * into v_equipo
  from public."Equipos"
  where "Id" = v_equipo_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select * into v_invitacion
  from public."Invitaciones"
  where "TokenHash" = v_token_hash
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select lower(btrim(u."Email")) into v_email
  from public."Usuarios" as u
  where u."Id" = v_usuario_id;

  if not found or v_email is null or v_email = '' then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Comparacion exacta: sin quitar puntos ni sufijos +alias.
  if v_email <> v_invitacion."Email" then
    v_email_enmascarado :=
      left(v_invitacion."Email", 1) || '***@' || split_part(v_invitacion."Email", '@', 2);
    raise exception using errcode = 'P0001',
      message = 'correo_no_coincide',
      detail = v_email_enmascarado;
  end if;

  select i."Rol", i."Estado" into v_rol, v_estado_miembro
  from public."IntegrantesEquipo" as i
  where i."EquipoId" = v_invitacion."EquipoId"
    and i."UsuarioId" = v_usuario_id
  for update;

  if found then
    v_miembro_existe := true;
  end if;

  -- Reintento idempotente: la misma persona ya acepto y sigue activa.
  if v_invitacion."Estado" = 'ACEPTADA' then
    if v_miembro_existe and v_estado_miembro = 'ACTIVO' then
      return jsonb_build_object(
        'Estado', 'ACEPTADA',
        'Equipo', jsonb_build_object(
          'Id', v_equipo."Id",
          'Nombre', v_equipo."Nombre",
          'Estado', v_equipo."Estado",
          'Rol', v_rol
        )
      );
    end if;

    raise exception using errcode = 'P0001', message = 'invitacion_aceptada';
  end if;

  if v_invitacion."Estado" = 'RECHAZADA' then
    raise exception using errcode = 'P0001', message = 'invitacion_rechazada';
  end if;

  if v_invitacion."Estado" = 'CANCELADA' then
    raise exception using errcode = 'P0001', message = 'invitacion_cancelada';
  end if;

  if v_invitacion."Estado" = 'EXPIRADA'
    or (v_invitacion."Estado" = 'PENDIENTE' and v_invitacion."FechaExpiracion" <= now())
  then
    raise exception using errcode = 'P0001', message = 'invitacion_expirada';
  end if;

  if v_equipo."Estado" <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_cerrado';
  end if;

  -- Ya era integrante activo: no se duplica ni se cambia su rol; solo se
  -- cierra la invitacion pendiente.
  if v_miembro_existe and v_estado_miembro = 'ACTIVO' then
    update public."Invitaciones"
    set "Estado" = 'ACEPTADA',
        "FechaRespuesta" = now()
    where "Id" = v_invitacion."Id"
    returning * into v_invitacion;

    return jsonb_build_object(
      'Estado', v_invitacion."Estado",
      'Equipo', jsonb_build_object(
        'Id', v_equipo."Id",
        'Nombre', v_equipo."Nombre",
        'Estado', v_equipo."Estado",
        'Rol', v_rol
      )
    );
  end if;

  -- Limite de 20 integrantes activos mas invitaciones pendientes: la propia
  -- invitacion pendiente se convierte en membresia, asi que no se cuenta dos
  -- veces; se cuentan los activos y las demas pendientes.
  select (
    (
      select count(*)
      from public."IntegrantesEquipo"
      where "EquipoId" = v_invitacion."EquipoId"
        and "Estado" = 'ACTIVO'
    )
    + (
      select count(*)
      from public."Invitaciones"
      where "EquipoId" = v_invitacion."EquipoId"
        and "Estado" = 'PENDIENTE'
        and "Id" <> v_invitacion."Id"
    )
  )::integer into v_ocupados;

  if v_ocupados >= 20 then
    raise exception using errcode = 'P0001', message = 'limite_integrantes';
  end if;

  if v_miembro_existe then
    -- Reactivacion de un integrante retirado: nueva fecha de ingreso y rol
    -- INTEGRANTE, conservando la misma fila (UNIQUE EquipoId, UsuarioId).
    update public."IntegrantesEquipo"
    set "Rol" = 'INTEGRANTE',
        "Estado" = 'ACTIVO',
        "FechaIngreso" = now(),
        "FechaRetiro" = null
    where "EquipoId" = v_invitacion."EquipoId"
      and "UsuarioId" = v_usuario_id;
  else
    insert into public."IntegrantesEquipo" (
      "EquipoId",
      "UsuarioId",
      "Rol",
      "Estado",
      "FechaIngreso"
    )
    values (
      v_invitacion."EquipoId",
      v_usuario_id,
      'INTEGRANTE',
      'ACTIVO',
      now()
    );
  end if;

  v_rol := 'INTEGRANTE';

  update public."Invitaciones"
  set "Estado" = 'ACEPTADA',
      "FechaRespuesta" = now()
  where "Id" = v_invitacion."Id"
  returning * into v_invitacion;

  return jsonb_build_object(
    'Estado', v_invitacion."Estado",
    'Equipo', jsonb_build_object(
      'Id', v_equipo."Id",
      'Nombre', v_equipo."Nombre",
      'Estado', v_equipo."Estado",
      'Rol', v_rol
    )
  );
end;
$$;

comment on function public.aceptar_invitacion(text) is
  'Acepta una invitacion PENDIENTE vigente del correo de auth.uid(): la marca ACEPTADA y crea o reactiva su membresia ACTIVA INTEGRANTE; valida equipo activo, limite de 20 e idempotencia; correo_no_coincide si el correo no coincide.';

revoke all on function public.aceptar_invitacion(text) from public, anon, authenticated;
grant execute on function public.aceptar_invitacion(text) to authenticated;

create or replace function public.rechazar_invitacion(
  token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_token_hash text := lower(btrim(coalesce(token_hash, '')));
  v_equipo_id uuid;
  v_equipo public."Equipos";
  v_invitacion public."Invitaciones";
  v_email text;
  v_email_enmascarado text;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  if v_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select i."EquipoId" into v_equipo_id
  from public."Invitaciones" as i
  where i."TokenHash" = v_token_hash;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  -- Mismo orden de bloqueo que crear_invitacion y cancelar_invitacion.
  select * into v_equipo
  from public."Equipos"
  where "Id" = v_equipo_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select * into v_invitacion
  from public."Invitaciones"
  where "TokenHash" = v_token_hash
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select lower(btrim(u."Email")) into v_email
  from public."Usuarios" as u
  where u."Id" = v_usuario_id;

  if not found or v_email is null or v_email = '' then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  if v_email <> v_invitacion."Email" then
    v_email_enmascarado :=
      left(v_invitacion."Email", 1) || '***@' || split_part(v_invitacion."Email", '@', 2);
    raise exception using errcode = 'P0001',
      message = 'correo_no_coincide',
      detail = v_email_enmascarado;
  end if;

  -- Reintento idempotente de un rechazo ya registrado.
  if v_invitacion."Estado" = 'RECHAZADA' then
    return jsonb_build_object('Estado', 'RECHAZADA');
  end if;

  if v_invitacion."Estado" = 'ACEPTADA' then
    raise exception using errcode = 'P0001', message = 'invitacion_aceptada';
  end if;

  if v_invitacion."Estado" = 'CANCELADA' then
    raise exception using errcode = 'P0001', message = 'invitacion_cancelada';
  end if;

  if v_invitacion."Estado" = 'EXPIRADA'
    or (v_invitacion."Estado" = 'PENDIENTE' and v_invitacion."FechaExpiracion" <= now())
  then
    raise exception using errcode = 'P0001', message = 'invitacion_expirada';
  end if;

  if v_equipo."Estado" <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_cerrado';
  end if;

  update public."Invitaciones"
  set "Estado" = 'RECHAZADA',
      "FechaRespuesta" = now()
  where "Id" = v_invitacion."Id"
  returning * into v_invitacion;

  return jsonb_build_object('Estado', v_invitacion."Estado");
end;
$$;

comment on function public.rechazar_invitacion(text) is
  'Rechaza una invitacion PENDIENTE vigente del correo de auth.uid(): la marca RECHAZADA sin crear membresia; valida equipo activo e idempotencia; correo_no_coincide si el correo no coincide.';

revoke all on function public.rechazar_invitacion(text) from public, anon, authenticated;
grant execute on function public.rechazar_invitacion(text) to authenticated;
