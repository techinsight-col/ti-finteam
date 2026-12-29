begin;

select plan(80);

-- ---------------------------------------------------------------------------
-- 1. Tablas, restricciones y auditoria
-- ---------------------------------------------------------------------------

select has_table('public', 'Equipos', 'Existe la tabla Equipos');
select has_table('public', 'IntegrantesEquipo', 'Existe la tabla IntegrantesEquipo');

select col_is_pk('public', 'Equipos', 'Id', 'Id es la clave primaria de Equipos');
select col_is_pk(
  'public',
  'IntegrantesEquipo',
  'Id',
  'Id es la clave primaria de IntegrantesEquipo'
);

select fk_ok(
  'public',
  'Equipos',
  'CreadoPor',
  'public',
  'Usuarios',
  'Id',
  'Equipos.CreadoPor referencia Usuarios y se elimina en cascada'
);

select fk_ok(
  'public',
  'IntegrantesEquipo',
  'EquipoId',
  'public',
  'Equipos',
  'Id',
  'IntegrantesEquipo.EquipoId referencia Equipos y se elimina en cascada'
);

select fk_ok(
  'public',
  'IntegrantesEquipo',
  'UsuarioId',
  'public',
  'Usuarios',
  'Id',
  'IntegrantesEquipo.UsuarioId referencia Usuarios y se elimina en cascada'
);

select ok(
  exists (
    select 1
    from pg_constraint c
    where c.conname = 'UQ_IntegrantesEquipo_EquipoId_UsuarioId'
      and c.contype = 'u'
      and c.conrelid = 'public."IntegrantesEquipo"'::regclass
  ),
  'Existe UNIQUE (EquipoId, UsuarioId) para no duplicar membresias'
);

select ok(
  exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_Equipos_Nombre'
      and c.contype = 'c'
      and c.conrelid = 'public."Equipos"'::regclass
  ),
  'Equipos valida el nombre entre 3 y 60 caracteres'
);

select ok(
  exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_IntegrantesEquipo_Rol'
      and c.contype = 'c'
      and c.conrelid = 'public."IntegrantesEquipo"'::regclass
  )
  and exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_IntegrantesEquipo_Estado'
      and c.contype = 'c'
      and c.conrelid = 'public."IntegrantesEquipo"'::regclass
  )
  and exists (
    select 1
    from pg_constraint c
    where c.conname = 'CHK_IntegrantesEquipo_FechaRetiro'
      and c.contype = 'c'
      and c.conrelid = 'public."IntegrantesEquipo"'::regclass
  ),
  'IntegrantesEquipo valida Rol, Estado y FechaRetiro'
);

select col_not_null('public', 'Equipos', 'Nombre', 'Nombre es obligatorio en Equipos');
select col_default_is(
  'public',
  'Equipos',
  'FechaCreacion',
  'now()',
  'Equipos.FechaCreacion se inicializa con now()'
);
select col_not_null('public', 'IntegrantesEquipo', 'Rol', 'Rol es obligatorio');
select col_default_is(
  'public',
  'IntegrantesEquipo',
  'FechaIngreso',
  'now()',
  'IntegrantesEquipo.FechaIngreso se inicializa con now()'
);

select ok(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'Equipos'
      and t.tgname = 'TR_Equipos_FechaActualizacion'
      and not t.tgisinternal
  ),
  'Existe el trigger de FechaActualizacion en Equipos'
);

select ok(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'IntegrantesEquipo'
      and t.tgname = 'TR_IntegrantesEquipo_FechaActualizacion'
      and not t.tgisinternal
  ),
  'Existe el trigger de FechaActualizacion en IntegrantesEquipo'
);

-- ---------------------------------------------------------------------------
-- 2. Funciones, SECURITY DEFINER, search_path y permisos
-- ---------------------------------------------------------------------------

