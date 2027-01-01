begin;

select plan(65);

-- ---------------------------------------------------------------------------
-- US-1.12 - Aceptar o rechazar una invitacion
--
-- RPC aceptar_invitacion(token_hash) y rechazar_invitacion(token_hash):
-- permisos, comparacion exacta de correo, membresia ACTIVA INTEGRANTE,
-- reactivacion sin duplicar filas, idempotencia, estados no disponibles,
-- equipo cerrado, limite de integrantes y concurrencia en SQL.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'aceptar_invitacion',
  array['text'],
  'Existe public.aceptar_invitacion(text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'aceptar_invitacion'
  ),
  'aceptar_invitacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'aceptar_invitacion'
  ),
  'aceptar_invitacion fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'aceptar_invitacion'
  ),
  'aceptar_invitacion usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.aceptar_invitacion(text)', 'EXECUTE'),
  'authenticated puede ejecutar aceptar_invitacion'
);

select ok(
  not has_function_privilege('anon', 'public.aceptar_invitacion(text)', 'EXECUTE'),
  'anon no puede ejecutar aceptar_invitacion'
);

select ok(
  not has_function_privilege('public', 'public.aceptar_invitacion(text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar aceptar_invitacion'
);

select has_function(
  'public',
  'rechazar_invitacion',
  array['text'],
  'Existe public.rechazar_invitacion(text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rechazar_invitacion'
  ),
  'rechazar_invitacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rechazar_invitacion'
  ),
  'rechazar_invitacion fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rechazar_invitacion'
  ),
  'rechazar_invitacion usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.rechazar_invitacion(text)', 'EXECUTE'),
  'authenticated puede ejecutar rechazar_invitacion'
);

select ok(
  not has_function_privilege('anon', 'public.rechazar_invitacion(text)', 'EXECUTE'),
  'anon no puede ejecutar rechazar_invitacion'
);

select ok(
  not has_function_privilege('public', 'public.rechazar_invitacion(text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar rechazar_invitacion'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba
-- ---------------------------------------------------------------------------

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
values
  (
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-4111-8111-111111111111',
    'authenticated',
    'authenticated',
    'ana@example.com',
    '{"full_name":"Ana Admin"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '22222222-2222-4222-8222-222222222222',
    'authenticated',
    'authenticated',
    'invitado@example.com',
    '{"full_name":"Ivan Invitado"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '33333333-3333-4333-8333-333333333333',
    'authenticated',
    'authenticated',
    'otra@example.com',
    '{"full_name":"Otra Persona"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '44444444-4444-4444-8444-444444444444',
    'authenticated',
    'authenticated',
    'rechaza@example.com',
    '{"full_name":"Rita Rechazo"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '55555555-5555-4555-8555-555555555555',
    'authenticated',
    'authenticated',
    'expirado@example.com',
    '{"full_name":"Elena Expirada"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '66666666-6666-4666-8666-666666666666',
    'authenticated',
    'authenticated',
    'cancelado@example.com',
    '{"full_name":"Camilo Cancelado"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '77777777-7777-4777-8777-777777777777',
    'authenticated',
    'authenticated',
    'retirado@example.com',
    '{"full_name":"Ramiro Retirado"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '88888888-8888-4888-8888-888888888888',
    'authenticated',
    'authenticated',
    'cerrado@example.com',
    '{"full_name":"Cesar Cerrado"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '99999999-9999-4999-8999-999999999999',
    'authenticated',
    'authenticated',
    'limitado@example.com',
    '{"full_name":"Lola Limitada"}'::jsonb
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Equipo Invitacion',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Equipo Cerrado',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'Equipo Limite',
    '11111111-1111-4111-8111-111111111111'
  );

insert into public."IntegrantesEquipo"
  ("EquipoId", "UsuarioId", "Rol", "Estado", "FechaIngreso", "FechaRetiro")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO',
    now(),
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '77777777-7777-4777-8777-777777777777',
    'INTEGRANTE',
    'RETIRADO',
    '2000-01-01T00:00:00Z',
    '2020-01-01T00:00:00Z'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO',
    now(),
    null
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO',
    now(),
    null
  );

insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
select
  '00000000-0000-0000-0000-000000000000',
  gen_random_uuid(),
  'authenticated',
  'authenticated',
  'limite-integrantes-' || g::text || '@example.com',
  jsonb_build_object('full_name', 'Integrante Limite ' || g::text)
from generate_series(1, 19) as g;

insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
select
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid,
  u."Id",
  'INTEGRANTE',
  'ACTIVO'
from public."Usuarios" as u
where u."Email" like 'limite-integrantes-%@example.com';

insert into public."Invitaciones" (
  "Id",
  "EquipoId",
  "Email",
  "InvitadoPor",
  "TokenHash",
  "Estado",
  "FechaExpiracion"
)
values
  (
    'aaaaaaaa-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'invitado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('a', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'rechaza@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('b', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'expirado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('c', 64),
    'PENDIENTE',
    now() - interval '1 day'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000004',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'cancelado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('d', 64),
    'CANCELADA',
    now() + interval '7 days'
  ),
  (
    'bbbbbbbb-0000-4000-8000-000000000005',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'cerrado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('e', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000006',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'retirado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('f', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'cccccccc-0000-4000-8000-000000000007',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'limitado@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('9', 64),
    'PENDIENTE',
    now() + interval '7 days'
  );

update public."Equipos"
set "Estado" = 'CERRADO'
where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid;

-- ---------------------------------------------------------------------------
-- Anon no puede ejecutar las funciones
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('a', 64)) $$,
  '42501',
  'permission denied for function aceptar_invitacion',
  'anon no puede ejecutar aceptar_invitacion'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('b', 64)) $$,
  '42501',
  'permission denied for function rechazar_invitacion',
  'anon no puede ejecutar rechazar_invitacion'
);

