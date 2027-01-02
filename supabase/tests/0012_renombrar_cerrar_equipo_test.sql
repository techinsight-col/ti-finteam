begin;

select plan(50);

-- ---------------------------------------------------------------------------
-- US-1.16 - Renombrar y cerrar el equipo
--
-- RPC renombrar_equipo(equipo, nombre) y cerrar_equipo(equipo, confirmacion):
-- permisos, identidad de auth.uid(), validacion del nombre, confirmacion del
-- nombre para cerrar, cancelacion de invitaciones PENDIENTE, equipo cerrado
-- irreversible y conservacion de datos.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'renombrar_equipo',
  array['uuid', 'text'],
  'Existe public.renombrar_equipo(uuid, text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'renombrar_equipo'
  ),
  'renombrar_equipo es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'renombrar_equipo'
  ),
  'renombrar_equipo fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'renombrar_equipo'
  ),
  'renombrar_equipo usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.renombrar_equipo(uuid, text)', 'EXECUTE'),
  'authenticated puede ejecutar renombrar_equipo'
);

select ok(
  not has_function_privilege('anon', 'public.renombrar_equipo(uuid, text)', 'EXECUTE'),
  'anon no puede ejecutar renombrar_equipo'
);

select ok(
  not has_function_privilege('public', 'public.renombrar_equipo(uuid, text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar renombrar_equipo'
);

select has_function(
  'public',
  'cerrar_equipo',
  array['uuid', 'text'],
  'Existe public.cerrar_equipo(uuid, text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cerrar_equipo'
  ),
  'cerrar_equipo es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cerrar_equipo'
  ),
  'cerrar_equipo fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%' and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cerrar_equipo'
  ),
  'cerrar_equipo usa auth.uid() y bloquea filas con FOR UPDATE'
);

select ok(
  has_function_privilege('authenticated', 'public.cerrar_equipo(uuid, text)', 'EXECUTE'),
  'authenticated puede ejecutar cerrar_equipo'
);

select ok(
  not has_function_privilege('anon', 'public.cerrar_equipo(uuid, text)', 'EXECUTE'),
  'anon no puede ejecutar cerrar_equipo'
);

select ok(
  not has_function_privilege('public', 'public.cerrar_equipo(uuid, text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar cerrar_equipo'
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
    'Equipo Renombrar',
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
    '2026-01-01 13:00:00+00',
    '2026-01-02 13:00:00+00'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '66666666-6666-4666-8666-666666666666',
    'ADMIN',
    'ACTIVO',
    '2026-01-01 10:00:00+00',
    null
  );

update public."Equipos"
set "Estado" = 'CERRADO'
where "Id" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid;

insert into public."Invitaciones"
  ("EquipoId", "Email", "InvitadoPor", "TokenHash", "Estado", "FechaExpiracion", "FechaRespuesta")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'pendiente@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('a', 64),
    'PENDIENTE',
    now() + interval '7 days',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'vencida@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('b', 64),
    'PENDIENTE',
    now() - interval '1 day',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'aceptada@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('c', 64),
    'ACEPTADA',
    now() + interval '7 days',
    now() - interval '2 days'
  );

-- ---------------------------------------------------------------------------
-- anon no puede ejecutar ninguna de las dos funciones
-- ---------------------------------------------------------------------------

set local role anon;

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Nuevo') $$,
  '42501',
  'permission denied for function renombrar_equipo',
  'anon no puede ejecutar renombrar_equipo'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  '42501',
  'permission denied for function cerrar_equipo',
  'anon no puede ejecutar cerrar_equipo'
);

reset role;

-- ---------------------------------------------------------------------------
-- Sin auth.uid() no se puede renombrar ni cerrar
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{}';

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Nuevo') $$,
  'P0001',
  'no_autenticado',
  'renombrar_equipo sin auth.uid() devuelve no_autenticado'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  'P0001',
  'no_autenticado',
  'cerrar_equipo sin auth.uid() devuelve no_autenticado'
);

-- ---------------------------------------------------------------------------
-- Usuario ajeno o ya retirado: 404
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Nuevo') $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario ajeno recibe equipo_no_encontrado al renombrar'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario ajeno recibe equipo_no_encontrado al cerrar'
);

set local request.jwt.claims = '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}';

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Nuevo') $$,
  'P0001',
  'equipo_no_encontrado',
  'Un integrante retirado recibe equipo_no_encontrado al renombrar'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  'P0001',
  'equipo_no_encontrado',
  'Un integrante retirado recibe equipo_no_encontrado al cerrar'
);

-- ---------------------------------------------------------------------------
-- Integrante no administrador: 403
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Nuevo') $$,
  'P0001',
  'no_autorizado',
  'Un no administrador recibe no_autorizado al renombrar'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  'P0001',
  'no_autorizado',
  'Un no administrador recibe no_autorizado al cerrar'
);

