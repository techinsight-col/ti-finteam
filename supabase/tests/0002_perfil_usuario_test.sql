begin;

select plan(29);

-- ---------------------------------------------------------------------------
-- 1. Funcion y trigger de sincronizacion con auth.users
-- ---------------------------------------------------------------------------

select has_function(
  'private',
  'SincronizarPerfilUsuario',
  array[]::text[],
  'Existe la funcion que sincroniza el perfil desde auth.users'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'SincronizarPerfilUsuario'
  ),
  'La funcion de sincronizacion es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'SincronizarPerfilUsuario'
  ),
  'La funcion de sincronizacion fija search_path vacio'
);

select ok(
  not has_function_privilege('authenticated', 'private."SincronizarPerfilUsuario"()', 'EXECUTE')
  and not has_function_privilege('anon', 'private."SincronizarPerfilUsuario"()', 'EXECUTE'),
  'La funcion de sincronizacion no es ejecutable por anon ni authenticated'
);

select ok(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth'
      and c.relname = 'users'
      and t.tgname = 'TR_AuthUsers_SincronizarPerfil'
      and not t.tgisinternal
  ),
  'Existe el trigger TR_AuthUsers_SincronizarPerfil sobre auth.users'
);

-- Usuarios de prueba: Google usa full_name/avatar_url y tambien puede enviar
-- name/picture. El correo se guarda en minusculas.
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
    '11111111-1111-1111-1111-111111111111',
    'authenticated',
    'authenticated',
    'Ana.Gomez@Gmail.com',
    '{"full_name":"Ana Gómez","avatar_url":"https://lh3.googleusercontent.com/a/ana","email":"Ana.Gomez@Gmail.com","email_verified":true}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '22222222-2222-2222-2222-222222222222',
    'authenticated',
    'authenticated',
    'Beto@Gmail.com',
    '{"name":"Beto","picture":"https://lh3.googleusercontent.com/a/beto"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '33333333-3333-3333-3333-333333333333',
    'authenticated',
    'authenticated',
    'Carla.Ruiz@Gmail.com',
    '{}'::jsonb
  );

