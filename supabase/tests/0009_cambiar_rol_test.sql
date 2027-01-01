begin;

select plan(46);

-- ---------------------------------------------------------------------------
-- US-1.13 - Cambiar el rol de un integrante
--
-- RPC cambiar_rol(equipo, usuario, rol): permisos, validacion de rol,
-- autorizacion de administrador activo, invitado activo, proteccion del
-- ultimo administrador, equipo cerrado, cambio del propio rol y concurrencia
-- de dos administradores que intentan degradarse a la vez.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'cambiar_rol',
  array['uuid', 'uuid', 'text'],
  'Existe public.cambiar_rol(uuid, uuid, text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cambiar_rol'
  ),
  'cambiar_rol es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cambiar_rol'
  ),
  'cambiar_rol fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cambiar_rol'
  ),
  'cambiar_rol usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.cambiar_rol(uuid, uuid, text)', 'EXECUTE'),
  'authenticated puede ejecutar cambiar_rol'
);

select ok(
  not has_function_privilege('anon', 'public.cambiar_rol(uuid, uuid, text)', 'EXECUTE'),
  'anon no puede ejecutar cambiar_rol'
);

select ok(
  not has_function_privilege('public', 'public.cambiar_rol(uuid, uuid, text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar cambiar_rol'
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
    'Equipo Roles',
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
    now(),
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '22222222-2222-4222-8222-222222222222',
    'ADMIN',
    'ACTIVO',
    now(),
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '33333333-3333-4333-8333-333333333333',
    'INTEGRANTE',
    'ACTIVO',
    now(),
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
    now(),
    null
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '44444444-4444-4444-8444-444444444444',
    'INTEGRANTE',
    'ACTIVO',
    now(),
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
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'ADMIN'
     ) $$,
  '42501',
  'permission denied for function cambiar_rol',
  'anon no puede ejecutar cambiar_rol'
);

reset role;

-- ---------------------------------------------------------------------------
-- Sin auth.uid() no se puede cambiar el rol
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'no_autenticado',
  'cambiar_rol sin auth.uid() devuelve no_autenticado'
);

-- ---------------------------------------------------------------------------
-- Rol invalido: 400
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'SUPERADMIN'
     ) $$,
  'P0001',
  'rol_invalido',
  'Un rol distinto de ADMIN o INTEGRANTE devuelve rol_invalido'
);

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'admin'
     ) $$,
  'P0001',
  'rol_invalido',
  'El rol se compara de forma exacta y en mayusculas'
);

-- ---------------------------------------------------------------------------
-- Usuario ajeno: 404; integrante no administrador: 403
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario que no es integrante del equipo recibe equipo_no_encontrado'
);

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '22222222-2222-4222-8222-222222222222'::uuid,
       'INTEGRANTE'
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
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '44444444-4444-4444-8444-444444444444'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Cambiar el rol de un usuario que no es integrante devuelve integrante_no_encontrado'
);

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '55555555-5555-4555-8555-555555555555'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Cambiar el rol de un integrante retirado devuelve integrante_no_encontrado'
);

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '99999999-9999-4999-8999-999999999999'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'integrante_no_encontrado',
  'Cambiar el rol de un usuario inexistente devuelve integrante_no_encontrado'
);

-- ---------------------------------------------------------------------------
-- Un administrador promueve a un integrante activo
-- ---------------------------------------------------------------------------

select is(
  public.cambiar_rol(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    'ADMIN'
  ) #>> '{Rol}',
  'ADMIN',
  'Promover a un integrante devuelve el rol ADMIN'
);

select is(
  public.cambiar_rol(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    'ADMIN'
  ) #>> '{Nombre}',
  'Carla Integrante',
  'La respuesta incluye el nombre del integrante actualizado'
);

reset role;

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'ADMIN',
  'El cambio de rol se persiste en IntegrantesEquipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  3,
  'El equipo queda con tres administradores activos'
);

-- ---------------------------------------------------------------------------
-- Un administrador degrada a otro administrador
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.cambiar_rol(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid,
    'INTEGRANTE'
  ) #>> '{Rol}',
  'INTEGRANTE',
  'Degradar a otro administrador devuelve el rol INTEGRANTE'
);

reset role;

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  'INTEGRANTE',
  'La degradacion se persiste en IntegrantesEquipo'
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
  'El equipo conserva dos administradores activos'
);

-- ---------------------------------------------------------------------------
-- El mismo rol es idempotente y el administrador puede degradarse a si mismo
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  public.cambiar_rol(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    'ADMIN'
  ) #>> '{Rol}',
  'ADMIN',
  'Asignar el mismo rol devuelve el rol actual sin error'
);

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.cambiar_rol(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '11111111-1111-4111-8111-111111111111'::uuid,
    'INTEGRANTE'
  ) #>> '{Rol}',
  'INTEGRANTE',
  'Un administrador puede degradarse a si mismo si queda otro administrador'
);

