-- ---------------------------------------------------------------------------
-- FinTeam - Consultar una invitacion por enlace (MVP 1 / US-1.11)
--
-- Funcion RPC publica consultar_invitacion(token_hash) para que una persona
-- invitada vea el resumen de la invitacion antes de iniciar sesion. La API
-- envia el SHA-256 del token (nunca el token en claro) y la funcion devuelve
-- solo datos minimos: nombre del equipo, nombre de quien invita, correo
-- enmascarado y estado.
--
-- Reglas de la seccion 3.2 del brief del MVP 1:
--   * SECURITY DEFINER con search_path vacio y nombres calificados.
--   * EXECUTE revocado a PUBLIC y concedido a authenticated y anon (unica
--     funcion publica de la invitacion).
--   * No expone integrantes, datos financieros ni el correo completo.
--   * Una invitacion PENDIENTE con fecha de expiracion pasada se devuelve
--     como EXPIRADA sin modificar la fila.
-- ---------------------------------------------------------------------------

create or replace function public.consultar_invitacion(
  token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  -- SHA-256 en hexadecimal minusculo tal como lo envia la API.
  v_token_hash text := lower(btrim(coalesce(token_hash, '')));
  v_invitacion public."Invitaciones";
  v_equipo text;
  v_invitador text;
  v_estado text;
  v_email_enmascarado text;
begin
  if v_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select * into v_invitacion
  from public."Invitaciones" as i
  where i."TokenHash" = v_token_hash;

  if not found then
    raise exception using errcode = 'P0001', message = 'invitacion_no_encontrada';
  end if;

  select e."Nombre" into v_equipo
  from public."Equipos" as e
  where e."Id" = v_invitacion."EquipoId";

  select u."Nombre" into v_invitador
  from public."Usuarios" as u
  where u."Id" = v_invitacion."InvitadoPor";

  v_estado := v_invitacion."Estado";
  if v_estado = 'PENDIENTE' and v_invitacion."FechaExpiracion" <= now() then
    v_estado := 'EXPIRADA';
  end if;

  -- Ejemplo: a***@gmail.com (primera letra del local + dominio).
  v_email_enmascarado :=
    left(v_invitacion."Email", 1) || '***@' || split_part(v_invitacion."Email", '@', 2);

  return jsonb_build_object(
    'Equipo', v_equipo,
    'Invitador', v_invitador,
    'EmailEnmascarado', v_email_enmascarado,
    'Estado', v_estado
  );
end;
$$;

comment on function public.consultar_invitacion(text) is
  'Devuelve el resumen publico minimo de una invitacion por el SHA-256 de su token: equipo, invitador, correo enmascarado y estado; invitacion_no_encontrada si no existe.';

revoke all on function public.consultar_invitacion(text) from public, anon, authenticated;
grant execute on function public.consultar_invitacion(text) to anon, authenticated;
