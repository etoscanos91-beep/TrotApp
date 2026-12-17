-- TrotApp · Bitácora para el personal de la pensión
-- El personal aprobado (y el administrador) de una pensión puede ver y escribir en la bitácora
-- de los caballos que viven en esa pensión, porque son quienes están con ellos todo el día.
--   * Ve los registros abiertos a todo el equipo (los mismos que ve el dueño).
--     No ve los registros "solo para algunos" ni los ocultos al dueño.
--   * Registra cualquier cosa (veterinaria, herraje, vacuna, entrenamiento…). Su registro lo ven
--     el dueño y todo el equipo del caballo; no puede ocultarlo ni limitar quién lo ve.
--   * Edita y borra solo lo que él mismo escribió.
--   * Si lo dan de baja o el caballo sale de la pensión, deja de ver la bitácora
--     (lo que escribió se queda en el historial del caballo).
-- Usa is_horse_stable_member (de 20261219000000_foto_encuadre.sql).
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261220000000_bitacora_personal_pension_deshacer.sql

-- ===== Reglas (RLS) de la bitácora =====
-- Las reglas se suman a las que ya existen (basta con que se cumpla una).
drop policy if exists "Personal de la pensión ve bitácora" on public.horse_events;
create policy "Personal de la pensión ve bitácora" on public.horse_events for select to authenticated
  using (visible_to is null and not hidden_from_owner and public.is_horse_stable_member(horse_id));

drop policy if exists "Personal de la pensión registra" on public.horse_events;
create policy "Personal de la pensión registra" on public.horse_events for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_horse_stable_member(horse_id)
              and visible_to is null and editors = '{}' and not hidden_from_owner);

drop policy if exists "Personal de la pensión edita lo suyo" on public.horse_events;
create policy "Personal de la pensión edita lo suyo" on public.horse_events for update to authenticated
  using (created_by = (select auth.uid()) and public.is_horse_stable_member(horse_id))
  with check (public.is_horse_stable_member(horse_id) and visible_to is null and editors = '{}' and not hidden_from_owner);
-- Borrar: ya existe "Autor o dueño borra" (quien lo escribió puede borrarlo)

-- ===== Caballos de mis pensiones (para elegir a cuál registrarle algo) =====
-- hid = null → todos; con hid → solo ese caballo (si vive en una pensión donde trabajo o que administro)
create or replace function public.stable_log_horses(hid uuid default null)
returns table(id uuid, name text, sex public.horse_sex, photo_path text, owner_name text, stable_id uuid, stable_name text)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name, h.sex, h.photo_path, h.owner_name, s.id, s.name
  from public.horses h join public.stables s on s.id = h.stable_id
  where (hid is null or h.id = hid)
    and (s.admin_id = (select auth.uid()) or public.is_stable_staff(s.id))
  order by h.name;
$$;
revoke execute on function public.stable_log_horses(uuid) from public, anon;
grant execute on function public.stable_log_horses(uuid) to authenticated;
