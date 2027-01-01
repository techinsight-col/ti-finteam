-- ---------------------------------------------------------------------------
-- FinTeam - Cambiar el rol de un integrante (MVP 1 / US-1.13)
--
-- Funcion RPC cambiar_rol(equipo, usuario, rol) para que un administrador
-- activo promueva o degrade a otro integrante activo, incluido el mismo.
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * SECURITY DEFINER con search_path vacio y nombres calificados.
--   * EXECUTE revocado a PUBLIC y anon, concedido a authenticated.
--   * La identidad sale siempre de auth.uid(), nunca de un parametro.
--   * Bloquea la fila del equipo (FOR UPDATE) antes de comprobar la invariante
--     de que todo equipo ACTIVO conserva al menos un ADMIN activo, de modo que
--     dos degradaciones simultaneas no dejen el equipo sin administrador.
--   * Un no administrador recibe no_autorizado; un usuario que no es integrante
--     activo del equipo recibe integrante_no_encontrado (404); un rol distinto
--     de ADMIN o INTEGRANTE recibe rol_invalido.
--   * Si la operacion dejaria el equipo sin administradores se devuelve
--     ultimo_administrador.
-- ---------------------------------------------------------------------------

create or replace function public.cambiar_rol(
  equipo uuid,
  usuario uuid,
  rol text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario_id uuid := auth.uid();
  v_rol text := coalesce(rol, '');
  v_equipo public."Equipos";
  v_rol_actual text;
  v_estado_miembro text;
  v_miembro public."IntegrantesEquipo";
  v_perfil public."Usuarios";
  v_administradores integer;
begin
  if v_usuario_id is null then
    raise exception using errcode = 'P0001', message = 'no_autenticado';
  end if;

  if v_rol not in ('ADMIN', 'INTEGRANTE') then
    raise exception using errcode = 'P0001', message = 'rol_invalido';
  end if;

  -- Bloquea la fila del equipo para serializar todos los cambios de rol del
  -- equipo y proteger la invariante de al menos un ADMIN activo.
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

  -- Degradar a quien es ADMIN solo es posible si queda otro ADMIN activo.
  if v_miembro."Rol" = 'ADMIN' and v_rol <> 'ADMIN' then
    select count(*)::integer into v_administradores
    from public."IntegrantesEquipo"
    where "EquipoId" = equipo
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN';

    if v_administradores <= 1 then
      raise exception using errcode = 'P0001', message = 'ultimo_administrador';
    end if;
  end if;

  if v_miembro."Rol" <> v_rol then
    update public."IntegrantesEquipo"
    set "Rol" = v_rol
    where "Id" = v_miembro."Id"
    returning * into v_miembro;
  end if;

  select * into v_perfil
  from public."Usuarios"
  where "Id" = v_miembro."UsuarioId";

  return jsonb_build_object(
    'Id', v_perfil."Id",
    'Nombre', v_perfil."Nombre",
    'Email', v_perfil."Email",
    'Avatar', v_perfil."Avatar",
    'Rol', v_miembro."Rol",
    'FechaIngreso', v_miembro."FechaIngreso"
  );
end;
$$;

comment on function public.cambiar_rol(uuid, uuid, text) is
  'Cambia el rol (ADMIN o INTEGRANTE) de un integrante ACTIVO por un ADMIN activo de auth.uid(); bloquea el equipo, respeta al menos un ADMIN activo y devuelve el integrante actualizado.';

revoke all on function public.cambiar_rol(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cambiar_rol(uuid, uuid, text) to authenticated;
