-- DESHACER el módulo de Eventos (20261215000000_eventos_mvp.sql)
-- ⚠️ Borra TODOS los eventos, inscripciones y avisos. No toca nada de caballos.
-- Los archivos subidos a la carpeta event-media hay que borrarlos a mano en Storage antes de borrar la carpeta.

do $$ begin perform cron.unschedule('ev-expire-offers'); exception when others then null; end $$;

drop policy if exists "Organizador sube archivos de eventos" on storage.objects;
drop policy if exists "Organizador reemplaza archivos de eventos" on storage.objects;
drop policy if exists "Organizador borra archivos de eventos" on storage.objects;

drop table if exists public.notifications, public.ev_entry_log, public.ev_entries, public.ev_slots,
  public.ev_categories, public.ev_events, public.ev_organizers, public.ev_disciplines cascade;

drop function if exists public.ev_can_manage_event(uuid), public.ev_is_my_organizer(uuid), public.ev_event_visible(uuid),
  public.ev_slot_event(uuid), public.ev__notify(uuid, text, text, text, text, uuid), public.ev__notify_entrants(uuid, text, text, text),
  public.ev__set_status(uuid, text, text, timestamptz, boolean), public.ev__log_entry(), public.ev__occupied(uuid),
  public.ev__fill_slot(uuid), public.ev__expire_slot(uuid), public.ev__lock(uuid),
  public.ev_register(uuid, text, text, uuid, text, text, text), public.ev_cancel(uuid), public.ev_accept_offer(uuid),
  public.ev_review_entry(uuid, boolean, text), public.ev_remove_entry(uuid, text), public.ev_expire_offers(uuid), public.ev__expire_all(uuid),
  public.ev_slot_counts(uuid), public.ev_public_entries(uuid), public.ev_my_entries(),
  public.ev__protect_organizer(), public.ev__event_rules(), public.ev__event_notify(), public.ev__slot_rules(),
  public.ev__slot_fill_after(), public.ev__category_rules();

delete from storage.buckets where id = 'event-media';  -- falla si todavía tiene archivos: bórralos primero