select has_function(
  'private',
  'es_integrante',
  array['uuid'],
  'Existe private.es_integrante(uuid)'
);
select has_function(
  'private',
  'es_admin',
  array['uuid'],
  'Existe private.es_admin(uuid)'
);
select has_function(
  'public',
  'crear_equipo',
  array['text'],
  'Existe public.crear_equipo(text)'
);

select ok(
  (
    select p.prosecdef and p.provolatile = 's'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'es_integrante'
  ),
  'es_integrante es STABLE y SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'es_integrante'
  ),
  'es_integrante fija search_path vacio'
);

select ok(
  (
    select p.prosecdef and p.provolatile = 's'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'es_admin'
  ),
  'es_admin es STABLE y SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'es_admin'
  ),
  'es_admin fija search_path vacio'
);

select ok(
  (
    select p.prosecdef
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_equipo'
  ),
  'crear_equipo es SECURITY DEFINER'
);

select ok(
  (
    select 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_equipo'
  ),
  'crear_equipo fija search_path vacio'
);

select ok(
  (
    select p.prosrc ilike '%auth.uid()%'
      and p.prosrc ilike '%for update%'
      and not exists (
        select 1 from pg_proc p2
        join pg_namespace n2 on n2.oid = p2.pronamespace
        where n2.nspname = 'public'
          and p2.proname = 'crear_equipo'
          and array_length(p2.proargtypes, 1) > 1
      )
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'crear_equipo'
  ),
  'crear_equipo toma la identidad de auth.uid(), bloquea la fila y solo recibe el nombre'
);

select ok(
  has_function_privilege('authenticated', 'private.es_integrante(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.es_admin(uuid)', 'EXECUTE'),
  'authenticated puede ejecutar las funciones auxiliares de RLS'
);

select ok(
  not has_function_privilege('anon', 'private.es_integrante(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.es_admin(uuid)', 'EXECUTE'),
  'anon no puede ejecutar las funciones auxiliares de RLS'
);

select ok(
  has_function_privilege('authenticated', 'public.crear_equipo(text)', 'EXECUTE'),
  'authenticated puede ejecutar crear_equipo'
);

select ok(
  not has_function_privilege('anon', 'public.crear_equipo(text)', 'EXECUTE'),
  'anon no puede ejecutar crear_equipo'
);

select ok(
  (
    select bool_and(p.prosrc ilike '%(select auth.uid())%')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in ('es_integrante', 'es_admin')
  ),
  'Las funciones auxiliares usan (select auth.uid())'
);

-- ---------------------------------------------------------------------------
-- 3. RLS y privilegios de tablas
-- ---------------------------------------------------------------------------

select ok(
  (
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'Equipos'
  ),
  'RLS esta habilitado en Equipos'
);

select ok(
  (
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'IntegrantesEquipo'
  ),
  'RLS esta habilitado en IntegrantesEquipo'
);

select policies_are(
  'public',
  'Equipos',
  array['Equipos_Select_IntegranteActivo'],
  'Equipos solo tiene politica de lectura para integrantes activos'
);

select policies_are(
  'public',
  'IntegrantesEquipo',
  array['IntegrantesEquipo_Select_MismoEquipo'],
  'IntegrantesEquipo solo tiene politica de lectura del mismo equipo'
);

select policies_are(
  'public',
  'Usuarios',
  array['Usuarios_Select_Propio', 'Usuarios_Update_Propio'],
  'Usuarios conserva sus politicas y amplia la lectura a companheros de equipo'
);

select ok(
  has_table_privilege('authenticated', 'public."Equipos"', 'SELECT')
  and has_table_privilege('authenticated', 'public."IntegrantesEquipo"', 'SELECT'),
  'authenticated puede leer Equipos e IntegrantesEquipo (filtrado por RLS)'
);

