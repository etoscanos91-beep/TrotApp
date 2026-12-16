-- Deshace supabase/migrations/20261217000000_pension_alimentacion.sql
-- OJO: borra pensiones, personal, dietas y entregas de alimento. Las fotos de evidencia quedan en Storage (bórralas a mano si quieres).
-- Si ya corriste los logos de lugares (20261218000000_logos_lugares.sql), esto también los quita
drop function if exists public.place_logos();
drop policy if exists "Administrador ve logo del lugar" on storage.objects;
drop policy if exists "Administrador sube logo del lugar" on storage.objects;
drop policy if exists "Administrador reemplaza logo del lugar" on storage.objects;
drop policy if exists "Administrador borra logo del lugar" on storage.objects;
drop policy if exists "Personal de la pensión ve fotos de caballos" on storage.objects;
drop policy if exists "Ver evidencia de alimento" on storage.objects;
drop policy if exists "Subir evidencia de alimento" on storage.objects;
drop policy if exists "Borrar evidencia de alimento" on storage.objects;

drop function if exists public.stable_by_code(text), public.request_stable_join(text, text, text), public.approve_stable_staff(uuid),
  public.new_stable_code(uuid), public.set_horse_stable(uuid, uuid), public.my_stables(), public.stable_board(uuid),
  public.horse_feed_info(uuid);

drop trigger if exists horses_protect_stable on public.horses;
drop function if exists public.protect_horse_stable();

drop table if exists public.feed_logs;
drop table if exists public.horse_diets;
drop function if exists public.stamp_diet();
alter table public.horses drop column if exists stable_id;
drop function if exists public.can_see_feed(uuid), public.can_log_feed(uuid), public.can_edit_diet(uuid);
drop policy if exists "Ver mis pensiones" on public.stables;
drop table if exists public.stable_staff;
drop table if exists public.stables;
drop function if exists public.protect_stable_fields();
drop function if exists public.is_stable_admin(uuid), public.is_stable_staff(uuid);
