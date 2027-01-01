-- ---------------------------------------------------------------------------
-- FinTeam - Retirar a un integrante (MVP 1 / US-1.14)
--
-- Funcion RPC retirar_integrante(equipo, usuario) para que un administrador
-- activo retire a un integrante activo del equipo: la membresia pasa a
-- RETIRADO con FechaRetiro y pierde el acceso de inmediato, sin borrar filas
-- ni el historial asociado al usuario.
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * SECURITY DEFINER con search_path vacio y nombres calificados.
--   * EXECUTE revocado a PUBLIC y anon, concedido a authenticated.
--   * La identidad sale siempre de auth.uid(), nunca de un parametro.
--   * Bloquea la fila del equipo (FOR UPDATE) antes de comprobar la invariante
--     de que todo equipo ACTIVO conserva al menos un ADMIN activo, de modo que
--     dos retiros simultaneos no dejen el equipo sin administrador.
--   * Un no administrador recibe no_autorizado; un usuario que no es integrante
--     activo del equipo recibe equipo_no_encontrado (404); un objetivo que no
--     es integrante activo recibe integrante_no_encontrado (404).
--   * Si el retiro dejaria el equipo sin administradores se devuelve
--     ultimo_administrador.
-- ---------------------------------------------------------------------------

create or replace function public.retirar_integrante(
  equipo uuid,
  usuario uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_equipo public."Equipos";
  v_rol_actual text;
  v_estado_miembro text;
  v_miembro public."IntegrantesEquipo";
  v_administradores integer;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  -- Bloquea la fila del equipo para serializar todos los retiros del equipo y
  -- proteger la invariante de al menos un ADMIN activo.
  select * into v_equipo
  from public."Equipos"
  where "Id" = equipo
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'equipo_no_encontrado';
  end if;

  select i."Rol", i."Estado" into v_rol_actual, v_estado_miembro
  from public."IntegrantesEquipo" as i
  where i."EquipoId" = equipo
    and i."UsuarioId" = v_usuario_id;

  if not found or v_estado_miembro <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_no_encontrado';
  end if;

  if v_rol_actual <> 'ADMIN' then
    raise exception using errcode = 'P0001', message = 'no_autorizado';
  end if;

  if v_equipo."Estado" <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'equipo_cerrado';
  end if;

  select * into v_miembro
  from public."IntegrantesEquipo" as i
  where i."EquipoId" = equipo
    and i."UsuarioId" = usuario
  for update;

  if not found or v_miembro."Estado" <> 'ACTIVO' then
    raise exception using errcode = 'P0001', message = 'integrante_no_encontrado';
  end if;

  -- Retirar a quien es ADMIN solo es posible si queda otro ADMIN activo.
  if v_miembro."Rol" = 'ADMIN' then
    select count(*)::integer into v_administradores
    from public."IntegrantesEquipo"
    where "EquipoId" = equipo
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN';

    if v_administradores <= 1 then
      raise exception using errcode = 'P0001', message = 'ultimo_administrador';
    end if;
  end if;

  update public."IntegrantesEquipo"
  set "Estado" = 'RETIRADO',
      "FechaRetiro" = now()
  where "Id" = v_miembro."Id"
  returning * into v_miembro;

  return jsonb_build_object(
    'Id', v_miembro."UsuarioId",
    'Rol', v_miembro."Rol",
    'Estado', v_miembro."Estado",
    'FechaRetiro', v_miembro."FechaRetiro"
  );
end;
$$;

comment on function public.retirar_integrante(uuid, uuid) is
  'Retira a un integrante ACTIVO por un ADMIN activo de auth.uid(): bloquea el equipo, pasa la membresia a RETIRADO con FechaRetiro y respeta al menos un ADMIN activo sin borrar filas.';

revoke all on function public.retirar_integrante(uuid, uuid) from public, anon, authenticated;
grant execute on function public.retirar_integrante(uuid, uuid) to authenticated;