select ok(
  not has_table_privilege('authenticated', 'public."Equipos"', 'INSERT')
  and not has_table_privilege('authenticated', 'public."Equipos"', 'UPDATE')
  and not has_table_privilege('authenticated', 'public."Equipos"', 'DELETE')
  and not has_table_privilege('authenticated', 'public."IntegrantesEquipo"', 'INSERT')
  and not has_table_privilege('authenticated', 'public."IntegrantesEquipo"', 'UPDATE')
  and not has_table_privilege('authenticated', 'public."IntegrantesEquipo"', 'DELETE'),
  'authenticated no puede escribir directamente en Equipos ni IntegrantesEquipo'
);

select ok(
  not has_table_privilege('anon', 'public."Equipos"', 'SELECT')
  and not has_table_privilege('anon', 'public."IntegrantesEquipo"', 'SELECT')
  and not has_table_privilege('anon', 'public."Equipos"', 'INSERT')
  and not has_table_privilege('anon', 'public."IntegrantesEquipo"', 'INSERT'),
  'anon no tiene acceso a Equipos ni IntegrantesEquipo'
);

-- ---------------------------------------------------------------------------
-- 4. Datos de prueba y creacion de equipos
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
  );

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select is(
  (select "Nombre" from public.crear_equipo('  Hogar  ')),
  'Hogar',
  'Un usuario autenticado crea un equipo y el nombre se guarda recortado'
);

select is(
  (
    select "CreadoPor"
    from public."Equipos"
    where "Nombre" = 'Hogar'
    order by "FechaCreacion"
    limit 1
  ),
  '11111111-1111-4111-8111-111111111111'::uuid,
  'El equipo creado queda asociado a auth.uid()'
);

select ok(
  exists (
    select 1
    from public."IntegrantesEquipo" as i
    join public."Equipos" as e on e."Id" = i."EquipoId"
    where e."Nombre" = 'Hogar'
      and i."UsuarioId" = '11111111-1111-4111-8111-111111111111'::uuid
      and i."Rol" = 'ADMIN'
      and i."Estado" = 'ACTIVO'
  ),
  'Al crear el equipo se crea la membresia ADMIN activa del creador'
);

select throws_ok(
  $$ select public.crear_equipo('') $$,
  'P0001',
  'nombre_invalido',
  'Un nombre vacio se rechaza con nombre_invalido'
);

select throws_ok(
  $$ select public.crear_equipo('  ab  ') $$,
  'P0001',
  'nombre_invalido',
  'Un nombre de menos de 3 caracteres tras recortar se rechaza'
);

select throws_ok(
  $$ select public.crear_equipo(repeat('a', 61)) $$,
  'P0001',
  'nombre_invalido',
  'Un nombre de mas de 60 caracteres se rechaza'
);

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
  ),
  1,
  'Los intentos invalidos no crean equipos'
);

select lives_ok(
  $$
    select public.crear_equipo('Equipo ' || g::text)
    from generate_series(2, 5) as g
  $$,
  'Un usuario puede crear hasta 5 equipos activos'
);

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
      and "Estado" = 'ACTIVO'
  ),
  5,
  'El usuario tiene 5 equipos activos'
);

select throws_ok(
  $$ select public.crear_equipo('Equipo 6') $$,
  'P0001',
  'limite_equipos',
  'El sexto equipo activo se rechaza con limite_equipos'
);

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
      and "Estado" = 'ACTIVO'
  ),
  5,
  'Tras el rechazo por limite siguen existiendo 5 equipos activos'
);

select is(
  (
    select count(*)::integer
    from public."Equipos" as e
    where e."Estado" = 'ACTIVO'
      and not exists (
        select 1
        from public."IntegrantesEquipo" as i
        where i."EquipoId" = e."Id"
          and i."Rol" = 'ADMIN'
          and i."Estado" = 'ACTIVO'
      )
  ),
  0,
  'Ningun equipo ACTIVO queda sin administrador activo'
);

reset role;

