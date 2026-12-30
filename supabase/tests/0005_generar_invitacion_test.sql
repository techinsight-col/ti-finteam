begin;

select plan(41);

-- ---------------------------------------------------------------------------
-- US-1.9 - Generar invitacion por enlace
--
-- Tabla Invitaciones, RLS de lectura para administradores y RPC
-- crear_invitacion(equipo, email, token_hash, expira).
-- ---------------------------------------------------------------------------

select has_table('public', 'Invitaciones', 'Existe la tabla Invitaciones');

select col_is_pk('public', 'Invitaciones', 'Id', 'Id es la clave primaria de Invitaciones');

select fk_ok(
  'public',
  'Invitaciones',
  'EquipoId',
  'public',
  'Equipos',
  'Id',
  'Invitaciones.EquipoId referencia Equipos y se elimina en cascada'
);

select fk_ok(
  'public',
  'Invitaciones',
  'InvitadoPor',
  'public',
  'Usuarios',
  'Id',
  'Invitaciones.InvitadoPor referencia Usuarios y se elimina en cascada'
);

select ok(
  exists (
    select 1
    from pg_constraint c
    where c.conname = 'UQ_Invitaciones_TokenHash'
      and c.contype = 'u'
      and c.conrelid = 'public."Invitaciones"'::regclass
  ),
  'TokenHash es unico en Invitaciones'
);

select ok(
  exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_Invitaciones_Email'
      and c.contype = 'c'
      and c.conrelid = 'public."Invitaciones"'::regclass
  )
  and exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_Invitaciones_TokenHash'
      and c.contype = 'c'
      and c.conrelid = 'public."Invitaciones"'::regclass
  )
  and exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_Invitaciones_Estado'
      and c.contype = 'c'
      and c.conrelid = 'public."Invitaciones"'::regclass
  ),
  'Invitaciones valida Email en minusculas, TokenHash SHA-256 y Estado'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'Invitaciones'
      and indexname = 'UQ_Invitaciones_EquipoId_Email_Pendiente'
      and indexdef ilike '%UNIQUE%'
      and indexdef ilike '%WHERE%'
  ),
  'Existe el indice unico parcial (EquipoId, Email) WHERE Estado = PENDIENTE'
);

select ok(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'Invitaciones'
      and t.tgname = 'TR_Invitaciones_FechaActualizacion'
      and not t.tgisinternal
  ),
  'Existe el trigger de FechaActualizacion en Invitaciones'
);

select has_function(
  'public',
  'crear_invitacion',
  array['uuid', 'text', 'text', 'timestamptz'],
  'Existe public.crear_invitacion(uuid, text, text, timestamptz)'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_invitacion'
  ),
  'crear_invitacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_invitacion'
  ),
  'crear_invitacion fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%'
      and p.prosrc ilike '%for update%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_invitacion'
  ),
  'crear_invitacion usa auth.uid() y bloquea la fila del equipo con FOR UPDATE'
);

select ok(
  has_function_privilege(
    'authenticated',
    'public.crear_invitacion(uuid, text, text, timestamptz)',
    'EXECUTE'
  ),
  'authenticated puede ejecutar crear_invitacion'
);

select ok(
  not has_function_privilege(
    'anon',
    'public.crear_invitacion(uuid, text, text, timestamptz)',
    'EXECUTE'
  ),
  'anon no puede ejecutar crear_invitacion'
);

select ok(
  (
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'Invitaciones'
  ),
  'RLS esta habilitado en Invitaciones'
);

select policies_are(
  'public',
  'Invitaciones',
  array['Invitaciones_Select_Admin'],
  'Invitaciones solo tiene politica de lectura para administradores del equipo'
);

select ok(
  has_table_privilege('authenticated', 'public."Invitaciones"', 'SELECT')
    and not has_table_privilege('authenticated', 'public."Invitaciones"', 'INSERT')
    and not has_table_privilege('authenticated', 'public."Invitaciones"', 'UPDATE')
    and not has_table_privilege('authenticated', 'public."Invitaciones"', 'DELETE'),
  'authenticated solo puede leer Invitaciones (sin escritura directa)'
);

select ok(
  not has_table_privilege('anon', 'public."Invitaciones"', 'SELECT')
    and not has_table_privilege('anon', 'public."Invitaciones"', 'INSERT'),
  'anon no tiene acceso a Invitaciones'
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
    'Equipo Limite',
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

-- ---------------------------------------------------------------------------
-- Administrador crea invitacion: correo normalizado, estado y hash
-- ---------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (
    select "Email"
    from public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      '  Invitado@Example.COM  ',
      repeat('a', 64),
      now() + interval '7 days'
    )
  ),
  'invitado@example.com',
  'crear_invitacion recorta y guarda el correo en minusculas'
);

select is(
  (
    select "Estado"
    from public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'otro@example.com',
      repeat('1', 64),
      now() + interval '7 days'
    )
  ),
  'PENDIENTE',
  'La invitacion se crea en estado PENDIENTE'
);

