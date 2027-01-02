begin;

select plan(56);

-- ---------------------------------------------------------------------------
-- US-1.17 - Suite de aislamiento y seguridad
--
-- Consolida y audita de forma global:
--   * Todas las funciones SECURITY DEFINER: search_path fijo, EXECUTE
--     revocado a PUBLIC, verificación de auth.uid() cuando aplica y única
--     función ejecutable por anon (consultar_invitacion).
--   * Permisos de tablas: RLS activo, anon sin privilegios y authenticated sin
--     escritura directa.
--   * Matriz de aislamiento entre dos usuarios de equipos distintos por tabla
--     y operación (SELECT/INSERT/UPDATE/DELETE).
--   * Llamadas directas a las funciones de administración:
--       - usuario de otro equipo: no encuentra el equipo;
--       - integrante no administrador: no_autorizado;
--   * anon no lee ninguna tabla y solo puede llamar a consultar_invitacion.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Auditoría global de funciones SECURITY DEFINER
-- ---------------------------------------------------------------------------

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and not ('search_path=""' = any(coalesce(p.proconfig, array[]::text[])))
  ),
  'Toda función SECURITY DEFINER fija search_path vacío'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and has_function_privilege('public', p.oid, 'EXECUTE')
  ),
  'Ninguna función SECURITY DEFINER concede EXECUTE a PUBLIC'
);

select is(
  (
    select count(*)::integer
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  1,
  'Solo una función de public/private es ejecutable por anon'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prokind = 'f'
      and has_function_privilege('anon', p.oid, 'EXECUTE')
      and not (n.nspname = 'public' and p.proname = 'consultar_invitacion')
  ),
  'La única función ejecutable por anon es consultar_invitacion'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.prosecdef
      and not (
        (n.nspname = 'public' and p.proname = 'consultar_invitacion')
        or (n.nspname = 'private' and p.proname = 'SincronizarPerfilUsuario')
      )
      and p.prosrc not ilike '%auth.uid()%'
  ),
  'Toda función SECURITY DEFINER verifica auth.uid() salvo consultar_invitacion (pública) y el trigger de sincronización'
);

select ok(
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname = 'SincronizarPerfilUsuario'
      and p.prosecdef
      and not has_function_privilege('public', p.oid, 'EXECUTE')
      and not has_function_privilege('anon', p.oid, 'EXECUTE')
      and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  'El trigger SECURITY DEFINER privado no es ejecutable directamente por ningún rol de la API'
);

select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  'Toda función SECURITY DEFINER pública es ejecutable por authenticated'
);

select ok(
  not has_schema_privilege('anon', 'private', 'USAGE')
    and not has_schema_privilege('public', 'private', 'USAGE')
    and has_schema_privilege('authenticated', 'private', 'USAGE'),
  'El esquema private no está expuesto a anon ni PUBLIC y solo lo usa authenticated'
);

-- ---------------------------------------------------------------------------
-- Auditoría global de tablas y privilegios
-- ---------------------------------------------------------------------------

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and (
        not c.relrowsecurity
        or has_table_privilege('anon', c.oid, 'SELECT')
        or has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('anon', c.oid, 'DELETE')
      )
  ),
  'Todas las tablas públicas tienen RLS activo y ningún privilegio para anon'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and (
        has_table_privilege('authenticated', c.oid, 'INSERT')
        or has_table_privilege('authenticated', c.oid, 'UPDATE')
        or has_table_privilege('authenticated', c.oid, 'DELETE')
      )
  ),
  'authenticated no tiene INSERT, UPDATE ni DELETE directo en ninguna tabla pública'
);

select ok(
  has_column_privilege('authenticated', 'public."Usuarios"', 'Nombre', 'UPDATE')
    and has_column_privilege('authenticated', 'public."Usuarios"', 'Avatar', 'UPDATE')
    and not has_column_privilege('authenticated', 'public."Usuarios"', 'Email', 'UPDATE')
    and not has_column_privilege('authenticated', 'public."Usuarios"', 'Id', 'UPDATE'),
  'authenticated solo puede actualizar Nombre y Avatar en Usuarios'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and not has_table_privilege('authenticated', c.oid, 'SELECT')
  ),
  'authenticated puede leer todas las tablas públicas a través de RLS'
);

select is(
  (
    select count(*)::integer
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
  ),
  4,
  'La suite cubre las cuatro tablas públicas del MVP 1'
);

-- ---------------------------------------------------------------------------
-- Datos de prueba: dos usuarios en equipos distintos y un no administrador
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
    '{"full_name":"Diego Integrante B"}'::jsonb
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Equipo A',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Equipo B',
    '22222222-2222-4222-8222-222222222222'
  );

insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '33333333-3333-4333-8333-333333333333',
    'INTEGRANTE',
    'ACTIVO'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'ADMIN',
    'ACTIVO'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '44444444-4444-4444-8444-444444444444',
    'INTEGRANTE',
    'ACTIVO'
  );