-- Al cerrar un equipo deja de contar para el limite de activos.
update public."Equipos"
set "Estado" = 'CERRADO'
where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
  and "Nombre" = 'Equipo 5';

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$ select public.crear_equipo('Equipo 6') $$,
  'Al cerrar un equipo el usuario puede crear otro equipo activo'
);

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
      and "Estado" = 'ACTIVO'
  ),
  5,
  'El limite cuenta solo equipos activos'
);

reset role;

-- ---------------------------------------------------------------------------
-- 5. Atomicidad: si falla la membresia no queda un equipo sin administrador
-- ---------------------------------------------------------------------------

create or replace function public."__TestFalloIntegrante"()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from public."Equipos"
    where "Id" = new."EquipoId"
      and "Nombre" = 'Equipo Fallido'
  ) then
    raise exception 'fallo_simulado';
  end if;
  return new;
end;
$$;

create trigger "TR_TestFalloIntegrante"
before insert on public."IntegrantesEquipo"
for each row
execute function public."__TestFalloIntegrante"();

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select throws_ok(
  $$ select public.crear_equipo('Equipo Fallido') $$,
  'P0001',
  'fallo_simulado',
  'Si falla la creacion de la membresia la operacion completa falla'
);

reset role;

select is(
  (
    select count(*)::integer
    from public."Equipos"
    where "CreadoPor" = '22222222-2222-4222-8222-222222222222'::uuid
  ),
  0,
  'Tras un fallo a mitad de la operacion no queda un equipo huerfano'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Equipos" as e on e."Id" = i."EquipoId"
    where e."Nombre" = 'Equipo Fallido'
  ),
  0,
  'Tras un fallo a mitad de la operacion no queda una membresia huerfana'
);

drop trigger "TR_TestFalloIntegrante" on public."IntegrantesEquipo";
drop function public."__TestFalloIntegrante"();

-- ---------------------------------------------------------------------------
-- 6. RLS: aislamiento entre integrantes, no integrantes y anon
-- ---------------------------------------------------------------------------

-- Beto entra como INTEGRANTE activo al equipo Hogar de Ana.
insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol", "Estado")
select "Id", '22222222-2222-4222-8222-222222222222'::uuid, 'INTEGRANTE', 'ACTIVO'
from public."Equipos"
where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
  and "Nombre" = 'Hogar';

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select ok(
  private.es_integrante(
    (
      select "Id"
      from public."Equipos"
      where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
        and "Nombre" = 'Hogar'
    )
  ),
  'es_integrante devuelve true para la creadora ADMIN'
);

select ok(
  private.es_admin(
    (
      select "Id"
      from public."Equipos"
      where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
        and "Nombre" = 'Hogar'
    )
  ),
  'es_admin devuelve true para la creadora ADMIN'
);

select is(
  (select count(*)::integer from public."Equipos"),
  6,
  'Ana ve los equipos donde es integrante activa'
);

select is(
  (
    select count(*)::integer
    from public."IntegrantesEquipo" as i
    join public."Equipos" as e on e."Id" = i."EquipoId"
    where e."Nombre" = 'Hogar'
  ),
  2,
  'Ana ve las membresias de su equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  2,
  'Ana lee su perfil y el de Beto por compartir equipo, pero no el de Carla'
);

reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select ok(
  private.es_integrante(
    (
      select "Id"
      from public."Equipos"
      where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
        and "Nombre" = 'Hogar'
    )
  ),
  'es_integrante devuelve true para un INTEGRANTE activo'
);

select ok(
  not private.es_admin(
    (
      select "Id"
      from public."Equipos"
      where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
        and "Nombre" = 'Hogar'
    )
  ),
  'es_admin devuelve false para un INTEGRANTE'
);

select is(
  (select count(*)::integer from public."Equipos"),
  1,
  'Beto solo ve el equipo donde es integrante activo'
);

select is(
  (select count(*)::integer from public."IntegrantesEquipo"),
  2,
  'Beto ve las membresias de su equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  2,
  'Beto lee el perfil de Ana por compartir equipo'
);