select is(
  (
    select "InvitadoPor"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'invitado@example.com'
  ),
  '11111111-1111-4111-8111-111111111111'::uuid,
  'InvitadoPor se toma de auth.uid()'
);

select is(
  (
    select "TokenHash"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'invitado@example.com'
  ),
  repeat('a', 64),
  'En la base solo se guarda el hash SHA-256 recibido'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'invitado@example.com'
  ),
  1,
  'La invitacion queda persistida en Invitaciones'
);

-- ---------------------------------------------------------------------------
-- Validaciones de crear_invitacion
-- ---------------------------------------------------------------------------

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'invitado@example.com',
      repeat('c', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'invitacion_pendiente',
  'Una segunda invitacion pendiente para el mismo correo se rechaza'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'beto@example.com',
      repeat('d', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'ya_es_integrante',
  'Invitar a un integrante activo se rechaza con ya_es_integrante'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'no-es-un-correo',
      repeat('e', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'email_invalido',
  'Un correo con formato invalido se rechaza con email_invalido'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'valido@example.com',
      'no-es-un-hash',
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'token_invalido',
  'Un token_hash que no es SHA-256 hexadecimal se rechaza'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'valido@example.com',
      repeat('f', 64),
      now() - interval '1 day'
    )
  $$,
  'P0001',
  'expiracion_invalida',
  'Una fecha de expiracion pasada se rechaza'
);

-- Invitacion pendiente vencida: se marca EXPIRADA y se crea una nueva.
reset role;

update public."Invitaciones"
set "FechaExpiracion" = now() - interval '1 day'
where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  and "Email" = 'invitado@example.com';

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'invitado@example.com',
      repeat('b', 64),
      now() + interval '7 days'
    )
  $$,
  'Se puede reinvitar cuando la pendiente anterior esta vencida'
);

select is(
  (
    select "Estado"
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'invitado@example.com'
      and "TokenHash" = repeat('a', 64)
  ),
  'EXPIRADA',
  'La invitacion pendiente vencida del mismo correo pasa a EXPIRADA'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and "Email" = 'invitado@example.com'
      and "Estado" = 'PENDIENTE'
  ),
  1,
  'Queda una sola invitacion PENDIENTE vigente para ese correo'
);

-- ---------------------------------------------------------------------------
-- Permisos: no administrador y usuario ajeno
-- ---------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'nuevo@example.com',
      repeat('2', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'no_autorizado',
  'Un integrante no administrador no puede ejecutar crear_invitacion'
);

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Un integrante no administrador no ve las invitaciones de su equipo'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'nuevo@example.com',
      repeat('3', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'equipo_no_encontrado',
  'Un usuario que no es integrante recibe equipo_no_encontrado'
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
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."Invitaciones"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  3,
  'Un administrador activo ve todas las invitaciones de su equipo'
);

select throws_ok(
  $$
    insert into public."Invitaciones" (
      "EquipoId",
      "Email",
      "InvitadoPor",
      "TokenHash",
      "Estado",
      "FechaExpiracion"
    )
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'directo@example.com',
      '11111111-1111-4111-8111-111111111111'::uuid,
      repeat('4', 64),
      'PENDIENTE',
      now() + interval '7 days'
    )
  $$,
  '42501',
  'permission denied for table Invitaciones',
  'Un administrador no puede insertar invitaciones directamente'
);

-- ---------------------------------------------------------------------------
-- Limites: 20 integrantes activos mas pendientes y equipo cerrado
-- ---------------------------------------------------------------------------

reset role;

insert into public."Invitaciones" (
  "EquipoId",
  "Email",
  "InvitadoPor",
  "TokenHash",
  "Estado",
  "FechaExpiracion"
)
select
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
  'limite-' || g::text || '@example.com',
  '11111111-1111-4111-8111-111111111111'::uuid,
  lpad(g::text, 64, '0'),
  'PENDIENTE',
  now() + interval '7 days'
from generate_series(1, 19) as g;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$
    select public.crear_invitacion(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid,
      'sobra@example.com',
      repeat('5', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'limite_integrantes',
  'Con 20 integrantes activos mas pendientes se rechaza con limite_integrantes'
);

reset role;

update public."Equipos"
set "Estado" = 'CERRADO'
where "Id" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'cerrado@example.com',
      repeat('6', 64),
      now() + interval '7 days'
    )
  $$,
  'P0001',
  'equipo_cerrado',
  'Un equipo cerrado no admite invitaciones'
);

-- ---------------------------------------------------------------------------
-- anon sin acceso a tabla ni funcion
-- ---------------------------------------------------------------------------

reset role;
set local role anon;

select throws_ok(
  $$ select * from public."Invitaciones" $$,
  '42501',
  'permission denied for table Invitaciones',
  'anon no puede leer Invitaciones'
);

select throws_ok(
  $$
    select public.crear_invitacion(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      'anon@example.com',
      repeat('7', 64),
      now() + interval '7 days'
    )
  $$,
  '42501',
  'permission denied for function crear_invitacion',
  'anon no puede ejecutar crear_invitacion'
);

reset role;

select * from finish();

rollback;