insert into public."Invitaciones"
  ("Id", "EquipoId", "Email", "InvitadoPor", "TokenHash", "Estado", "FechaExpiracion")
values
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'invitado-a@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('a', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'invitado-b@example.com',
    '22222222-2222-4222-8222-222222222222',
    repeat('b', 64),
    'PENDIENTE',
    now() + interval '7 days'
  );

-- ---------------------------------------------------------------------------
-- Aislamiento de Ana (Equipo A) frente a los datos de Beto (Equipo B)
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (
    select string_agg("Id"::text, ',' order by "Id")
    from public."Usuarios"
  ),
  '11111111-1111-4111-8111-111111111111,33333333-3333-4333-8333-333333333333',
  'Ana solo lee su perfil y el de su compañera de equipo; no ve usuarios del Equipo B'
);

select is(
  (
    select string_agg("Id"::text, ',')
    from public."Equipos"
  ),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Ana solo lee su equipo; no ve el Equipo B'
);

select is(
  (
    select string_agg("UsuarioId"::text, ',' order by "UsuarioId")
    from public."IntegrantesEquipo"
  ),
  '11111111-1111-4111-8111-111111111111,33333333-3333-4333-8333-333333333333',
  'Ana solo lee las membresías de su equipo; no ve las del Equipo B'
);

select is(
  (
    select string_agg("Id"::text, ',')
    from public."Invitaciones"
  ),
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'Ana (ADMIN del Equipo A) solo lee las invitaciones de su equipo; no ve las del Equipo B'
);

-- Escrituras directas: insertar (todas revocadas a authenticated) y
-- actualizar/eliminar filas del otro equipo (revocadas o filtradas por RLS).

select throws_ok(
  $$
    insert into public."Usuarios" ("Id", "Nombre", "Email")
    values (
      '55555555-5555-4555-8555-555555555555',
      'Intrusa',
      'intrusa@example.com'
    )
  $$,
  '42501',
  'permission denied for table Usuarios',
  'Ana no puede insertar directamente en Usuarios'
);

select throws_ok(
  $$
    insert into public."Equipos" ("Nombre", "CreadoPor")
    values ('Equipo Intruso', '11111111-1111-4111-8111-111111111111')
  $$,
  '42501',
  'permission denied for table Equipos',
  'Ana no puede insertar directamente en Equipos'
);

select throws_ok(
  $$
    insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
    values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      '11111111-1111-4111-8111-111111111111',
      'ADMIN',
      'ACTIVO'
    )
  $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'Ana no puede insertar directamente en IntegrantesEquipo'
);

select throws_ok(
  $$
    insert into public."Invitaciones"
      ("EquipoId", "Email", "InvitadoPor", "TokenHash", "Estado", "FechaExpiracion")
    values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'intruso@example.com',
      '11111111-1111-4111-8111-111111111111',
      repeat('e', 64),
      'PENDIENTE',
      now() + interval '7 days'
    )
  $$,
  '42501',
  'permission denied for table Invitaciones',
  'Ana no puede insertar directamente en Invitaciones'
);

select is_empty(
  $$
    update public."Usuarios"
    set "Nombre" = 'Beto Hackeado'
    where "Id" = '22222222-2222-4222-8222-222222222222'::uuid
    returning "Id"
  $$,
  'Ana no modifica el perfil de Beto mediante UPDATE directo (RLS)'
);

select throws_ok(
  $$
    update public."Equipos"
    set "Nombre" = 'Equipo Hackeado'
    where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  $$,
  '42501',
  'permission denied for table Equipos',
  'Ana no modifica el Equipo B mediante UPDATE directo'
);

select throws_ok(
  $$
    update public."IntegrantesEquipo"
    set "Rol" = 'ADMIN'
    where "EquipoId" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
      and "UsuarioId" = '44444444-4444-4444-8444-444444444444'::uuid
  $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'Ana no modifica las membresías del Equipo B mediante UPDATE directo'
);

select throws_ok(
  $$
    update public."Invitaciones"
    set "Estado" = 'ACEPTADA'
    where "Id" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
  $$,
  '42501',
  'permission denied for table Invitaciones',
  'Ana no modifica las invitaciones del Equipo B mediante UPDATE directo'
);

select throws_ok(
  $$
    delete from public."Usuarios"
    where "Id" = '22222222-2222-4222-8222-222222222222'::uuid
  $$,
  '42501',
  'permission denied for table Usuarios',
  'Ana no elimina perfiles mediante DELETE directo'
);

select throws_ok(
  $$
    delete from public."Equipos"
    where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  $$,
  '42501',
  'permission denied for table Equipos',
  'Ana no elimina equipos mediante DELETE directo'
);

