begin;

select plan(48);

-- ---------------------------------------------------------------------------
-- US-1.14 - Retirar a un integrante
--
-- RPC retirar_integrante(equipo, usuario): permisos, autorizacion de
-- administrador activo, objetivo activo, proteccion del ultimo administrador,
-- equipo cerrado, conservacion de la fila y del historial, RLS tras el retiro
-- y concurrencia de dos administradores que intentan retirarse a la vez.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'retirar_integrante',
  array['uuid', 'uuid'],
  'Existe public.retirar_integrante(uuid, uuid)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'retirar_integrante'
  ),
  'retirar_integrante es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'retirar_integrante'
  ),
  'retirar_integrante fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'retirar_integrante'
  ),
  'retirar_integrante usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.retirar_integrante(uuid, uuid)', 'EXECUTE'),
  'authenticated puede ejecutar retirar_integrante'
);

select ok(
  not has_function_privilege('anon', 'public.retirar_integrante(uuid, uuid)', 'EXECUTE'),
  'anon no puede ejecutar retirar_integrante'
);

select ok(
  not has_function_privilege('public', 'public.retirar_integrante(uuid, uuid)', 'EXECUTE'),
  'PUBLIC no puede ejecutar retirar_integrante'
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
    'beto@example.com',
    '{"full_name":"Beto Admin"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '33333333-3333-4333-8333-333333333333',
    'authenticated',
    'authenticated',
    'carla@example.com',
    '{"full_name":"Carla Integrante"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '44444444-4444-4444-8444-444444444444',
    'authenticated',
    'authenticated',
    'diego@example.com',
    '{"full_name":"Diego Ajeno"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '55555555-5555-4555-8555-555555555555',
    'authenticated',
    'authenticated',
    'elena@example.com',
    '{"full_name":"Elena Retirada"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '66666666-6666-4666-8666-666666666666',
    'authenticated',
    'authenticated',
    'felix@example.com',
    '{"full_name":"Felix Cerrado"}'::jsonb
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Equipo Retiros',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Equipo Cerrado',
    '66666666-6666-4666-8666-666666666666'
  );

insert into public."IntegrantesEquipo"
  ("EquipoId", "UsuarioId", "Rol", "Estado", "FechaIngreso", "FechaRetiro")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO',
    '2026-01-01 10:00:00+00',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '22222222-2222-4222-8222-222222222222',
    'ADMIN',
    'ACTIVO',
    '2026-01-01 11:00:00+00',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '33333333-3333-4333-8333-333333333333',
    'INTEGRANTE',
    'ACTIVO',
    '2026-01-01 12:00:00+00',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '55555555-5555-4555-8555-555555555555',
    'INTEGRANTE',
    'RETIRADO',
    now() - interval '2 days',
    now() - interval '1 day'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '66666666-6666-4666-8666-666666666666',
    'ADMIN',
    'ACTIVO',
    '2026-01-01 10:00:00+00',
    null
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '44444444-4444-4444-8444-444444444444',
    'INTEGRANTE',
    'ACTIVO',
    '2026-01-01 12:00:00+00',
    null
  );

update public."Equipos"
set "Estado" = 'CERRADO'
where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid;

-- ---------------------------------------------------------------------------
-- Anon no puede ejecutar la funcion
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid
     ) $$,
  '42501',
  'permission denied for function retirar_integrante',
  'anon no puede ejecutar retirar_integrante'
);

reset role;

-- ---------------------------------------------------------------------------
-- Sin auth.uid() no se puede retirar
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid
     ) $$,
  'P0001',
  'no_autenticado',
  'retirar_integrante sin auth.uid() devuelve no_autenticado'
);

-- ---------------------------------------------------------------------------
-- Usuario ajeno: 404; integrante no administrador: 403
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid
     ) $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario que no es integrante del equipo recibe equipo_no_encontrado'
);

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '22222222-2222-4222-8222-222222222222'::uuid
     ) $$,
  'P0001',
  'no_autorizado',
  'Un integrante no administrador recibe no_autorizado'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  2,
  'Los intentos rechazados no alteran los administradores del equipo'
);

