begin;

select plan(15);

-- ---------------------------------------------------------------------------
-- US-1.8 - Ver integrantes (RLS para no integrantes y retirados)
--
-- La consulta de GET /teams/:id/members usa el JWT del usuario contra
-- IntegrantesEquipo + Usuarios con RLS. Esta suite demuestra que:
--   * un integrante activo solo ve las membresias activas de su equipo y los
--     perfiles de sus companheros activos;
--   * un integrante retirado deja de ver el equipo y sus miembros;
--   * un usuario de otro equipo (no integrante) no ve integrantes ni perfiles.
-- ---------------------------------------------------------------------------

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  raw_user_meta_data
)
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
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '44444444-4444-4444-8444-444444444444',
    'authenticated',
    'authenticated',
    'diego@example.com',
    '{"full_name":"Diego Retirado"}'::jsonb
  );

insert into public."Equipos" ("Id", "Nombre", "CreadoPor")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Equipo Uno',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Equipo Dos',
    '33333333-3333-4333-8333-333333333333'
  );

insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado", "FechaRetiro")
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'ADMIN',
    'ACTIVO',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '22222222-2222-4222-8222-222222222222',
    'INTEGRANTE',
    'ACTIVO',
    null
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '44444444-4444-4444-8444-444444444444',
    'INTEGRANTE',
    'RETIRADO',
    now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '33333333-3333-4333-8333-333333333333',
    'ADMIN',
    'ACTIVO',
    null
  );

-- Integrante activo (Ana) del Equipo Uno.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and i."Estado" = 'ACTIVO'
  ),
  2,
  'Una integrante activa ve los integrantes activos de su equipo (consulta de la API)'
);

select is(
  (
    select u."Nombre" || '|' || u."Email"
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and i."UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  'Beto Integrante|beto@example.com',
  'La consulta expone nombre y correo de sus companheros activos'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and i."Estado" = 'ACTIVO'
      and u."Id" = '44444444-4444-4444-8444-444444444444'::uuid
  ),
  0,
  'Un integrante retirado no aparece en la consulta de integrantes activos'
);

select is(
  (
    select count(*)::integer
    from public."Usuarios"
    where "Id" = '33333333-3333-4333-8333-333333333333'::uuid
  ),
  0,
  'Una integrante activa no ve el perfil de un usuario de otro equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  2,
  'Una integrante activa solo ve su perfil y el de sus companheros activos (no retirados)'
);

select is(
  (select count(*)::integer from public."Equipos"),
  1,
  'Una integrante activa no ve el equipo ajeno'
);

-- Integrante activo no administrador (Beto) del Equipo Uno.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and i."Estado" = 'ACTIVO'
  ),
  2,
  'Un integrante no administrador tambien ve los integrantes activos de su equipo'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid
  ),
  0,
  'Un integrante no administrador no ve membresias de otro equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  2,
  'Un integrante no administrador tampoco ve perfiles de otros equipos'
);

-- Integrante retirado (Diego) del Equipo Uno.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo"
    where "EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
  ),
  0,
  'Un integrante retirado no ve las membresias de su antiguo equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  1,
  'Un integrante retirado solo ve su propio perfil'
);

select is(
  (select count(*)::integer from public."Equipos"),
  0,
  'Un integrante retirado no ve su antiguo equipo'
);

-- Usuario ajeno (Carla) del Equipo Dos.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Usuarios" as u on u."Id" = i."UsuarioId"
    where i."EquipoId" = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
      and i."Estado" = 'ACTIVO'
  ),
  0,
  'Un usuario que no es integrante no ve integrantes del Equipo Uno'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  1,
  'Un usuario ajeno solo ve su propio perfil y ningun perfil del Equipo Uno'
);

select is(
  (select "Nombre" from public."Equipos"),
  'Equipo Dos',
  'Un usuario de otro equipo solo ve su propio equipo'
);

reset role;

select * from finish();

rollback;