select throws_ok(
  $$
    delete from public."IntegrantesEquipo"
    where "EquipoId" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
      and "UsuarioId" = '44444444-4444-4444-8444-444444444444'::uuid
  $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'Ana no elimina membresías mediante DELETE directo'
);

select throws_ok(
  $$
    delete from public."Invitaciones"
    where "Id" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
  $$,
  '42501',
  'permission denied for table Invitaciones',
  'Ana no elimina invitaciones mediante DELETE directo'
);

-- Llamadas directas a RPC de administración con el equipo de Beto: un ajeno
-- no puede operar sobre otro equipo ni siquiera conociendo su UUID.

select throws_ok(
  $$
    select public.renombrar_equipo(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      'Equipo Secuestrado'
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede renombrar el Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.cerrar_equipo(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      'Equipo B'
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede cerrar el Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      'intruso@example.com',
      repeat('f', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede crear invitaciones en el Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede cancelar invitaciones del Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.cambiar_rol(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      '22222222-2222-4222-8222-222222222222'::uuid,
      'INTEGRANTE'
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede cambiar roles en el Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.retirar_integrante(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      '22222222-2222-4222-8222-222222222222'::uuid
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede retirar integrantes del Equipo B llamando directamente a la función'
);

select throws_ok(
  $$
    select public.abandonar_equipo('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid)
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Ana no puede abandonar un equipo del que no es integrante'
);

select throws_ok(
  $$ select public.aceptar_invitacion(repeat('b', 64)) $$,
  'P0001',
  'correo_no_coincide',
  'Ana no puede aceptar la invitación del Equipo B dirigida a otro correo'
);

select throws_ok(
  $$ select public.rechazar_invitacion(repeat('b', 64)) $$,
  'P0001',
  'correo_no_coincide',
  'Ana no puede rechazar la invitación del Equipo B dirigida a otro correo'
);

reset role;

select is(
  (
    select "Nombre" || '|' || "Estado"
    from public."Equipos"
    where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  ),
  'Equipo B|ACTIVO',
  'Los intentos de Ana dejan el Equipo B intacto'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'::uuid
  ),
  'PENDIENTE',
  'Los intentos de Ana dejan la invitación del Equipo B intacta'
);

-- ---------------------------------------------------------------------------
-- Integrante no administrador (Carla): todas las operaciones de
-- administración fallan, tanto por RLS como llamando directamente a la RPC.
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (select count(*)::integer from public."Invitaciones"),
  0,
  'Una integrante no administradora no lee invitaciones de su equipo por RLS'
);

select throws_ok(
  $$
    select public.renombrar_equipo(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'Equipo Secuestrado'
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede renombrar el equipo'
);

select throws_ok(
  $$
    select public.cerrar_equipo(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'Equipo A'
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede cerrar el equipo'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'nueva@example.com',
      repeat('c', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede crear invitaciones'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede cancelar invitaciones'
);

select throws_ok(
  $$
    select public.cambiar_rol(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      '33333333-3333-4333-8333-333333333333'::uuid,
      'ADMIN'
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede cambiar roles'
);

select throws_ok(
  $$
    select public.retirar_integrante(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      '11111111-1111-4111-8111-111111111111'::uuid
    )
  $$,
  'P0001',
  'no_autorizado',
  'Una no administradora no puede retirar integrantes'
);

reset role;

select is(
  (
    select "Nombre" || '|' || "Estado"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'Equipo A|ACTIVO',
  'Los intentos de la no administradora dejan el equipo intacto'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
  ),
  'PENDIENTE',
  'Los intentos de la no administradora dejan la invitación intacta'
);

select is(
  (
    select "Rol"
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "UsuarioId" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  'INTEGRANTE',
  'Los intentos de la no administradora no cambian su rol'
);

-- ---------------------------------------------------------------------------
-- anon sin sesión: no lee ninguna tabla y solo puede llamar a
-- consultar_invitacion.
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  $$ select count(*) from public."Usuarios" $$,
  '42501',
  'permission denied for table Usuarios',
  'anon no puede leer Usuarios'
);

select throws_ok(
  $$ select count(*) from public."Equipos" $$,
  '42501',
  'permission denied for table Equipos',
  'anon no puede leer Equipos'
);

select throws_ok(
  $$ select count(*) from public."IntegrantesEquipo" $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'anon no puede leer IntegrantesEquipo'
);

select throws_ok(
  $$ select count(*) from public."Invitaciones" $$,
  '42501',
  'permission denied for table Invitaciones',
  'anon no puede leer Invitaciones'
);

select is(
  (
    select public.consultar_invitacion(repeat('a', 64)) ->> 'Equipo'
  ),
  'Equipo A',
  'anon puede llamar a consultar_invitacion y obtiene el resumen público'
);

select throws_ok(
  $$ select public.crear_equipo('Equipo Anónimo') $$,
  '42501',
  'permission denied for function crear_equipo',
  'anon no puede llamar a crear_equipo'
);

select * from finish();

rollback;
