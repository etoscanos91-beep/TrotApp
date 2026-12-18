-- Deshace supabase/migrations/20261224000000_eventos_expediente.sql
-- ⚠️ Borra los expedientes (lista de archivos), requisitos de los grupos, folios, horarios asignados y datos del dueño.
-- Las inscripciones y los eventos se quedan. Los archivos de la carpeta event-entry-docs hay que borrarlos a mano en Storage.
-- DESPUÉS de correr este archivo, vuelve a correr supabase/migrations/20261215000000_eventos_mvp.sql
-- para regresar las funciones de inscripción a como estaban.

drop policy if exists "Ver expedientes de eventos" on storage.objects;
drop policy if exists "Subir expedientes de eventos" on storage.objects;
drop policy if exists "Borrar expedientes de eventos" on storage.objects;

drop trigger if exists ev_categories_docs on public.ev_categories;
drop trigger if exists ev_entries_defaults on public.ev_entries;
drop trigger if exists ev_entries_owner_notify on public.ev_entries;

drop table if exists public.ev_entry_docs;

drop function if exists public.ev__needs_docs(uuid), public.ev_can_see_entry(uuid) cascade;
drop function if exists public.ev_entry_editable(uuid), public.ev_folio(bigint), public.ev__notify_entry(uuid, text, text, text),
  public.ev__category_docs(), public.ev__entry_defaults(), public.ev__notify_horse_owner(),
  public.ev_add_doc(uuid, text, text, text, text), public.ev_remove_doc(uuid), public.ev_set_entry_owner(uuid, text, text),
  public.ev_submit_entry(uuid), public.ev_request_changes(uuid, text, uuid[]), public.ev_set_draw(uuid, text, timestamptz, integer, text),
  public.ev_publish_schedule(uuid), public.ev_entry_detail(uuid), public.ev_public_schedule(uuid), public.ev_my_inscriptions();

-- Si alguien inscribió dos caballos en el mismo cupo, el índice único anterior no se puede volver a crear:
-- en ese caso se crea con el mismo nombre pero sin "único" y se conserva el de por caballo.
do $$ begin
  create unique index if not exists ev_entries_one_active
    on public.ev_entries (slot_id, user_id) where status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
  drop index if exists public.ev_entries_one_active_horse;
exception when unique_violation then
  create index if not exists ev_entries_one_active
    on public.ev_entries (slot_id, user_id) where status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
  raise notice 'Hay personas con dos caballos en el mismo cupo; se conserva el índice por caballo';
end $$;
drop index if exists public.ev_entries_horse_idx;

alter table public.ev_categories
  drop constraint if exists ev_categories_payment_mode_chk, drop constraint if exists ev_categories_payment_instr_chk,
  drop constraint if exists ev_categories_docs_chk,
  drop column if exists doc_requirements, drop column if exists payment_mode,
  drop column if exists payment_instructions, drop column if exists schedule_published_at;

alter table public.ev_entries
  drop constraint if exists ev_entries_review_chk, drop constraint if exists ev_entries_texts_chk,
  drop column if exists review_status, drop column if exists review_note, drop column if exists submitted_at,
  drop column if exists confirmed_at, drop column if exists amount, drop column if exists platform_fee,
  drop column if exists paid_at, drop column if exists owner_name, drop column if exists owner_phone,
  drop column if exists draw_group, drop column if exists draw_time, drop column if exists draw_order, drop column if exists draw_note;

-- Las políticas de ver inscripciones e historial vuelven a las originales al correr de nuevo eventos_mvp.sql
delete from storage.buckets where id = 'event-entry-docs';  -- falla si todavía tiene archivos: bórralos primero