-- ---------------------------------------------------------------------------
-- Renombrar: validacion del nombre y actualizacion para todos
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, '  ab  ') $$,
  'P0001',
  'nombre_invalido',
  'Renombrar con menos de 3 caracteres tras recortar devuelve nombre_invalido'
);

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, '') $$,
  'P0001',
  'nombre_invalido',
  'Renombrar con nombre vacio devuelve nombre_invalido'
);

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, repeat('x', 61)) $$,
  'P0001',
  'nombre_invalido',
  'Renombrar con mas de 60 caracteres devuelve nombre_invalido'
);

reset role;

select is(
  (
    select "Nombre"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'Equipo Renombrar',
  'Un nombre invalido no modifica el equipo'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.renombrar_equipo(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '  Hogar Renombrado  '
  ) ->> 'Nombre',
  'Hogar Renombrado',
  'Un administrador renombra el equipo y la funcion devuelve el nombre recortado'
);

select is(
  public.renombrar_equipo(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    'Sol'
  ) ->> 'Nombre',
  'Sol',
  'Renombrar con 3 caracteres (limite inferior) es valido'
);

select is(
  public.renombrar_equipo(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    repeat('y', 60)
  ) ->> 'Nombre',
  repeat('y', 60),
  'Renombrar con 60 caracteres (limite superior) es valido'
);

select is(
  public.renombrar_equipo(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    'Hogar Renombrado'
  ) ->> 'Estado',
  'ACTIVO',
  'Renombrar mantiene el equipo ACTIVO'
);

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (
    select "Nombre"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'Hogar Renombrado',
  'Otro integrante ve el nombre actualizado tras renombrar'
);

reset role;

-- ---------------------------------------------------------------------------
-- Cerrar: confirmacion obligatoria con el nombre actual
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Equipo Renombrar') $$,
  'P0001',
  'confirmacion_invalida',
  'Cerrar con el nombre anterior devuelve confirmacion_invalida'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, '   ') $$,
  'P0001',
  'confirmacion_invalida',
  'Cerrar con confirmacion vacia devuelve confirmacion_invalida'
);

reset role;

select is(
  (
    select "Estado"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'ACTIVO',
  'Una confirmacion invalida no cierra el equipo'
);

-- ---------------------------------------------------------------------------
-- Equipo ya cerrado: cualquier operacion devuelve equipo_cerrado
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}';

select throws_ok(
  $$ select public.renombrar_equipo('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'Nuevo Nombre') $$,
  'P0001',
  'equipo_cerrado',
  'Renombrar un equipo cerrado devuelve equipo_cerrado'
);

select throws_ok(
  $$ select public.cerrar_equipo('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid, 'Equipo Cerrado') $$,
  'P0001',
  'equipo_cerrado',
  'Cerrar un equipo ya cerrado devuelve equipo_cerrado'
);

-- ---------------------------------------------------------------------------
-- Cierre correcto: CERRADO, invitaciones PENDIENTE canceladas y datos intactos
-- ---------------------------------------------------------------------------

set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.cerrar_equipo(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
    '  Hogar Renombrado  '
  ) ->> 'Estado',
  'CERRADO',
  'Un administrador cierra el equipo confirmando su nombre y la funcion devuelve CERRADO'
);

select throws_ok(
  $$ select public.renombrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Intentar Renombrar') $$,
  'P0001',
  'equipo_cerrado',
  'Un equipo cerrado no se puede renombrar'
);

select throws_ok(
  $$ select public.cerrar_equipo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'Hogar Renombrado') $$,
  'P0001',
  'equipo_cerrado',
  'Un equipo cerrado no se puede volver a cerrar (no se reabre)'
);

set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'CERRADO'
  ),
  1,
  'Los integrantes siguen pudiendo leer los datos del equipo cerrado (se conservan)'
);

reset role;

select is(
  (
    select "Estado"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'CERRADO',
  'El cierre persiste el estado CERRADO en Equipos'
);

select is(
  (
    select "Nombre"
    from public."Equipos"
    where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  'Hogar Renombrado',
  'El cierre conserva el nombre del equipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  4,
  'El cierre conserva todas las filas de IntegrantesEquipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Estado" = 'ACTIVO'
  ),
  3,
  'El cierre no modifica las membresias activas'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  3,
  'El cierre conserva las invitaciones del equipo'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'pendiente@example.com'
  ),
  'CANCELADA',
  'El cierre pasa a CANCELADA la invitacion PENDIENTE vigente'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'vencida@example.com'
  ),
  'CANCELADA',
  'El cierre pasa a CANCELADA tambien la invitacion PENDIENTE vencida'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'aceptada@example.com'
  ),
  'ACEPTADA',
  'El cierre no altera las invitaciones que no estaban PENDIENTE'
);

select * from finish();

rollback;