-- ---------------------------------------------------------------------------
-- Correo autenticado distinto: correo_no_coincide con enmascarado en DETAIL
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('a', 64)) $$,
  'P0001',
  'correo_no_coincide',
  'Un correo distinto no puede aceptar y recibe correo_no_coincide'
);

select lives_ok(
  $test$
    do $do$
    declare
      v_message text;
      v_detail text;
      v_found boolean := false;
    begin
      begin
        perform public.aceptar_invitacion(repeat('a', 64));
      exception when others then
        get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
        v_found := true;
      end;
      if not v_found
        or v_message <> 'correo_no_coincide'
        or v_detail <> 'i***@example.com'
      then
        raise exception 'detalle inesperado: % / %', v_message, v_detail;
      end if;
    end;
    $do$;
  $test$,
  'correo_no_coincide devuelve el correo esperado enmascarado en DETAIL'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('b', 64)) $$,
  'P0001',
  'correo_no_coincide',
  'Un correo distinto no puede rechazar y recibe correo_no_coincide'
);

-- La invitacion sigue pendiente y sin membresia para el usuario equivocado.
reset role;

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000001'::uuid
  ),
  'PENDIENTE',
  'Un intento con correo distinto no modifica la invitacion'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  0,
  'Un intento con correo distinto no crea membresia'
);

-- ---------------------------------------------------------------------------
-- Aceptar con el correo invitado: ACEPTADA, membresia ACTIVA INTEGRANTE
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  public.aceptar_invitacion(repeat('a', 64)) ->> 'Estado',
  'ACEPTADA',
  'aceptar_invitacion devuelve el estado ACEPTADA'
);

select is(
  public.aceptar_invitacion(repeat('a', 64)) #>> '{Equipo,Rol}',
  'INTEGRANTE',
  'aceptar_invitacion devuelve el equipo con rol INTEGRANTE'
);

select is(
  public.aceptar_invitacion(repeat('a', 64)) #>> '{Equipo,Nombre}',
  'Equipo Invitacion',
  'aceptar_invitacion devuelve el nombre del equipo'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('a', 64)) $$,
  'P0001',
  'invitacion_aceptada',
  'Rechazar una invitacion ya aceptada devuelve invitacion_aceptada'
);

reset role;

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000001'::uuid
  ),
  'ACEPTADA',
  'La invitacion queda ACEPTADA'
);

select ok(
  (
    select "FechaRespuesta" is not null
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000001'::uuid
  ),
  'La invitacion aceptada guarda FechaRespuesta'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  1,
  'Aceptar crea exactamente una membresia'
);

select is(
  (
    select "Rol" || ':' || "Estado" || ':' || coalesce("FechaRetiro"::text, 'null')
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  'INTEGRANTE:ACTIVO:null',
  'La nueva membresia es ACTIVA con rol INTEGRANTE y sin fecha de retiro'
);

select ok(
  (
    select "FechaIngreso" is not null
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  'La nueva membresia guarda FechaIngreso'
);

-- Doble clic / reintento idempotente de aceptar.
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  public.aceptar_invitacion(repeat('a', 64)) ->> 'Estado',
  'ACEPTADA',
  'Repetir aceptar la misma invitacion es idempotente'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  1,
  'El reintento de aceptar no duplica la membresia'
);

-- ---------------------------------------------------------------------------
-- Rechazar: RECHAZADA sin membresia e idempotente
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select is(
  public.rechazar_invitacion(repeat('b', 64)) ->> 'Estado',
  'RECHAZADA',
  'rechazar_invitacion devuelve el estado RECHAZADA'
);

select is(
  public.rechazar_invitacion(repeat('b', 64)) ->> 'Estado',
  'RECHAZADA',
  'Repetir rechazar la misma invitacion es idempotente'
);

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('b', 64)) $$,
  'P0001',
  'invitacion_rechazada',
  'Aceptar una invitacion rechazada devuelve invitacion_rechazada'
);

