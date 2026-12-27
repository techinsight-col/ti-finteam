begin;

select plan(11);

select has_schema('private', 'Existe el esquema privado para funciones internas');

select has_function(
  'private',
  'SetFechaActualizacion',
  array[]::text[],
  'Existe la función que mantiene FechaActualizacion'
);

select has_table('public', 'Usuarios', 'Existe la tabla Usuarios');

select col_is_pk('public', 'Usuarios', 'Id', 'Id es la clave primaria de Usuarios');

select fk_ok(
  'public',
  'Usuarios',
  'Id',
  'auth',
  'users',
  'id',
  'Id referencia auth.users y se elimina en cascada'
);

select col_is_unique('public', 'Usuarios', 'Email', 'Email es único');

select col_not_null('public', 'Usuarios', 'Nombre', 'Nombre es obligatorio');

select col_default_is(
  'public',
  'Usuarios',
  'FechaCreacion',
  'now()',
  'FechaCreacion se inicializa con now()'
);

select ok(
  (
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'Usuarios'
  ),
  'RLS está habilitado en Usuarios'
);

select policies_are(
  'public',
  'Usuarios',
  array['Usuarios_Select_Propio', 'Usuarios_Update_Propio'],
  'Usuarios tiene las políticas de perfil propio de US-1.2'
);

-- Prueba funcional del trigger sobre una tabla de sondeo.
create table public."__TriggerProbe" (
  "Id" integer primary key,
  "FechaActualizacion" timestamptz not null
);

create trigger "TR_TriggerProbe_FechaActualizacion"
before update on public."__TriggerProbe"
for each row
execute function private."SetFechaActualizacion"();

insert into public."__TriggerProbe" ("Id", "FechaActualizacion")
values (1, '2000-01-01T00:00:00Z');

update public."__TriggerProbe" set "Id" = 1 where "Id" = 1;

select ok(
  (
    select "FechaActualizacion" > '2000-01-01T00:00:00Z'
    from public."__TriggerProbe"
    where "Id" = 1
  ),
  'El trigger actualiza FechaActualizacion en cada UPDATE'
);

select * from finish();

rollback;
