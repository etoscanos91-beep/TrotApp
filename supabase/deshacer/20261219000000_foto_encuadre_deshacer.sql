-- Deshace supabase/migrations/20261219000000_foto_encuadre.sql
-- OJO: las fotos pierden su encuadre (vuelven a verse centradas) y la pensión ya no puede cambiarlas.
-- Las fotos que haya subido la pensión siguen en Storage → horse-photos.
drop policy if exists "Pensión sube fotos de sus caballos" on storage.objects;
drop policy if exists "Pensión borra las fotos que subió" on storage.objects;
-- Regresa la regla para ver fotos como estaba antes
drop policy if exists "Personal de la pensión ve fotos de caballos" on storage.objects;
create policy "Personal de la pensión ve fotos de caballos" on storage.objects for select to authenticated
  using (bucket_id = 'horse-photos' and exists (
    select 1 from public.horses h
    where h.id = ((storage.foldername(name))[1])::uuid and h.stable_id is not null
      and (public.is_stable_admin(h.stable_id) or public.is_stable_staff(h.stable_id))));
drop function if exists public.is_horse_stable_admin(uuid);
drop function if exists public.is_horse_stable_member(uuid);
drop function if exists public.set_horse_photo(uuid, text, integer, integer, numeric);
drop function if exists public.horse_photo_info(uuid[]);
alter table public.horses drop column if exists photo_x, drop column if exists photo_y, drop column if exists photo_zoom;