reset role;

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid
  ),
  'RECHAZADA',
  'La invitacion rechazada queda RECHAZADA'
);

select ok(
  (
    select "FechaRespuesta" is not null
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid
  ),
  'La invitacion rechazada guarda FechaRespuesta'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '44444444-4444-4444-8444-444444444444'::uuid
  ),
  0,
  'Rechazar no crea membresia'
);

-- ---------------------------------------------------------------------------
-- Invitacion vencida o cancelada: 410 / invitacion_expirada o cancelada
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('c', 64)) $$,
  'P0001',
  'invitacion_expirada',
  'Aceptar una invitacion vencida devuelve invitacion_expirada'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('c', 64)) $$,
  'P0001',
  'invitacion_expirada',
  'Rechazar una invitacion vencida devuelve invitacion_expirada'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('d', 64)) $$,
  'P0001',
  'invitacion_cancelada',
  'Aceptar una invitacion cancelada devuelve invitacion_cancelada'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('d', 64)) $$,
  'P0001',
  'invitacion_cancelada',
  'Rechazar una invitacion cancelada devuelve invitacion_cancelada'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "UsuarioId" in (
      '55555555-5555-4555-8555-555555555555'::uuid,
      '66666666-6666-4666-8666-666666666666'::uuid
    )
  ),
  0,
  'Las invitaciones vencidas o canceladas no crean membresia'
);

-- ---------------------------------------------------------------------------
-- Token inexistente o con formato invalido
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('0', 64)) $$,
  'P0001',
  'invitacion_no_encontrada',
  'Un token inexistente devuelve invitacion_no_encontrada al aceptar'
);

select throws_ok(
  $$ select public.rechazar_invitacion('no-es-un-hash') $$,
  'P0001',
  'invitacion_no_encontrada',
  'Un hash invalido devuelve invitacion_no_encontrada al rechazar'
);

-- ---------------------------------------------------------------------------
-- Usuario retirado: se reactiva sin duplicar filas y con nueva FechaIngreso
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}';

select is(
  public.aceptar_invitacion(repeat('f', 64)) #>> '{Equipo,Rol}',
  'INTEGRANTE',
  'Un usuario retirado que acepta vuelve con rol INTEGRANTE'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '77777777-7777-4777-8777-777777777777'::uuid
  ),
  1,
  'La reactivacion del usuario retirado no duplica la fila de membresia'
);

select is(
  (
    select "Rol" || ':' || "Estado" || ':' || coalesce("FechaRetiro"::text, 'null')
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '77777777-7777-4777-8777-777777777777'::uuid
  ),
  'INTEGRANTE:ACTIVO:null',
  'La membresia reactivada queda ACTIVA, INTEGRANTE y sin fecha de retiro'
);

select ok(
  (
    select "FechaIngreso" > '2020-01-01T00:00:00Z'::timestamptz
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '77777777-7777-4777-8777-777777777777'::uuid
  ),
  'La membresia reactivada asigna una nueva FechaIngreso'
);

-- ---------------------------------------------------------------------------
-- Equipo cerrado y limite de integrantes
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('e', 64)) $$,
  'P0001',
  'equipo_cerrado',
  'Aceptar una invitacion de un equipo cerrado devuelve equipo_cerrado'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('9', 64)) $$,
  'P0001',
  'limite_integrantes',
  'Aceptar cuando el equipo ya tiene el maximo de integrantes devuelve limite_integrantes'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "UsuarioId" in (
      '88888888-8888-4888-8888-888888888888'::uuid,
      '99999999-9999-4999-8999-999999999999'::uuid
    )
  ),
  0,
  'Un equipo cerrado o lleno no crea membresia al aceptar'
);

-- ---------------------------------------------------------------------------
-- Sin auth.uid() no se puede aceptar ni rechazar
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('f', 64)) $$,
  'P0001',
  'no_autenticado',
  'aceptar_invitacion sin auth.uid() devuelve no_autenticado'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('b', 64)) $$,
  'P0001',
  'no_autenticado',
  'rechazar_invitacion sin auth.uid() devuelve no_autenticado'
);

reset role;

-- ---------------------------------------------------------------------------
-- Concurrencia: dos aceptaciones simultaneas crean una sola membresia
-- ---------------------------------------------------------------------------

create extension if not exists dblink;

select ok(
  dblink_connect(
    'us112_setup',
    format(
      'host=%s port=%s dbname=%s user=postgres password=postgres',
      coalesce(host(inet_server_addr()), '127.0.0.1'),
      current_setting('port'),
      current_database()
    )
  ) = 'OK',
  'Conexion dblink de configuracion para la prueba de concurrencia'
);

