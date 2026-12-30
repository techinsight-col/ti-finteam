-- ---------------------------------------------------------------------------
-- FinTeam - Listar y cancelar invitaciones (MVP 1 / US-1.10)
--
-- La lectura de invitaciones por parte de un administrador ya esta cubierta
-- por la RLS de US-1.9 (Invitaciones_Select_Admin). Aqui se anade la funcion
-- RPC cancelar_invitacion(equipo, invitacion) para anular una invitacion
-- PENDIENTE y hacer que su enlace deje de funcionar de inmediato.
--
-- Reglas:
--   * SECURITY DEFINER con search_path vacio y nombres calificados; EXECUTE
--     revocado a PUBLIC/anon y concedido a authenticated.
--   * La identidad sale siempre de auth.uid().
--   * Bloquea la fila del equipo (FOR UPDATE) en el mismo orden que
--     crear_invitacion y luego la invitacion, para serializar cancelaciones
--     simultaneas y carreras con la futura aceptacion.
--   * Solo un ADMIN activo del equipo puede cancelar; marca CANCELADA una
--     invitacion PENDIENTE vigente. Cualquier otro estado (o una pendiente ya
--     vencida) devuelve invitacion_no_pendiente.
-- ---------------------------------------------------------------------------

create or replace function public.cancelar_invitacion(
  equipo uuid,
  invitacion uuid
)
returns public."Invitaciones"
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_equipo public."Equipos";
  v_rol text;
  v_estado_miembro text;
  v_invitacion public."Invitaciones";
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Mismo orden de bloqueo que crear_invitacion: primero el equipo.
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

  select * into v_invitacion
  from public."Invitaciones"
  where "Id" = invitacion
    and "EquipoId" = equipo
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  if v_invitacion."Estado" <> 'PENDIENTE'
    or v_invitacion."FechaExpiracion" <= now()
  then
    raise exception using errcode = 'P0001', message = 'invitacion_no_pendiente';
  end if;

  update public."Invitaciones"
  set "Estado" = 'CANCELADA'
  where "Id" = v_invitacion."Id"
  returning * into v_invitacion;

  return v_invitacion;
end;
$$;

comment on function public.cancelar_invitacion(uuid, uuid) is
  'Cancela una invitacion PENDIENTE vigente del equipo a peticion de auth.uid() ADMIN activo; devuelve invitacion_no_encontrada o invitacion_no_pendiente segun corresponda.';

revoke all on function public.cancelar_invitacion(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cancelar_invitacion(uuid, uuid) to authenticated;
