-- Deshace supabase/migrations/20261218000000_logos_lugares.sql
-- OJO: los lugares pierden su logo y su tipo (vuelven a mostrarse con la casita 🏡).
-- Los archivos de los logos quedan en Storage → place-logos (bórralos a mano si quieres).
drop function if exists public.place_logos();
drop policy if exists "Administrador ve logo del lugar" on storage.objects;
drop policy if exists "Administrador sube logo del lugar" on storage.objects;
drop policy if exists "Administrador reemplaza logo del lugar" on storage.objects;
drop policy if exists "Administrador borra logo del lugar" on storage.objects;
revoke update (logo_path, kind) on public.stables from authenticated;
alter table public.stables drop constraint if exists stables_logo_en_su_carpeta;
alter table public.stables drop column if exists logo_path, drop column if exists kind;
