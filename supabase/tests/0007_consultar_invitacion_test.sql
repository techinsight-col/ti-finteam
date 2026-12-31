begin;

select plan(27);

-- ---------------------------------------------------------------------------
-- US-1.11 - Consultar una invitacion por enlace
--
-- RPC publica consultar_invitacion(token_hash), permisos, datos minimos,
-- enmascarado del correo, estado efectivo EXPIRADA y aislamiento de anon.
-- ---------------------------------------------------------------------------

select has_function(
  'public',
  'consultar_invitacion',
  array['text'],
  'Existe public.consultar_invitacion(text)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consultar_invitacion'
  ),
  'consultar_invitacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consultar_invitacion'
  ),
  'consultar_invitacion fija search_path vacio'
);

select ok(
  (
    select p.provolatile = 's'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'consultar_invitacion'
  ),
  'consultar_invitacion es STABLE'
);

select ok(
  has_function_privilege('authenticated', 'public.consultar_invitacion(text)', 'EXECUTE'),
  'authenticated puede ejecutar consultar_invitacion'
);

select ok(
  has_function_privilege('anon', 'public.consultar_invitacion(text)', 'EXECUTE'),
  'anon puede ejecutar consultar_invitacion'
);

select ok(
  not has_function_privilege('public', 'public.consultar_invitacion(text)', 'EXECUTE'),
  'PUBLIC no puede ejecutar consultar_invitacion'
);

select ok(
  not has_function_privilege('anon', 'public.crear_invitacion(uuid, text, text, timestamptz)', 'EXECUTE'),
  'anon no puede ejecutar crear_invitacion'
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
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Equipo Invitacion',
  '11111111-1111-4111-8111-111111111111'
);

insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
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
    'invitado@example.com',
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
  );

-- ---------------------------------------------------------------------------
-- anon: resumen minimo, correo enmascarado y estado efectivo
-- ---------------------------------------------------------------------------

set local role anon;

select is(
  public.consultar_invitacion(repeat('a', 64)) ->> 'Equipo',
  'Equipo Invitacion',
  'consultar_invitacion devuelve el nombre del equipo'
);

select is(
  public.consultar_invitacion(repeat('a', 64)) ->> 'Invitador',
  'Ana Admin',
  'consultar_invitacion devuelve el nombre de quien invita'
);

select is(
  public.consultar_invitacion(repeat('a', 64)) ->> 'EmailEnmascarado',
  'i***@example.com',
  'consultar_invitacion devuelve solo el correo enmascarado'
);

select is(
  public.consultar_invitacion(repeat('a', 64)) ->> 'Estado',
  'PENDIENTE',
  'consultar_invitacion devuelve el estado PENDIENTE de una invitacion vigente'
);

select is(
  (
    select count(*)::integer
    from jsonb_object_keys(public.consultar_invitacion(repeat('a', 64)))
  ),
  4,
  'consultar_invitacion devuelve solo las cuatro claves publicas minimas'
);

select ok(
  public.consultar_invitacion(repeat('a', 64))::text not like '%invitado@example.com%',
  'consultar_invitacion no expone el correo completo'
);

select is(
  public.consultar_invitacion(repeat('b', 64)) ->> 'Estado',
  'EXPIRADA',
  'Una invitacion PENDIENTE vencida se devuelve como EXPIRADA'
);

select is(
  public.consultar_invitacion(repeat('c', 64)) ->> 'Estado',
  'ACEPTADA',
  'consultar_invitacion devuelve el estado ACEPTADA'
);

select is(
  public.consultar_invitacion(repeat('d', 64)) ->> 'Estado',
  'RECHAZADA',
  'consultar_invitacion devuelve el estado RECHAZADA'
);

select is(
  public.consultar_invitacion(repeat('e', 64)) ->> 'Estado',
  'CANCELADA',
  'consultar_invitacion devuelve el estado CANCELADA'
);

select throws_ok(
  $$ select public.consultar_invitacion('no-es-un-hash') $$,
  'P0001',
  'invitacion_no_encontrada',
  'Un hash con formato invalido se rechaza con invitacion_no_encontrada'
);

select throws_ok(
  $$ select public.consultar_invitacion(repeat('f', 64)) $$,
  'P0001',
  'invitacion_no_encontrada',
  'Un hash inexistente se rechaza con invitacion_no_encontrada'
);

select throws_ok(
  $$ select public.consultar_invitacion(null) $$,
  'P0001',
  'invitacion_no_encontrada',
  'Un hash nulo se rechaza con invitacion_no_encontrada'
);

-- ---------------------------------------------------------------------------
-- anon no puede acceder directamente a ninguna tabla
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ select count(*) from public."Invitaciones" $$,
  '42501',
  'permission denied for table Invitaciones',
  'anon no puede leer la tabla Invitaciones'
);

select throws_ok(
  $$ select count(*) from public."Equipos" $$,
  '42501',
  'permission denied for table Equipos',
  'anon no puede leer la tabla Equipos'
);

select throws_ok(
  $$ select count(*) from public."IntegrantesEquipo" $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'anon no puede leer la tabla IntegrantesEquipo'
);

select throws_ok(
  $$ select count(*) from public."Usuarios" $$,
  '42501',
  'permission denied for table Usuarios',
  'anon no puede leer la tabla Usuarios'
);

reset role;

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "Id" = 'aaaaaaaa-0000-4000-8000-000000000002'::uuid
  ),
  'PENDIENTE',
  'Consultar una invitacion vencida no modifica su estado almacenado'
);

-- ---------------------------------------------------------------------------
-- authenticated tambien puede consultar la invitacion publica
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  public.consultar_invitacion(repeat('a', 64)) ->> 'Equipo',
  'Equipo Invitacion',
  'authenticated tambien puede ejecutar consultar_invitacion'
);

reset role;

select * from finish();

rollback;
