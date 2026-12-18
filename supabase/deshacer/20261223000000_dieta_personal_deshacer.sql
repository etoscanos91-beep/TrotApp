-- Deshace supabase/migrations/20261223000000_dieta_personal.sql
-- El personal deja de poder cambiar la dieta y se borra el historial de cambios.
-- La dieta actual de cada caballo no se toca.
drop trigger if exists horse_diets_log on public.horse_diets;
drop function if exists public.log_diet_change();
drop function if exists public.staff_update_diet(uuid, text, text, text, text, text, text);
drop table if exists public.diet_changes;