-- ---------------------------------------------------------------------------
-- Objetivo que no es integrante activo: 404
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '44444444-4444-4444-8444-444444444444'::uuid
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Retirar a un usuario que no es integrante devuelve integrante_no_encontrado'
);

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '55555555-5555-4555-8555-555555555555'::uuid
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Retirar a un integrante que ya está retirado devuelve integrante_no_encontrado'
);

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '99999999-9999-4999-8999-999999999999'::uuid
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Retirar a un usuario inexistente devuelve integrante_no_encontrado'
);

-- ---------------------------------------------------------------------------
-- Un administrador retira a un integrante activo
-- ---------------------------------------------------------------------------

select is(
  public.retirar_integrante(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid
  ) ->> 'Estado',
  'RETIRADO',
  'Retirar a un integrante devuelve el estado RETIRADO'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  1,
  'El retiro conserva la fila de la membresia (no la borra)'
);

select is(
  (
    select "Estado"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'RETIRADO',
  'El retiro persiste el estado RETIRADO en IntegrantesEquipo'
);

select ok(
  (
    select "FechaRetiro" is not null
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'El retiro asigna FechaRetiro'
);

select is(
  (
    select "FechaIngreso"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  '2026-01-01 12:00:00+00'::timestamptz,
  'El retiro conserva la fecha de ingreso del historial'
);

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'INTEGRANTE',
  'El retiro conserva el rol previo del integrante'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  2,
  'Retirar a un integrante no altera los administradores activos'
);

-- ---------------------------------------------------------------------------
-- RLS tras el retiro: el usuario retirado pierde el acceso de inmediato
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Tras el retiro el integrante ya no ve el equipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Tras el retiro el integrante ya no ve las membresias del equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  1,
  'Tras el retiro el integrante solo ve su propio perfil'
);

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '22222222-2222-4222-8222-222222222222'::uuid
     ) $$,
  'P0001',
  'equipo_no_encontrado',
  'El integrante retirado ya no puede operar sobre el equipo'
);

-- ---------------------------------------------------------------------------
-- Un administrador puede retirar a otro administrador si queda alguno activo
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.retirar_integrante(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid
  ) ->> 'Estado',
  'RETIRADO',
  'Retirar a otro administrador con un administrador restante devuelve RETIRADO'
);

reset role;

select is(
  (
    select "Estado"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  'RETIRADO',
  'El retiro de otro administrador se persiste en IntegrantesEquipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  1,
  'Tras retirar a otro administrador el equipo conserva un administrador activo'
);

-- ---------------------------------------------------------------------------
-- El ultimo administrador no puede retirarse
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.retirar_integrante(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '11111111-1111-4111-8111-111111111111'::uuid
     ) $$,
  'P0001',
  'ultimo_administrador',
  'El ultimo administrador no puede retirarse a si mismo'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '11111111-1111-4111-8111-111111111111'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  1,
  'El rechazo por ultimo_administrador no modifica la membresia'
);

-- ---------------------------------------------------------------------------
-- Equipo cerrado: 409
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select throws_ok(
  $$ select public.retirar_integrante(
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
       '44444444-4444-4444-8444-444444444444'::uuid
     ) $$,
  'P0001',
  'equipo_cerrado',
  'Retirar en un equipo cerrado devuelve equipo_cerrado'
);

reset role;

select is(
  (
    select "Estado"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
      and "UsuarioId" = '44444444-4444-4444-8444-444444444444'::uuid
  ),
  'ACTIVO',
  'Un equipo cerrado no permite retirar integrantes'
);

-- ---------------------------------------------------------------------------
-- Concurrencia: dos administradores se retiran mutuamente a la vez y el
-- equipo nunca queda sin administrador.
-- ---------------------------------------------------------------------------

create extension if not exists dblink;