select ok(
  dblink_exec(
    'us112_setup',
    $sql$
      insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
      values
        (
          '00000000-0000-0000-0000-000000000000',
          '12121212-1212-4121-8121-121212121212',
          'authenticated',
          'authenticated',
          'concurrencia-admin@example.com',
          '{"full_name":"Admin Concurrencia"}'::jsonb
        ),
        (
          '00000000-0000-0000-0000-000000000000',
          '13131313-1313-4131-8131-131313131313',
          'authenticated',
          'authenticated',
          'concurrencia-invitado@example.com',
          '{"full_name":"Invitado Concurrencia"}'::jsonb
        );

      insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
      values (
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'Equipo Concurrencia',
        '12121212-1212-4121-8121-121212121212'
      );

      insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
      values (
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        '12121212-1212-4121-8121-121212121212',
        'ADMIN',
        'ACTIVO'
      );

      insert into public."Invitaciones" (
        "Id",
        "EquipoId",
        "Email",
        "InvitadoPor",
        "TokenHash",
        "Estado",
        "FechaExpiracion"
      )
      values (
        'dddddddd-0000-4000-8000-000000000001',
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'concurrencia-invitado@example.com',
        '12121212-1212-4121-8121-121212121212',
        repeat('7', 64),
        'PENDIENTE',
        now() + interval '7 days'
      );
    $sql$
  ) is not null,
  'Prepara el equipo y la invitacion de concurrencia con dblink'
);

select ok(
  dblink_connect(
    'us112_a',
    format(
      'host=%s port=%s dbname=%s user=postgres password=postgres',
      coalesce(host(inet_server_addr()), '127.0.0.1'),
      current_setting('port'),
      current_database()
    )
  ) = 'OK',
  'Abre la primera conexion simultanea'
);

select ok(
  dblink_connect(
    'us112_b',
    format(
      'host=%s port=%s dbname=%s user=postgres password=postgres',
      coalesce(host(inet_server_addr()), '127.0.0.1'),
      current_setting('port'),
      current_database()
    )
  ) = 'OK',
  'Abre la segunda conexion simultanea'
);

select is(
  dblink_exec(
    'us112_a',
    $sql$
      set role authenticated;
      set request.jwt.claims = '{"sub":"13131313-1313-4131-8131-131313131313","role":"authenticated"}';
    $sql$
  ),
  'SET',
  'Configura la primera conexion como el usuario invitado'
);

select is(
  dblink_exec(
    'us112_b',
    $sql$
      set role authenticated;
      set request.jwt.claims = '{"sub":"13131313-1313-4131-8131-131313131313","role":"authenticated"}';
    $sql$
  ),
  'SET',
  'Configura la segunda conexion como el usuario invitado'
);

create temp table concurrent_results (conn text, estado text);

select ok(
  dblink_send_query('us112_a', $sql$ select public.aceptar_invitacion(repeat('7', 64)) $sql$) = 1
    and dblink_send_query('us112_b', $sql$ select public.aceptar_invitacion(repeat('7', 64)) $sql$) = 1,
  'Lanza dos aceptaciones simultaneas en conexiones distintas'
);

insert into concurrent_results (conn, estado)
select 'a', result ->> 'Estado'
from dblink_get_result('us112_a') as t(result jsonb);

insert into concurrent_results (conn, estado)
select 'b', result ->> 'Estado'
from dblink_get_result('us112_b') as t(result jsonb);

select is(
  (
    select count(*)::integer
    from concurrent_results
    where estado = 'ACEPTADA'
  ),
  2,
  'Las dos aceptaciones simultaneas responden ACEPTADA de forma idempotente'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
      and "UsuarioId" = '13131313-1313-4131-8131-131313131313'::uuid
  ),
  1,
  'Las dos aceptaciones simultaneas crean una sola membresia'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'dddddddd-0000-4000-8000-000000000001'::uuid
  ),
  'ACEPTADA',
  'La invitacion concurrente queda ACEPTADA una sola vez'
);

-- Limpieza de los datos confirmados por las conexiones dblink.
select dblink_exec(
  'us112_setup',
  $sql$
    delete from public."Equipos" where "Id" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    delete from auth.users
    where "id" in (
      '12121212-1212-4121-8121-121212121212',
      '13131313-1313-4131-8131-131313131313'
    );
  $sql$
);

select ok(
  dblink_disconnect('us112_a') = 'OK'
    and dblink_disconnect('us112_b') = 'OK'
    and dblink_disconnect('us112_setup') = 'OK',
  'Cierra las conexiones dblink de la prueba de concurrencia'
);

select * from finish();

rollback;
