-- Deshace supabase/migrations/20261220000000_bitacora_personal_pension.sql
-- El personal de la pensión deja de ver y escribir en la bitácora.
-- Lo que ya escribieron se queda en el historial de cada caballo (lo siguen viendo el dueño y el equipo).
drop policy if exists "Personal de la pensión ve bitácora" on public.horse_events;
drop policy if exists "Personal de la pensión registra" on public.horse_events;
drop policy if exists "Personal de la pensión edita lo suyo" on public.horse_events;
drop function if exists public.stable_log_horses(uuid);