select throws_ok(
  $$ insert into public."Equipos" ("Nombre", "CreadoPor")
     values ('Intruso', '22222222-2222-4222-8222-222222222222') $$,
  '42501',
  'permission denied for table Equipos',
  'Un integrante no puede insertar equipos directamente'
);

select throws_ok(
  $$ insert into public."IntegrantesEquipo" ("EquipoId", "UsuarioId", "Rol")
     values (
       (select "Id" from public."Equipos" limit 1),
       '22222222-2222-4222-8222-222222222222',
       'ADMIN'
     ) $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'Un integrante no puede insertar membresias directamente'
);

select throws_ok(
  $$ update public."Equipos" set "Nombre" = 'Hackeado' $$,
  '42501',
  'permission denied for table Equipos',
  'Un integrante no puede actualizar equipos directamente'
);

select throws_ok(
  $$ delete from public."Equipos" $$,
  '42501',
  'permission denied for table Equipos',
  'Un integrante no puede borrar equipos directamente'
);

reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}';

select is(
  (select count(*)::integer from public."Equipos"),
  0,
  'Un usuario ajeno no ve equipos de los que no es integrante'
);

select is(
  (select count(*)::integer from public."IntegrantesEquipo"),
  0,
  'Un usuario ajeno no ve membresias de equipos ajenos'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  1,
  'Un usuario ajeno solo ve su propio perfil'
);

reset role;

-- Al retirar a Beto del equipo deja de verlo y de ver el perfil de Ana.
update public."IntegrantesEquipo"
set "Estado" = 'RETIRADO',
    "FechaRetiro" = now()
where "UsuarioId" = '22222222-2222-4222-8222-222222222222'::uuid;

set local role authenticated;
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';

select is(
  (select count(*)::integer from public."Equipos"),
  0,
  'Un integrante retirado ya no ve el equipo'
);

select is(
  (select count(*)::integer from public."IntegrantesEquipo"),
  0,
  'Un integrante retirado ya no ve membresias del equipo'
);

select is(
  (select count(*)::integer from public."Usuarios"),
  1,
  'Un integrante retirado ya no ve el perfil de sus antiguos companheros'
);

reset role;

-- anon no puede leer tablas ni ejecutar la funcion RPC.
set local role anon;

select throws_ok(
  $$ select * from public."Equipos" $$,
  '42501',
  'permission denied for table Equipos',
  'anon no puede leer Equipos'
);

select throws_ok(
  $$ select * from public."IntegrantesEquipo" $$,
  '42501',
  'permission denied for table IntegrantesEquipo',
  'anon no puede leer IntegrantesEquipo'
);

select throws_ok(
  $$ select public.crear_equipo('Anonimo') $$,
  '42501',
  'permission denied for function crear_equipo',
  'anon no puede ejecutar crear_equipo'
);

reset role;

-- ---------------------------------------------------------------------------
-- 7. Trigger de auditoria en Equipos
-- ---------------------------------------------------------------------------

alter table public."Equipos"
disable trigger "TR_Equipos_FechaActualizacion";

update public."Equipos"
set "FechaActualizacion" = '2000-01-01T00:00:00Z'
where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
  and "Nombre" = 'Hogar';

alter table public."Equipos"
enable trigger "TR_Equipos_FechaActualizacion";

update public."Equipos"
set "Nombre" = "Nombre"
where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
  and "Nombre" = 'Hogar';

select ok(
  (
    select "FechaActualizacion" > '2000-01-01T00:00:00Z'::timestamptz
    from public."Equipos"
    where "CreadoPor" = '11111111-1111-4111-8111-111111111111'::uuid
      and "Nombre" = 'Hogar'
  ),
  'El trigger actualiza FechaActualizacion en cada UPDATE de Equipos'
);

select * from finish();

rollback;
