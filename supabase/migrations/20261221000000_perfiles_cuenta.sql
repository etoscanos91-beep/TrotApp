-- TrotApp · Perfil de la cuenta (¿cómo usas TrotApp?)
-- Al crear su cuenta, cada persona elige su perfil principal: dueño, criador, veterinario, herrero,
-- entrenador, caballerango, pensión/rancho, organizador de eventos u otro.
-- Sirve para adaptar lo que ve cada quien y, más adelante, para ofrecer planes distintos por perfil.
--   * Es solo una etiqueta de la cuenta: NO da ni quita permisos. Lo que alguien puede ver de un
--     caballo lo sigue decidiendo su papel en el equipo de ese caballo.
--   * Se puede cambiar cuando quiera desde "Tu cuenta".
--   * Las cuentas que ya existían quedan sin perfil (vacío) y la app se los pregunta al entrar.
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261221000000_perfiles_cuenta_deshacer.sql

alter table public.profiles add column if not exists account_type text;
alter table public.profiles drop constraint if exists profiles_account_type_check;
alter table public.profiles add constraint profiles_account_type_check check (account_type in
  ('dueno', 'criador', 'veterinario', 'herrero', 'entrenador', 'caballerango', 'pension', 'organizador', 'otro'));

-- Al crear la cuenta, guardar el perfil que eligió (si viene uno válido; si no, queda vacío)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  t text := new.raw_user_meta_data->>'account_type';
begin
  if t not in ('dueno', 'criador', 'veterinario', 'herrero', 'entrenador', 'caballerango', 'pension', 'organizador', 'otro') then
    t := null;
  end if;
  insert into public.profiles (id, email, full_name, account_type)
  values (new.id, lower(new.email), left(coalesce(new.raw_user_meta_data->>'full_name', ''), 100), t);
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