select is(
  (select "Nombre" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'Ana Gómez',
  'Al crear el usuario se crea su perfil con el nombre de Google'
);

select is(
  (select "Email" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'ana.gomez@gmail.com',
  'El correo del perfil se guarda en minusculas'
);

select is(
  (select "Avatar" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'https://lh3.googleusercontent.com/a/ana',
  'Al crear el usuario se guarda el avatar de Google'
);

select is(
  (select "Nombre" from public."Usuarios" where "Id" = '22222222-2222-2222-2222-222222222222'),
  'Beto',
  'El trigger usa name como alternativa si Google no envia full_name'
);

select is(
  (select "Avatar" from public."Usuarios" where "Id" = '22222222-2222-2222-2222-222222222222'),
  'https://lh3.googleusercontent.com/a/beto',
  'El trigger usa picture como alternativa si Google no envia avatar_url'
);

select ok(
  (
    select "Nombre" = 'carla.ruiz' and "Avatar" is null
    from public."Usuarios"
    where "Id" = '33333333-3333-3333-3333-333333333333'
  ),
  'Sin metadatos de nombre se usa la parte local del correo y Avatar queda nulo'
);

-- Al iniciar sesion de nuevo, Supabase actualiza raw_user_meta_data si Google
-- cambio el perfil; el trigger debe reflejarlo.
update auth.users
set raw_user_meta_data = '{"full_name":"Ana Gómez Actualizada","avatar_url":"https://lh3.googleusercontent.com/a/ana-2"}'::jsonb
where id = '11111111-1111-1111-1111-111111111111';

select is(
  (select "Nombre" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'Ana Gómez Actualizada',
  'El nombre se actualiza cuando cambia en Google'
);

select is(
  (select "Avatar" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'https://lh3.googleusercontent.com/a/ana-2',
  'El avatar se actualiza cuando cambia en Google'
);

-- Un UPDATE de auth.users que no cambia los metadatos (por ejemplo
-- last_sign_in_at) no debe reescribir el perfil ni su FechaActualizacion.
alter table public."Usuarios"
disable trigger "TR_Usuarios_FechaActualizacion";

update public."Usuarios"
set "FechaActualizacion" = '2000-01-01T00:00:00Z'
where "Id" = '11111111-1111-1111-1111-111111111111';

alter table public."Usuarios"
enable trigger "TR_Usuarios_FechaActualizacion";

update auth.users
set last_sign_in_at = now()
where id = '11111111-1111-1111-1111-111111111111';

select is(
  (
    select "FechaActualizacion"
    from public."Usuarios"
    where "Id" = '11111111-1111-1111-1111-111111111111'
  ),
  '2000-01-01T00:00:00Z'::timestamptz,
  'Un UPDATE de auth.users sin cambios de metadatos no reescribe el perfil'
);

-- ---------------------------------------------------------------------------
-- 2. Permisos y politicas RLS
-- ---------------------------------------------------------------------------

select ok(
  has_table_privilege('authenticated', 'public."Usuarios"', 'SELECT'),
  'authenticated puede leer public.Usuarios (filtrado por RLS)'
);

select ok(
  has_column_privilege('authenticated', 'public."Usuarios"', 'Nombre', 'UPDATE')
  and has_column_privilege('authenticated', 'public."Usuarios"', 'Avatar', 'UPDATE'),
  'authenticated solo puede actualizar las columnas Nombre y Avatar'
);

select ok(
  not has_column_privilege('authenticated', 'public."Usuarios"', 'Email', 'UPDATE')
  and not has_table_privilege('authenticated', 'public."Usuarios"', 'INSERT')
  and not has_table_privilege('authenticated', 'public."Usuarios"', 'DELETE'),
  'authenticated no puede cambiar Email ni insertar o borrar filas directamente'
);

select ok(
  not has_table_privilege('anon', 'public."Usuarios"', 'SELECT')
  and not has_table_privilege('anon', 'public."Usuarios"', 'INSERT')
  and not has_table_privilege('anon', 'public."Usuarios"', 'UPDATE')
  and not has_table_privilege('anon', 'public."Usuarios"', 'DELETE'),
  'anon no tiene acceso a public.Usuarios'
);

select policies_are(
  'public',
  'Usuarios',
  array['Usuarios_Select_Propio', 'Usuarios_Update_Propio'],
  'Usuarios tiene politicas de lectura y edicion del perfil propio'
);

-- Un usuario autenticado (Ana) solo ve su propio perfil.
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

select results_eq(
  $$ select "Id" from public."Usuarios" $$,
  $$ values ('11111111-1111-1111-1111-111111111111'::uuid) $$,
  'Un usuario autenticado solo lee su propio perfil'
);

select lives_ok(
  $$ update public."Usuarios"
     set "Nombre" = 'Ana desde RLS', "Avatar" = 'https://lh3.googleusercontent.com/a/ana-rls'
     where "Id" = '11111111-1111-1111-1111-111111111111' $$,
  'Un usuario autenticado puede editar su propio Nombre y Avatar'
);

select is_empty(
  $$ update public."Usuarios"
     set "Nombre" = 'Hackeado'
     where "Id" = '22222222-2222-2222-2222-222222222222'
     returning "Id" $$,
  'Un usuario autenticado no puede modificar el perfil de otro'
);

select throws_ok(
  $$ update public."Usuarios"
     set "Email" = 'otro@example.com'
     where "Id" = '11111111-1111-1111-1111-111111111111' $$,
  '42501',
  'permission denied for table Usuarios',
  'Un usuario autenticado no puede cambiar su Email'
);

select throws_ok(
  $$ insert into public."Usuarios" ("Id", "Nombre", "Email")
     values ('44444444-4444-4444-4444-444444444444', 'Intruso', 'intruso@example.com') $$,
  '42501',
  'permission denied for table Usuarios',
  'Un usuario autenticado no puede insertar filas directamente'
);

select throws_ok(
  $$ delete from public."Usuarios"
     where "Id" = '11111111-1111-1111-1111-111111111111' $$,
  '42501',
  'permission denied for table Usuarios',
  'Un usuario autenticado no puede borrar su perfil directamente'
);

reset role;

select is(
  (select "Nombre" from public."Usuarios" where "Id" = '11111111-1111-1111-1111-111111111111'),
  'Ana desde RLS',
  'La actualizacion del propio perfil se persistio'
);

select is(
  (select "Nombre" from public."Usuarios" where "Id" = '22222222-2222-2222-2222-222222222222'),
  'Beto',
  'El perfil del otro usuario quedo intacto'
);

-- anon no puede leer ninguna fila.
set local role anon;

select throws_ok(
  $$ select * from public."Usuarios" $$,
  '42501',
  'permission denied for table Usuarios',
  'anon no puede leer public.Usuarios'
);

reset role;

-- Al eliminar la cuenta de Auth, la FK en cascada elimina su perfil.
delete from auth.users where id = '33333333-3333-3333-3333-333333333333';

select is(
  (select count(*)::integer from public."Usuarios" where "Id" = '33333333-3333-3333-3333-333333333333'),
  0,
  'Al eliminar el usuario de auth.users se elimina su perfil en cascada'
);

select * from finish();

rollback;