select ok(
  dblink_connect(
    'us114_setup',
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
    'us114_setup',
    $sql$
      insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
      values
        (
          '00000000-0000-0000-0000-000000000000',
          '77777777-7777-4777-8777-777777777777',
          'authenticated',
          'authenticated',
          'concurrencia-retiro-a@example.com',
          '{"full_name":"Admin Retiro A"}'::jsonb
        ),
        (
          '00000000-0000-0000-0000-000000000000',
          '88888888-8888-4888-8888-888888888888',
          'authenticated',
          'authenticated',
          'concurrencia-retiro-b@example.com',
          '{"full_name":"Admin Retiro B"}'::jsonb
        );

      insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
      values (
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        'Equipo Retiro Concurrente',
        '77777777-7777-4777-8777-777777777777'
      );

      insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
      values
        (
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          '77777777-7777-4777-8777-777777777777',
          'ADMIN',
          'ACTIVO'
        ),
        (
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          '88888888-8888-4888-8888-888888888888',
          'ADMIN',
          'ACTIVO'
        );
    $sql$
  ) is not null,
  'Prepara el equipo con dos administradores activos mediante dblink'
);

select ok(
  dblink_connect(
    'us114_a',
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
    'us114_b',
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
    'us114_a',
    $sql$
      set role authenticated;
      set request.jwt.claims = '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}';
    $sql$
  ),
  'SET',
  'Configura la primera conexion como el primer administrador'
);

select is(
  dblink_exec(
    'us114_b',
    $sql$
      set role authenticated;
      set request.jwt.claims = '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}';
    $sql$
  ),
  'SET',
  'Configura la segunda conexion como el segundo administrador'
);

select ok(
  dblink_send_query(
    'us114_a',
    $sql$
      select public.retirar_integrante(
        'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid,
        '88888888-8888-4888-8888-888888888888'::uuid
      )
    $sql$
  ) = 1
    and dblink_send_query(
      'us114_b',
      $sql$
        select public.retirar_integrante(
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid,
          '77777777-7777-4777-8777-777777777777'::uuid
        )
      $sql$
    ) = 1,
  'Lanza dos retiros mutuos simultaneos en conexiones distintas'
);

create temp table concurrent_results (conn text, estado text, error text);

select lives_ok(
  $test$
    do $do$
    declare
      v_result jsonb;
      v_error text;
    begin
      begin
        select result into v_result
        from dblink_get_result('us114_a') as t(result jsonb);
        insert into concurrent_results (conn, estado, error)
        values ('a', v_result ->> 'Estado', null);
      exception when others then
        get stacked diagnostics v_error = message_text;
        insert into concurrent_results (conn, estado, error)
        values ('a', null, v_error);
      end;

      begin
        select result into v_result
        from dblink_get_result('us114_b') as t(result jsonb);
        insert into concurrent_results (conn, estado, error)
        values ('b', v_result ->> 'Estado', null);
      exception when others then
        get stacked diagnostics v_error = message_text;
        insert into concurrent_results (conn, estado, error)
        values ('b', null, v_error);
      end;
    end;
    $do$;
  $test$,
  'Recoge el resultado de las dos conexiones simultaneas'
);

select is(
  (
    select count(*)::integer
    from concurrent_results
    where estado = 'RETIRADO'
  ),
  1,
  'Solo uno de los dos retiros simultaneos se aplica'
);

select is(
  (
    select count(*)::integer
    from concurrent_results
    where error is not null
  ),
  1,
  'El otro retiro simultaneo se rechaza'
);

select is(
  (
    select error
    from concurrent_results
    where error is not null
  ),
  'equipo_no_encontrado',
  'El retiro rechazado corresponde al administrador que ya fue retirado'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  1,
  'El equipo conserva exactamente un administrador tras los retiros simultaneos'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid
  ),
  2,
  'Los retiros simultaneos conservan las dos filas de membresia'
);

-- Limpieza de los datos confirmados por las conexiones dblink.
select ok(
  dblink_exec(
    'us114_setup',
    $sql$
      delete from public."Equipos"
      where "Id" = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      delete from auth.users
      where "id" in (
        '77777777-7777-4777-8777-777777777777',
        '88888888-8888-4888-8888-888888888888'
      );
    $sql$
  ) is not null,
  'Limpia los datos confirmados de la prueba de concurrencia'
);

select ok(
  dblink_disconnect('us114_a') = 'OK'
    and dblink_disconnect('us114_b') = 'OK'
    and dblink_disconnect('us114_setup') = 'OK',
  'Cierra las conexiones dblink de la prueba de concurrencia'
);

select * from finish();

rollback;
