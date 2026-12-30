begin;

select plan(23);

-- ---------------------------------------------------------------------------
-- US-1.10 - Listar y cancelar invitaciones
--
-- RPC cancelar_invitacion(equipo, invitacion), permisos de ejecucion, estados
-- cancelables, RLS de lectura para administradores y rechazo para no
-- administradores o usuarios ajenos.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'cancelar_invitacion',
  array['uuid', 'uuid'],
  'Existe public.cancelar_invitacion(uuid, uuid)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cancelar_invitacion'
  ),
  'cancelar_invitacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cancelar_invitacion'
  ),
  'cancelar_invitacion fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%'
      and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'cancelar_invitacion'
  ),
  'cancelar_invitacion usa auth.uid() y bloquea las filas con FOR UPDATE'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.cancelar_invitacion(uuid, uuid)',
    'EXECUTE'
  ),
  'authenticated puede ejecutar cancelar_invitacion'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.cancelar_invitacion(uuid, uuid)',
    'EXECUTE'
  ),
  'anon no puede ejecutar cancelar_invitacion'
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
    '{"full_name":"Beto Integrante"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '33333333-3333-4333-8333-333333333333',
    'authenticated',
    'authenticated',
    'carla@example.com',
    '{"full_name":"Carla Ajena"}'::jsonb
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Equipo Invitaciones',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Equipo Otro',
    '11111111-1111-4111-8111-111111111111'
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
    '22222222-2222-4222-8222-222222222222',
    'INTEGRANTE',
    'ACTIVO'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '11111111-1111-4111-8111-111111111111',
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
values
  (
    'aaaaaaaa-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'pendiente@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('a', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'vencida@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('b', 64),
    'PENDIENTE',
    now() - interval '1 day'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'aceptada@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('c', 64),
    'ACEPTADA',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000004',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'rechazada@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('d', 64),
    'RECHAZADA',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000005',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'cancelada@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('e', 64),
    'CANCELADA',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000006',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'otro@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('f', 64),
    'PENDIENTE',
    now() + interval '7 days'
  ),
  (
    'aaaaaaaa-0000-4000-8000-000000000007',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'protegida@example.com',
    '11111111-1111-4111-8111-111111111111',
    repeat('1', 64),
    'PENDIENTE',
    now() + interval '7 days'
  );

-- ---------------------------------------------------------------------------
-- Administrador: cancelar pendiente y rechazar estados no cancelables
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (
    select "Estado"
    from public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000001'::uuid
    )
  ),
  'CANCELADA',
  'cancelar_invitacion devuelve la invitacion en estado CANCELADA'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000001'::uuid
  ),
  'CANCELADA',
  'La invitacion pendiente queda persistida como CANCELADA'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000001'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_pendiente',
  'Cancelar una invitacion ya cancelada se rechaza con invitacion_no_pendiente'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000003'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_pendiente',
  'Cancelar una invitacion aceptada se rechaza con invitacion_no_pendiente'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000004'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_pendiente',
  'Cancelar una invitacion rechazada se rechaza con invitacion_no_pendiente'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000005'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_pendiente',
  'Cancelar una invitacion cancelada se rechaza con invitacion_no_pendiente'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000002'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_pendiente',
  'Cancelar una invitacion pendiente vencida se rechaza con invitacion_no_pendiente'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000006'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_encontrada',
  'Una invitacion de otro equipo se rechaza con invitacion_no_encontrada'
);

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      '99999999-9999-4999-8999-999999999999'::uuid
    )
  $$,
  'P0001',
  'invitacion_no_encontrada',
  'Una invitacion inexistente se rechaza con invitacion_no_encontrada'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  6,
  'Un administrador activo ve todas las invitaciones de su equipo via RLS'
);

-- ---------------------------------------------------------------------------
-- Integrante no administrador y usuario ajeno
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000007'::uuid
    )
  $$,
  'P0001',
  'no_autorizado',
  'Un integrante no administrador no puede cancelar invitaciones'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Un integrante no administrador no ve las invitaciones del equipo'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000007'::uuid
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario ajeno recibe equipo_no_encontrado al cancelar'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Un usuario ajeno no ve invitaciones de otro equipo'
);

reset role;

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000007'::uuid
  ),
  'PENDIENTE',
  'La invitacion protegida permanece PENDIENTE tras intentos no autorizados'
);

-- ---------------------------------------------------------------------------
-- Equipo cerrado y anon
-- ---------------------------------------------------------------------------

update public."Equipos"
set "Estado" = 'CERRADO'
where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000007'::uuid
    )
  $$,
  'P0001',
  'equipo_cerrado',
  'Un equipo cerrado no admite cancelar invitaciones'
);

reset role;
set local role anon;

select throws_ok(
  $$
    select public.cancelar_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'aaaaaaaa-0000-4000-8000-000000000007'::uuid
    )
  $$,
  '42501',
  'permission denied for function cancelar_invitacion',
  'anon no puede ejecutar cancelar_invitacion'
);

reset role;

select * from finish();

rollback;