reset role;

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '11111111-1111-4111-8111-111111111111'::uuid
  ),
  'INTEGRANTE',
  'La degradacion propia se persiste en IntegrantesEquipo'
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
  'Tras la degradacion propia queda un solo administrador activo'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'INTEGRANTE'
     ) $$,
  'P0001',
  'no_autorizado',
  'Quien fue degradado ya no puede cambiar roles'
);

-- ---------------------------------------------------------------------------
-- El ultimo administrador no puede degradarse ni a si mismo ni a otro
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
       '33333333-3333-4333-8333-333333333333'::uuid,
       'INTEGRANTE'
     ) $$,
  'P0001',
  'ultimo_administrador',
  'El ultimo administrador no puede degradarse a si mismo'
);

reset role;

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'ADMIN',
  'El rechazo por ultimo_administrador no modifica el rol'
);

-- ---------------------------------------------------------------------------
-- Equipo cerrado: 409
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select throws_ok(
  $$ select public.cambiar_rol(
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
       '44444444-4444-4444-8444-444444444444'::uuid,
       'ADMIN'
     ) $$,
  'P0001',
  'equipo_cerrado',
  'Cambiar el rol en un equipo cerrado devuelve equipo_cerrado'
);

reset role;

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
      and "UsuarioId" = '44444444-4444-4444-8444-444444444444'::uuid
  ),
  'INTEGRANTE',
  'Un equipo cerrado no permite cambios de rol'
);

-- ---------------------------------------------------------------------------
-- Concurrencia: dos administradores intentan degradarse a la vez y el equipo
-- nunca queda sin administrador.
-- ---------------------------------------------------------------------------

create extension if not exists dblink;

select ok(
  dblink_connect(
    'us113_setup',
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
    'us113_setup',
    $sql$
      insert into auth.users (instance_id, id, aud, role, email, raw_user_meta_data)
      values
        (
          '00000000-0000-0000-0000-000000000000',
          '77777777-7777-4777-8777-777777777777',
          'authenticated',
          'authenticated',
          'concurrencia-admin-a@example.com',
          '{"full_name":"Admin Concurrente A"}'::jsonb
        ),
        (
          '00000000-0000-0000-0000-000000000000',
          '88888888-8888-4888-8888-888888888888',
          'authenticated',
          'authenticated',
          'concurrencia-admin-b@example.com',
          '{"full_name":"Admin Concurrente B"}'::jsonb
        );

      insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
      values (
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        'Equipo Concurrencia',
        '77777777-7777-4777-8777-777777777777'
      );

      insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
      values
        (
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          '77777777-7777-4777-8777-777777777777',
          'ADMIN',
          'ACTIVO'
        ),
        (
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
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
    'us113_a',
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
    'us113_b',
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
    'us113_a',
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
    'us113_b',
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
    'us113_a',
    $sql$
      select public.cambiar_rol(
        'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid,
        '77777777-7777-4777-8777-777777777777'::uuid,
        'INTEGRANTE'
      )
    $sql$
  ) = 1
    and dblink_send_query(
      'us113_b',
      $sql$
        select public.cambiar_rol(
          'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid,
          '88888888-8888-4888-8888-888888888888'::uuid,
          'INTEGRANTE'
        )
      $sql$
    ) = 1,
  'Lanza dos degradaciones propias simultaneas en conexiones distintas'
);

create temp table concurrent_results (conn text, rol text, error text);

select lives_ok(
  $test$
    do $do$
    declare
      v_result jsonb;
      v_error text;
    begin
      begin
        select result into v_result
        from dblink_get_result('us113_a') as t(result jsonb);
        insert into concurrent_results (conn, rol, error)
        values ('a', v_result ->> 'Rol', null);
      exception when others then
        get stacked diagnostics v_error = message_text;
        insert into concurrent_results (conn, rol, error)
        values ('a', null, v_error);
      end;

      begin
        select result into v_result
        from dblink_get_result('us113_b') as t(result jsonb);
        insert into concurrent_results (conn, rol, error)
        values ('b', v_result ->> 'Rol', null);
      exception when others then
        get stacked diagnostics v_error = message_text;
        insert into concurrent_results (conn, rol, error)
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
    where rol = 'INTEGRANTE'
  ),
  1,
  'Solo una de las dos degradaciones simultaneas se aplica'
);

select is(
  (
    select count(*)::integer
    from concurrent_results
    where error is not null
  ),
  1,
  'La otra degradacion simultanea se rechaza'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
      and "Estado" = 'ACTIVO'
      and "Rol" = 'ADMIN'
  ),
  1,
  'El equipo conserva exactamente un administrador tras las degradaciones simultaneas'
);

-- Limpieza de los datos confirmados por las conexiones dblink.
select ok(
  dblink_exec(
    'us113_setup',
    $sql$
      delete from public."Equipos"
      where "Id" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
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
  dblink_disconnect('us113_a') = 'OK'
    and dblink_disconnect('us113_b') = 'OK'
    and dblink_disconnect('us113_setup') = 'OK',
  'Cierra las conexiones dblink de la prueba de concurrencia'
);

select * from finish();

rollback;
