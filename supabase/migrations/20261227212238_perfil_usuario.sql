-- ---------------------------------------------------------------------------
-- FinTeam - Perfil de usuario (MVP 1 / US-1.2)
--
-- Mantiene public."Usuarios" sincronizada con los datos de Google que Supabase
-- Auth guarda en auth.users:
--   * Al crear el usuario (primer inicio de sesion) inserta su perfil.
--   * Cuando Google cambia nombre o avatar, Supabase actualiza
--     raw_user_meta_data y el trigger sincroniza el perfil.
--
-- La funcion es SECURITY DEFINER con search_path vacio para poder escribir en
-- public."Usuarios" (propiedad del alta es solo del trigger) y para que los
-- identificadores queden calificados. Su EXECUTE se revoca a PUBLIC.
--
-- RLS: cada usuario autenticado lee y edita unicamente su propio perfil, y
-- solo las columnas Nombre y Avatar. La lectura del perfil de quienes comparten
-- equipo se anade en US-1.6, cuando exista IntegrantesEquipo.
-- ---------------------------------------------------------------------------

create or replace function private."SincronizarPerfilUsuario"()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_nombre text;
  v_avatar text;
begin
  v_email := coalesce(
    nullif(lower(btrim(new.email)), ''),
    nullif(lower(btrim(new.raw_user_meta_data ->> 'email')), ''),
    ''
  );

  v_nombre := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Usuario'
  );

  v_avatar := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'avatar_url'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'picture'), '')
  );

  if tg_op = 'INSERT' then
    insert into public."Usuarios" ("Id", "Nombre", "Email", "Avatar")
    values (new.id, v_nombre, v_email, v_avatar)
    on conflict ("Id") do update
    set "Nombre" = excluded."Nombre",
        "Avatar" = excluded."Avatar"
    where public."Usuarios"."Nombre" is distinct from excluded."Nombre"
       or public."Usuarios"."Avatar" is distinct from excluded."Avatar";
  else
    update public."Usuarios"
    set "Nombre" = v_nombre,
        "Avatar" = v_avatar
    where "Id" = new.id
      and (
        "Nombre" is distinct from v_nombre
        or "Avatar" is distinct from v_avatar
      );
  end if;

  return new;
end;
$$;

comment on function private."SincronizarPerfilUsuario"() is
  'Sincroniza public.Usuarios con nombre, correo y avatar de auth.users.';

revoke all on function private."SincronizarPerfilUsuario"() from public, anon, authenticated;

drop trigger if exists "TR_AuthUsers_SincronizarPerfil" on auth.users;

create trigger "TR_AuthUsers_SincronizarPerfil"
after insert or update on auth.users
for each row
execute function private."SincronizarPerfilUsuario"();

comment on table public."Usuarios" is
  'Perfil del usuario; Id = auth.users.id. Se sincroniza desde auth.users por trigger. RLS: cada usuario lee y edita solo su perfil (Nombre y Avatar).';

-- RLS: cada usuario lee su propio perfil. La lectura de companeros de equipo
-- se agrega en US-1.6 junto con IntegrantesEquipo.
drop policy if exists "Usuarios_Select_Propio" on public."Usuarios";

create policy "Usuarios_Select_Propio"
on public."Usuarios"
for select
to authenticated
using ("Id" = (select auth.uid()));

drop policy if exists "Usuarios_Update_Propio" on public."Usuarios";

create policy "Usuarios_Update_Propio"
on public."Usuarios"
for update
to authenticated
using ("Id" = (select auth.uid()))
with check ("Id" = (select auth.uid()));

-- anon no tiene acceso a ninguna tabla. authenticated solo lee y modifica su
-- Nombre y Avatar; el alta y el Email/Id quedan fuera de su alcance.
revoke all on table public."Usuarios" from public, anon, authenticated;
grant select on table public."Usuarios" to authenticated;
grant update ("Nombre", "Avatar") on table public."Usuarios" to authenticated;
