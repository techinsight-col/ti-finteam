-- ---------------------------------------------------------------------------
-- FinTeam - Renombrar y cerrar el equipo (MVP 1 / US-1.16)
--
-- Funciones RPC renombrar_equipo(equipo, nombre) y cerrar_equipo(equipo,
-- confirmacion) para que un administrador activo cambie el nombre del equipo
-- o lo cierre de forma irreversible escribiendo su nombre como confirmacion.
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * SECURITY DEFINER con search_path vacio y nombres calificados.
--   * EXECUTE revocado a PUBLIC y anon, concedido a authenticated.
--   * La identidad sale siempre de auth.uid(), nunca de un parametro.
--   * Bloquea la fila del equipo (FOR UPDATE) para serializar cambios
--     simultaneos sobre el mismo equipo.
--   * Un usuario ajeno o ya retirado recibe equipo_no_encontrado (404); un
--     integrante no ADMIN recibe no_autorizado (403); un equipo cerrado
--     devuelve equipo_cerrado (409) y no se puede reabrir (P-1.6).
--   * Renombrar valida el nombre recortado entre 3 y 60 caracteres
--     (nombre_invalido, 400).
--   * Cerrar exige que la confirmacion coincida con el nombre actual del
--     equipo (confirmacion_invalida, 400), pasa el equipo a CERRADO y cancela
--     las invitaciones PENDIENTE sin borrar filas ni historial.
-- ---------------------------------------------------------------------------

create or replace function public.renombrar_equipo(
  equipo uuid,
  nombre text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_nombre text := btrim(coalesce(nombre, ''));
  v_equipo public."Equipos";
  v_rol text;
  v_estado_miembro text;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Bloquea la fila del equipo para serializar renombrados, cierres y el
  -- resto de operaciones que ya bloquean el equipo.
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

  if char_length(v_nombre) < 3 or char_length(v_nombre) > 60 then
    raise exception using errcode = 'P0001', message = 'nombre_invalido';
  end if;

  update public."Equipos"
  set "Nombre" = v_nombre
  where "Id" = equipo
  returning * into v_equipo;

  return jsonb_build_object(
    'Id', v_equipo."Id",
    'Nombre', v_equipo."Nombre",
    'Estado', v_equipo."Estado"
  );
end;
$$;

comment on function public.renombrar_equipo(uuid, text) is
  'Renombra un equipo ACTIVO por un ADMIN activo de auth.uid(); valida el nombre recortado (3-60) y bloquea la fila del equipo con FOR UPDATE.';

revoke all on function public.renombrar_equipo(uuid, text) from public, anon, authenticated;
grant execute on function public.renombrar_equipo(uuid, text) to authenticated;

create or replace function public.cerrar_equipo(
  equipo uuid,
  confirmacion text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_confirmacion text := btrim(coalesce(confirmacion, ''));
  v_equipo public."Equipos";
  v_rol text;
  v_estado_miembro text;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Bloquea la fila del equipo para impedir que un renombrado o cierre
  -- simultaneo invalide la confirmacion o deje el equipo en un estado mixto.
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

  if v_confirmacion = '' or v_confirmacion <> v_equipo."Nombre" then
    raise exception using errcode = 'P0001', message = 'confirmacion_invalida';
  end if;

  update public."Equipos"
  set "Estado" = 'CERRADO'
  where "Id" = equipo
  returning * into v_equipo;

  update public."Invitaciones"
  set "Estado" = 'CANCELADA'
  where "EquipoId" = equipo
    and "Estado" = 'PENDIENTE';

  return jsonb_build_object(
    'Id', v_equipo."Id",
    'Nombre', v_equipo."Nombre",
    'Estado', v_equipo."Estado"
  );
end;
$$;

comment on function public.cerrar_equipo(uuid, text) is
  'Cierra de forma irreversible un equipo ACTIVO por un ADMIN activo de auth.uid() tras confirmar su nombre; cancela las invitaciones PENDIENTE y conserva todos los datos.';

revoke all on function public.cerrar_equipo(uuid, text) from public, anon, authenticated;
grant execute on function public.cerrar_equipo(uuid, text) to authenticated;
