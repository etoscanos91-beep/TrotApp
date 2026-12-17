-- Deshace supabase/migrations/20261221000000_perfiles_cuenta.sql
-- OJO: se pierde el perfil que eligió cada cuenta. Los nombres, caballos y equipos no cambian.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), left(coalesce(new.raw_user_meta_data->>'full_name', ''), 100));
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
alter table public.profiles drop constraint if exists profiles_account_type_check;
alter table public.profiles drop column if exists account_type;
