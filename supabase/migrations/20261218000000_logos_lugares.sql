-- TrotApp · Logo de cada pensión, rancho o hípico
-- 1) Cada lugar (tabla stables) guarda su logo (logo_path) y qué tipo de lugar es (kind: pensión, rancho o hípico)
-- 2) Carpeta pública place-logos/<id del lugar>/<archivo>: solo el administrador del lugar sube, cambia o borra
-- 3) Función place_logos(): los logos que me tocan ver (lugares donde viven caballos que veo, o donde administro o trabajo)
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261218000000_logos_lugares_deshacer.sql

-- ===== 1) Logo y tipo de lugar =====
alter table public.stables
  add column if not exists logo_path text check (char_length(logo_path) <= 300),
  add column if not exists kind text not null default 'pension' check (kind in ('pension', 'rancho', 'hipico'));

-- El logo solo puede ser un archivo dentro de la carpeta del mismo lugar (place-logos/<id>/...)
alter table public.stables drop constraint if exists stables_logo_en_su_carpeta;
alter table public.stables add constraint stables_logo_en_su_carpeta
  check (logo_path is null or split_part(logo_path, '/', 1) = id::text);

-- El administrador puede cambiar nombre, logo y tipo (la regla "Administrador edita pensión" ya revisa que sea él)
grant update (name, logo_path, kind) on public.stables to authenticated;

-- ===== 2) Carpeta de logos (pública: cualquiera que vea el nombre del lugar puede ver su logo) =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-logos', 'place-logos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Para ver el logo basta la dirección pública. Esta regla es para que el administrador pueda borrar o reemplazar
-- el logo anterior (Supabase pide permiso de "ver" para borrar un archivo).
drop policy if exists "Administrador ve logo del lugar" on storage.objects;
create policy "Administrador ve logo del lugar" on storage.objects for select to authenticated
  using (bucket_id = 'place-logos' and public.is_stable_admin(((storage.foldername(name))[1])::uuid));
drop policy if exists "Administrador sube logo del lugar" on storage.objects;
create policy "Administrador sube logo del lugar" on storage.objects for insert to authenticated
  with check (bucket_id = 'place-logos' and public.is_stable_admin(((storage.foldername(name))[1])::uuid));
drop policy if exists "Administrador reemplaza logo del lugar" on storage.objects;
create policy "Administrador reemplaza logo del lugar" on storage.objects for update to authenticated
  using (bucket_id = 'place-logos' and public.is_stable_admin(((storage.foldername(name))[1])::uuid));
drop policy if exists "Administrador borra logo del lugar" on storage.objects;
create policy "Administrador borra logo del lugar" on storage.objects for delete to authenticated
  using (bucket_id = 'place-logos' and public.is_stable_admin(((storage.foldername(name))[1])::uuid));

-- ===== 3) Logos que me tocan ver =====
-- Un lugar aparece si administro o trabajo ahí, o si vive ahí algún caballo que puedo ver.
-- Solo regresa id, nombre, tipo y logo (nada de códigos ni personal).
create or replace function public.place_logos()
returns table(id uuid, name text, kind text, logo_path text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.kind, s.logo_path
  from public.stables s
  where s.admin_id = (select auth.uid())
     or public.is_stable_staff(s.id)
     or exists (select 1 from public.horses h where h.stable_id = s.id and public.can_access_horse(h.id));
$$;
revoke execute on function public.place_logos() from public, anon;
grant execute on function public.place_logos() to authenticated;
