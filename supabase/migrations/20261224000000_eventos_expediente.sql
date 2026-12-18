-- TrotApp · EVENTOS · Inscripción con requisitos, comprobante de pago, revisión, folio y horarios
-- Ejemplo: un torneo de caladeros pide foto del registro, 4 fotos del caballo y el pago de la entrada.
--
-- Qué agrega:
--   1) Cada grupo (categoría) puede pedir documentos/fotos (doc_requirements) y comprobante de pago (payment_mode = 'comprobante').
--      Si pide algo, la aprobación es manual siempre: nadie queda confirmado sin que el organizador revise.
--   2) "Expediente" de cada inscripción (ev_entry_docs + carpeta privada event-entry-docs):
--      quien inscribe sube las fotos y el comprobante → lo manda a revisión → el organizador aprueba o pide correcciones.
--   3) Al aprobar: queda confirmada, con folio, pago marcado como pagado y aviso a quien inscribió Y al dueño del caballo.
--   4) El dueño del caballo (si el caballo está en TrotApp) ve la inscripción y recibe los avisos, aunque la haya hecho
--      el jinete, el arrendador o el caballerango.
--   5) Grupos y horarios: el organizador asigna grupo, día/hora y orden a cada confirmado y los publica (aviso a todos).
--   6) Preparado para cobrar en línea más adelante: monto de la inscripción y comisión de TrotApp por inscripción.
--
-- Solo agrega cosas. Se puede volver a correr completo sin error.
-- ⚠️ Si algún día vuelves a correr 20261215000000_eventos_mvp.sql, corre este archivo otra vez después
--    (eventos_mvp regresa las funciones de inscripción a su versión sin expediente).
-- Para quitarlo: supabase/deshacer/20261224000000_eventos_expediente_deshacer.sql

-- =====================================================================
-- 1) Columnas nuevas
-- =====================================================================
alter table public.ev_categories
  add column if not exists doc_requirements jsonb not null default '[]',
  -- directo = se paga con el organizador (como antes) · comprobante = se sube el comprobante en la app
  add column if not exists payment_mode text not null default 'directo',
  add column if not exists payment_instructions text,
  add column if not exists schedule_published_at timestamptz;
do $$ begin
  alter table public.ev_categories add constraint ev_categories_payment_mode_chk check (payment_mode in ('directo', 'comprobante'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ev_categories add constraint ev_categories_payment_instr_chk check (char_length(payment_instructions) <= 2000);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ev_categories add constraint ev_categories_docs_chk check (jsonb_typeof(doc_requirements) = 'array');
exception when duplicate_object then null; end $$;

alter table public.ev_entries
  -- falta_documentos · en_revision · corregir · aprobada  (vacío = el grupo no pide nada)
  add column if not exists review_status text,
  add column if not exists review_note text,
  add column if not exists submitted_at timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists amount numeric(10,2),                 -- precio del grupo al momento de inscribirse
  add column if not exists platform_fee numeric(10,2) not null default 0,  -- comisión de TrotApp (para cobro en línea, más adelante)
  add column if not exists paid_at timestamptz,
  add column if not exists owner_name text,                      -- dueño del caballo, si no es quien inscribe
  add column if not exists owner_phone text,
  add column if not exists draw_group text,                      -- grupo o turno asignado por el organizador
  add column if not exists draw_time timestamptz,                -- día y hora en que compite
  add column if not exists draw_order integer,                   -- orden de salida
  add column if not exists draw_note text;
do $$ begin
  alter table public.ev_entries add constraint ev_entries_review_chk
    check (review_status in ('falta_documentos', 'en_revision', 'corregir', 'aprobada'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ev_entries add constraint ev_entries_texts_chk check (
    char_length(review_note) <= 1000 and char_length(owner_name) <= 100 and char_length(owner_phone) <= 30
    and char_length(draw_group) <= 60 and char_length(draw_note) <= 300 and draw_order between 1 and 10000);
exception when duplicate_object then null; end $$;
-- Una persona puede inscribir VARIOS caballos en el mismo cupo, pero no el mismo caballo dos veces
drop index if exists public.ev_entries_one_active;
create unique index if not exists ev_entries_one_active_horse
  on public.ev_entries (slot_id, user_id, lower(coalesce(horse_name, '')))
  where status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
create index if not exists ev_entries_horse_idx on public.ev_entries (horse_id) where horse_id is not null;

-- =====================================================================
-- 2) Expediente: documentos y fotos de cada inscripción
-- =====================================================================
create table if not exists public.ev_entry_docs (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.ev_entries(id) on delete cascade,
  event_id uuid not null references public.ev_events(id) on delete cascade,
  req_key text not null check (req_key ~ '^[a-z0-9_]{1,40}$'),   -- clave del requisito; 'pago' = comprobante de pago
  path text not null unique check (char_length(path) <= 300),     -- event-entry-docs/<evento>/<inscripción>/<archivo>
  file_name text check (char_length(file_name) <= 200),
  mime text check (char_length(mime) <= 100),
  uploaded_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  state text not null default 'nuevo' check (state in ('nuevo', 'ok', 'rechazado')),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists ev_entry_docs_entry_idx on public.ev_entry_docs (entry_id, req_key, created_at);
create index if not exists ev_entry_docs_event_idx on public.ev_entry_docs (event_id);

-- =====================================================================
-- 3) Funciones de apoyo
-- =====================================================================
-- ¿El grupo pide documentos o comprobante?
create or replace function public.ev__needs_docs(p_category uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_categories c where c.id = p_category
                 and (jsonb_array_length(c.doc_requirements) > 0 or c.payment_mode = 'comprobante'));
$$;

-- ¿Puedo ver esta inscripción? (quien la hizo, el organizador o el dueño del caballo)
create or replace function public.ev_can_see_entry(p_entry uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_entries en
                 left join public.horses h on h.id = en.horse_id
                 where en.id = p_entry
                   and (en.user_id = (select auth.uid()) or h.owner_id = (select auth.uid())
                        or public.ev_can_manage_event(en.event_id)));
$$;

-- ¿Puedo subir o quitar documentos? (solo quien inscribió, mientras no esté en revisión ni aprobada)
create or replace function public.ev_entry_editable(p_entry uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_entries en
                 where en.id = p_entry and en.user_id = (select auth.uid())
                   and en.status in ('pendiente', 'en_espera', 'ofrecida')
                   and en.review_status in ('falta_documentos', 'corregir'));
$$;

-- Folio de una inscripción, por ejemplo TA-000123
create or replace function public.ev_folio(p_seq bigint)
returns text language sql immutable set search_path = '' as $$
  select 'TA-' || lpad(p_seq::text, 6, '0');
$$;

-- Aviso a quien inscribió y al dueño del caballo (si es otra persona). Uso interno.
create or replace function public.ev__notify_entry(p_entry uuid, p_kind text, p_title text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare en record;
begin
  select x.user_id, x.event_id, h.owner_id into en
    from public.ev_entries x left join public.horses h on h.id = x.horse_id where x.id = p_entry;
  if not found then return; end if;
  perform public.ev__notify(en.user_id, p_kind, p_title, p_body, '#/inscripcion/' || p_entry, en.event_id);
  if en.owner_id is not null and en.owner_id <> en.user_id then
    perform public.ev__notify(en.owner_id, p_kind, p_title, p_body, '#/inscripcion/' || p_entry, en.event_id);
  end if;
end $$;

-- =====================================================================
-- 4) Reglas automáticas
-- =====================================================================
-- Requisitos del grupo: lista ordenada y limpia. Si pide algo, la aprobación es manual.
create or replace function public.ev__category_docs()
returns trigger language plpgsql set search_path = '' as $$
declare r jsonb; out jsonb := '[]'; keys text[] := '{}'; k text; lbl text; mn integer;
begin
  if jsonb_typeof(new.doc_requirements) is distinct from 'array' then new.doc_requirements := '[]'; end if;
  if jsonb_array_length(new.doc_requirements) > 12 then raise exception 'Máximo 12 requisitos por grupo'; end if;
  for r in select * from jsonb_array_elements(new.doc_requirements) loop
    k := lower(coalesce(r->>'key', ''));
    lbl := btrim(coalesce(r->>'label', ''));
    mn := coalesce(nullif(r->>'min', '')::int, 1);
    if lbl = '' then raise exception 'Cada requisito necesita un nombre'; end if;
    if k !~ '^[a-z0-9_]{1,40}$' or k = 'pago' or k = any(keys) then
      k := 'req_' || (coalesce(array_length(keys, 1), 0) + 1);
    end if;
    if mn < 1 or mn > 10 then raise exception 'Cada requisito pide de 1 a 10 archivos'; end if;
    keys := keys || k;
    out := out || jsonb_build_array(jsonb_build_object('key', k, 'label', left(lbl, 80), 'min', mn,
                                                       'hint', left(nullif(btrim(coalesce(r->>'hint', '')), ''), 200)));
  end loop;
  new.doc_requirements := out;
  new.payment_instructions := nullif(btrim(coalesce(new.payment_instructions, '')), '');
  if jsonb_array_length(new.doc_requirements) > 0 or new.payment_mode = 'comprobante' then
    new.approval_mode := 'manual';
  end if;
  return new;
end $$;
drop trigger if exists ev_categories_docs on public.ev_categories;
create trigger ev_categories_docs before insert or update on public.ev_categories
  for each row execute function public.ev__category_docs();

-- Al crear una inscripción: guardar el precio y, si el grupo pide algo, abrir su expediente
create or replace function public.ev__entry_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.ev_categories%rowtype;
begin
  select * into c from public.ev_categories where id = new.category_id;
  new.amount := coalesce(new.amount, c.price);
  if public.ev__needs_docs(new.category_id) then
    new.review_status := 'falta_documentos';
    if new.status = 'confirmada' then new.status := 'pendiente'; end if;
  end if;
  return new;
end $$;
drop trigger if exists ev_entries_defaults on public.ev_entries;
create trigger ev_entries_defaults before insert on public.ev_entries
  for each row execute function public.ev__entry_defaults();

-- Si alguien que NO es el dueño inscribe a un caballo de TrotApp, el dueño se entera de cada cambio importante
create or replace function public.ev__notify_horse_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
declare o uuid; t text; who text;
begin
  if new.horse_id is null then return null; end if;
  select owner_id into o from public.horses where id = new.horse_id;
  if o is null or o = new.user_id then return null; end if;
  select title into t from public.ev_events where id = new.event_id;
  who := new.display_name;
  if tg_op = 'INSERT' then
    perform public.ev__notify(o, 'inscripcion_caballo', 'Inscribieron a ' || coalesce(new.horse_name, 'tu caballo'),
      t || ' · lo inscribió ' || who || '. Aquí verás si lo aceptan, los pagos y su horario.', '#/inscripcion/' || new.id, new.event_id);
  elsif new.status is distinct from old.status and new.status in ('cancelada', 'retirada', 'rechazada', 'vencida', 'ofrecida') then
    perform public.ev__notify(o, 'inscripcion_caballo_' || new.status,
      coalesce(new.horse_name, 'Tu caballo') || ': ' ||
      case new.status when 'cancelada' then 'se canceló la inscripción'
                      when 'retirada' then 'el organizador retiró la inscripción'
                      when 'rechazada' then 'la inscripción no fue aprobada'
                      when 'vencida' then 'venció el plazo del lugar ofrecido'
                      else 'se liberó un lugar' end,
      t || ' · inscrito por ' || who || '.', '#/inscripcion/' || new.id, new.event_id);
  end if;
  return null;
end $$;
drop trigger if exists ev_entries_owner_notify on public.ev_entries;
create trigger ev_entries_owner_notify after insert or update of status on public.ev_entries
  for each row execute function public.ev__notify_horse_owner();

-- =====================================================================
-- 5) Inscribirse (misma firma que antes; ahora avisa distinto si hay expediente)
-- =====================================================================
create or replace function public.ev_register(
  p_slot uuid,
  p_display_name text default null,
  p_phone text default null,
  p_horse_id uuid default null,
  p_horse_name text default null,
  p_team_members text default null,
  p_notes text default null)
returns table(entry_id uuid, status text, wait_position integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid(); cat public.ev_categories%rowtype; ev public.ev_events%rowtype; sl public.ev_slots%rowtype;
  v_name text; v_horse text; v_status text; v_id uuid; v_pos integer; org_user uuid; v_docs boolean;
begin
  if uid is null then raise exception 'Debes iniciar sesión para inscribirte'; end if;
  perform public.ev__lock(p_slot);
  select * into sl from public.ev_slots where id = p_slot;
  select * into cat from public.ev_categories where id = sl.category_id;
  select * into ev from public.ev_events where id = cat.event_id;
  v_docs := public.ev__needs_docs(cat.id);

  if ev.status <> 'publicado' then
    raise exception 'Las inscripciones de este evento no están abiertas';
  end if;
  if cat.opens_at is not null and now() < cat.opens_at then
    raise exception 'Las inscripciones de este grupo aún no abren';
  end if;
  if (cat.closes_at is not null and now() >= cat.closes_at)
     or (ev.registration_closes_at is not null and now() >= ev.registration_closes_at)
     or (now() at time zone 'America/Mexico_City')::date > ev.end_date then
    raise exception 'Las inscripciones de este grupo ya cerraron';
  end if;
  if exists (select 1 from public.ev_entries x where x.slot_id = p_slot and x.user_id = uid
             and x.status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida')
             and lower(coalesce(x.horse_name, '')) = lower(coalesce(
                   (select h.name from public.horses h where h.id = p_horse_id), nullif(btrim(left(p_horse_name, 80)), ''), ''))) then
    raise exception 'Ya estás inscrito en este grupo%', case when coalesce(p_horse_id::text, btrim(p_horse_name), '') <> '' then ' con ese caballo' else '' end;
  end if;
  if not cat.allow_both_sides and exists (select 1 from public.ev_entries x where x.category_id = cat.id and x.user_id = uid
             and x.slot_id <> p_slot and x.status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida')) then
    raise exception 'En este grupo solo puedes inscribirte en un lado';
  end if;
  if cat.entry_type = 'equipo' and coalesce(btrim(p_team_members), '') = '' then
    raise exception 'Escribe los nombres de tu equipo';
  end if;

  v_horse := nullif(btrim(left(p_horse_name, 80)), '');
  if p_horse_id is not null then
    if not public.can_access_horse(p_horse_id) then raise exception 'No tienes acceso a ese caballo'; end if;
    select h.name into v_horse from public.horses h where h.id = p_horse_id;
  end if;
  if v_docs and v_horse is null then
    raise exception 'Este grupo pide documentos del caballo: elige o escribe el caballo que vas a inscribir';
  end if;

  select coalesce(nullif(btrim(left(p_display_name, 100)), ''), nullif(p.full_name, ''), split_part(p.email, '@', 1))
    into v_name from public.profiles p where p.id = uid;
  v_name := coalesce(v_name, 'Participante');

  perform public.ev__expire_slot(p_slot);

  if public.ev__occupied(p_slot) < sl.capacity
     and not exists (select 1 from public.ev_entries x where x.slot_id = p_slot and x.status = 'en_espera') then
    v_status := case when cat.approval_mode = 'manual' or v_docs then 'pendiente' else 'confirmada' end;
  else
    v_status := 'en_espera';
  end if;

  insert into public.ev_entries (event_id, category_id, slot_id, user_id, display_name, phone, horse_id, horse_name,
                                 team_members, notes, status, requested_at, confirmed_at)
  values (ev.id, cat.id, p_slot, uid, v_name, nullif(btrim(left(p_phone, 30)), ''), p_horse_id, v_horse,
          nullif(btrim(left(p_team_members, 500)), ''), nullif(btrim(left(p_notes, 500)), ''), v_status, clock_timestamp(),
          case when v_status = 'confirmada' then now() end)
  returning id into v_id;

  if v_status = 'en_espera' then
    select count(*)::int into v_pos from public.ev_entries x, public.ev_entries me
     where me.id = v_id and x.slot_id = p_slot and x.status = 'en_espera'
       and (x.requested_at, x.seq) <= (me.requested_at, me.seq);
  end if;

  perform public.ev__notify(uid, 'inscripcion',
    case when v_status = 'confirmada' then 'Inscripción confirmada'
         when v_status = 'pendiente' and v_docs then 'Lugar apartado: completa tu expediente'
         when v_status = 'pendiente' then 'Solicitud enviada'
         else 'Estás en la lista de espera' end,
    ev.title || ' · ' || cat.name || ' (' || sl.name || ')' ||
    case when v_status = 'pendiente' and v_docs then '. Sube los documentos' ||
              case when cat.payment_mode = 'comprobante' then ' y el comprobante de pago' else '' end || ' para que el organizador lo revise.'
         when v_status = 'pendiente' then '. El organizador debe aprobarla.'
         when v_status = 'en_espera' then '. Tu lugar en la espera: ' || v_pos || '.'
         else '.' end,
    case when v_docs then '#/inscripcion/' || v_id else '#/mis-eventos' end, ev.id);

  -- Con expediente, el organizador recibe el aviso cuando le mandan todo a revisión (ev_submit_entry)
  if v_status = 'pendiente' and not v_docs then
    select o.user_id into org_user from public.ev_organizers o where o.id = ev.organizer_id;
    perform public.ev__notify(org_user, 'solicitud_nueva', 'Nueva solicitud por aprobar',
      v_name || ' · ' || cat.name || ' (' || sl.name || ')', '#/organizar/' || ev.id || '/inscritos', ev.id);
  end if;

  return query select v_id, v_status, v_pos;
end $$;

-- =====================================================================
-- 6) Expediente: subir, quitar, mandar a revisión
-- =====================================================================
-- Registrar un archivo ya subido a event-entry-docs/<evento>/<inscripción>/<archivo>
create or replace function public.ev_add_doc(p_entry uuid, p_key text, p_path text, p_name text default null, p_mime text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; c public.ev_categories%rowtype; v_id uuid;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or en.user_id is distinct from auth.uid() then raise exception 'Inscripción no encontrada'; end if;
  if not public.ev_entry_editable(p_entry) then
    raise exception 'Este expediente ya está en revisión o aprobado; no se puede cambiar';
  end if;
  select * into c from public.ev_categories where id = en.category_id;
  if p_key = 'pago' then
    if c.payment_mode <> 'comprobante' then raise exception 'Este grupo no pide comprobante de pago'; end if;
  elsif not exists (select 1 from jsonb_array_elements(c.doc_requirements) r where r->>'key' = p_key) then
    raise exception 'Ese requisito ya no existe en el grupo';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> en.event_id::text or split_part(p_path, '/', 2) <> en.id::text then
    raise exception 'Ruta de archivo no válida';
  end if;
  if (select count(*) from public.ev_entry_docs d where d.entry_id = p_entry) >= 40 then
    raise exception 'Demasiados archivos en este expediente';
  end if;
  insert into public.ev_entry_docs (entry_id, event_id, req_key, path, file_name, mime, uploaded_by)
  values (p_entry, en.event_id, p_key, p_path, left(p_name, 200), left(p_mime, 100), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Quitar un archivo del expediente. Devuelve la ruta para borrarla de la carpeta.
create or replace function public.ev_remove_doc(p_doc uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare d public.ev_entry_docs%rowtype;
begin
  select * into d from public.ev_entry_docs where id = p_doc;
  if not found or not public.ev_entry_editable(d.entry_id) then raise exception 'No puedes quitar este archivo'; end if;
  delete from public.ev_entry_docs where id = p_doc;
  return d.path;
end $$;

-- Datos del dueño del caballo (si no es quien inscribe y el caballo no está en TrotApp)
create or replace function public.ev_set_entry_owner(p_entry uuid, p_owner_name text, p_owner_phone text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.ev_entries
     set owner_name = nullif(btrim(left(p_owner_name, 100)), ''), owner_phone = nullif(btrim(left(p_owner_phone, 30)), ''), updated_at = now()
   where id = p_entry and user_id = auth.uid() and status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
  if not found then raise exception 'Inscripción no encontrada'; end if;
end $$;

-- Mandar el expediente completo al organizador
create or replace function public.ev_submit_entry(p_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; c public.ev_categories%rowtype; ev public.ev_events%rowtype; r jsonb; n integer; org_user uuid;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or en.user_id is distinct from auth.uid() then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.review_status is null then raise exception 'Este grupo no pide documentos'; end if;
  if en.review_status = 'en_revision' then raise exception 'Tu expediente ya está con el organizador'; end if;
  if en.review_status = 'aprobada' then raise exception 'Tu inscripción ya fue aprobada'; end if;
  if en.status <> 'pendiente' then
    raise exception 'Tu inscripción está en lista de espera: podrás mandarla a revisión cuando tengas lugar';
  end if;
  select * into c from public.ev_categories where id = en.category_id;
  select * into ev from public.ev_events where id = en.event_id;
  for r in select * from jsonb_array_elements(c.doc_requirements) loop
    select count(*) into n from public.ev_entry_docs d where d.entry_id = p_entry and d.req_key = r->>'key' and d.state <> 'rechazado';
    if n < (r->>'min')::int then
      raise exception 'Falta: % (% de %)', r->>'label', n, r->>'min';
    end if;
  end loop;
  if c.payment_mode = 'comprobante' and not exists (select 1 from public.ev_entry_docs d where d.entry_id = p_entry
                                                    and d.req_key = 'pago' and d.state <> 'rechazado') then
    raise exception 'Falta: comprobante de pago';
  end if;
  update public.ev_entries set review_status = 'en_revision', submitted_at = now(), updated_at = now() where id = p_entry;
  insert into public.ev_entry_log (entry_id, event_id, actor, from_status, to_status, note)
  values (p_entry, en.event_id, auth.uid(), en.status, en.status, 'Mandó su expediente a revisión');
  select o.user_id into org_user from public.ev_organizers o where o.id = ev.organizer_id;
  perform public.ev__notify(org_user, 'expediente_nuevo', 'Expediente listo para revisar',
    en.display_name || coalesce(' · 🐴 ' || en.horse_name, '') || ' · ' || c.name, '#/organizar/' || ev.id || '/inscritos/' || c.id, ev.id);
  perform public.ev__notify(en.user_id, 'expediente_enviado', 'Expediente enviado',
    ev.title || ': el organizador ya tiene tus documentos. Te avisamos aquí en cuanto lo revise.', '#/inscripcion/' || p_entry, ev.id);
end $$;

-- =====================================================================
-- 7) Organizador: pedir correcciones, aprobar (con folio) y horarios
-- =====================================================================
-- Pedir correcciones: marca los archivos que no sirven y regresa el expediente a quien inscribió
create or replace function public.ev_request_changes(p_entry uuid, p_note text, p_bad_docs uuid[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; t text; v_note text := nullif(btrim(left(p_note, 1000)), '');
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or not public.ev_can_manage_event(en.event_id) then raise exception 'Inscripción no encontrada'; end if;
  if en.review_status is null or en.review_status = 'aprobada' or en.status <> 'pendiente' then
    raise exception 'Esta inscripción no está esperando revisión';
  end if;
  if v_note is null and coalesce(array_length(p_bad_docs, 1), 0) = 0 then
    raise exception 'Escribe qué hay que corregir';
  end if;
  update public.ev_entry_docs set state = 'rechazado' where entry_id = p_entry and id = any(coalesce(p_bad_docs, '{}'));
  update public.ev_entry_docs set state = 'ok' where entry_id = p_entry and state = 'nuevo' and not (id = any(coalesce(p_bad_docs, '{}')));
  update public.ev_entries set review_status = 'corregir', review_note = v_note, updated_at = now() where id = p_entry;
  insert into public.ev_entry_log (entry_id, event_id, actor, from_status, to_status, note)
  values (p_entry, en.event_id, auth.uid(), en.status, en.status, 'Pidió correcciones' || coalesce(': ' || v_note, ''));
  select title into t from public.ev_events where id = en.event_id;
  perform public.ev__notify_entry(p_entry, 'expediente_corregir', 'Hay que corregir tu inscripción',
    t || coalesce(' · 🐴 ' || en.horse_name, '') || coalesce('. ' || v_note, '. Revisa los archivos marcados.'));
end $$;

-- Aprobar (o rechazar) una solicitud. Al aprobar: folio, pago marcado y aviso a quien inscribió y al dueño.
create or replace function public.ev_review_entry(p_entry uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; c public.ev_categories%rowtype; t text;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or not public.ev_can_manage_event(en.event_id) then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.status <> 'pendiente' then raise exception 'Esta solicitud ya fue atendida'; end if;
  select * into c from public.ev_categories where id = en.category_id;
  select title into t from public.ev_events where id = en.event_id;
  if p_approve then
    perform public.ev__set_status(p_entry, 'confirmada', coalesce(nullif(btrim(p_note), ''), 'Aprobada por el organizador'));
    update public.ev_entries
       set confirmed_at = now(),
           review_status = case when review_status is not null then 'aprobada' end,
           review_note = nullif(btrim(p_note), ''),
           payment_status = case when c.payment_mode = 'comprobante' then 'pagado' else payment_status end,
           paid_at = case when c.payment_mode = 'comprobante' then now() else paid_at end
     where id = p_entry;
    update public.ev_entry_docs set state = 'ok' where entry_id = p_entry and state = 'nuevo';
    perform public.ev__notify_entry(p_entry, 'aprobada', '¡Inscripción confirmada! Folio ' || public.ev_folio(en.seq),
      t || ' · ' || c.name || coalesce(' · 🐴 ' || en.horse_name, '') ||
      '. Ya estás dentro. Aquí te avisaremos cuando salgan los grupos y horarios.');
  else
    perform public.ev__set_status(p_entry, 'rechazada', coalesce(nullif(btrim(p_note), ''), 'Rechazada por el organizador'));
    perform public.ev__notify(en.user_id, 'rechazada', 'Tu solicitud no fue aprobada',
      t || coalesce('. Motivo: ' || nullif(btrim(p_note), ''), ''), '#/inscripcion/' || p_entry, en.event_id);
    perform public.ev__fill_slot(en.slot_id);
  end if;
end $$;

-- Asignar grupo, horario y orden de salida a un inscrito confirmado
create or replace function public.ev_set_draw(p_entry uuid, p_group text, p_time timestamptz, p_order integer default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; c public.ev_categories%rowtype; t text;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or not public.ev_can_manage_event(en.event_id) then raise exception 'Inscripción no encontrada'; end if;
  if en.status <> 'confirmada' then raise exception 'Solo se asigna horario a inscripciones confirmadas'; end if;
  update public.ev_entries
     set draw_group = nullif(btrim(left(p_group, 60)), ''), draw_time = p_time,
         draw_order = p_order, draw_note = nullif(btrim(left(p_note, 300)), ''), updated_at = now()
   where id = p_entry;
  select * into c from public.ev_categories where id = en.category_id;
  -- Si los horarios ya estaban publicados, avisar del cambio
  if c.schedule_published_at is not null
     and (en.draw_group is distinct from nullif(btrim(left(p_group, 60)), '') or en.draw_time is distinct from p_time
          or en.draw_order is distinct from p_order) then
    select title into t from public.ev_events where id = en.event_id;
    perform public.ev__notify_entry(p_entry, 'horario_cambio', 'Cambió tu grupo u horario',
      t || ' · ' || c.name || coalesce(' · 🐴 ' || en.horse_name, '') || '. Revisa tu nuevo horario.');
  end if;
end $$;

-- Publicar los grupos y horarios de un grupo (categoría) y avisar a todos los confirmados
create or replace function public.ev_publish_schedule(p_category uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare c public.ev_categories%rowtype; t text; r record; n integer := 0;
begin
  select * into c from public.ev_categories where id = p_category;
  if not found or not public.ev_can_manage_event(c.event_id) then raise exception 'Grupo no encontrado'; end if;
  if not exists (select 1 from public.ev_entries where category_id = p_category and status = 'confirmada'
                 and (draw_group is not null or draw_time is not null)) then
    raise exception 'Asigna el grupo o la hora de al menos un inscrito antes de publicar';
  end if;
  update public.ev_categories set schedule_published_at = now() where id = p_category;
  select title into t from public.ev_events where id = c.event_id;
  for r in select id, horse_name from public.ev_entries where category_id = p_category and status = 'confirmada' loop
    perform public.ev__notify_entry(r.id, 'horarios', 'Ya salieron los grupos y horarios',
      t || ' · ' || c.name || coalesce(' · 🐴 ' || r.horse_name, '') || '. Toca para ver tu grupo y hora.');
    n := n + 1;
  end loop;
  return n;
end $$;

-- =====================================================================
-- 8) Consultas para la app
-- =====================================================================
-- Mis inscripciones: las que hice yo y las de mis caballos que inscribió otra persona
-- (función nueva para no cambiar ev_my_entries, así eventos_mvp.sql se puede volver a correr)
create or replace function public.ev_my_inscriptions()
returns table(entry_id uuid, event_id uuid, event_title text, start_date date, end_date date, city text, state text,
              event_status text, category_name text, slot_name text, slot_id uuid, status text, wait_position integer,
              offer_expires_at timestamptz, requested_at timestamptz, horse_name text, poster_path text,
              review_status text, folio text, mine boolean, display_name text,
              draw_group text, draw_time timestamptz, draw_order integer)
language sql stable security definer set search_path = '' as $$
  select en.id, e.id, e.title, e.start_date, e.end_date, e.city, e.state, e.status, c.name, sl.name, sl.id, en.status,
         case when en.status = 'en_espera' then (
           select count(*)::int from public.ev_entries x
           where x.slot_id = en.slot_id and x.status = 'en_espera' and (x.requested_at, x.seq) <= (en.requested_at, en.seq)) end,
         en.offer_expires_at, en.requested_at, en.horse_name, e.poster_path,
         en.review_status, case when en.status = 'confirmada' then public.ev_folio(en.seq) end,
         en.user_id = (select auth.uid()), en.display_name,
         case when c.schedule_published_at is not null and en.status = 'confirmada' then en.draw_group end,
         case when c.schedule_published_at is not null and en.status = 'confirmada' then en.draw_time end,
         case when c.schedule_published_at is not null and en.status = 'confirmada' then en.draw_order end
  from public.ev_entries en
  join public.ev_events e on e.id = en.event_id
  join public.ev_categories c on c.id = en.category_id
  join public.ev_slots sl on sl.id = en.slot_id
  left join public.horses h on h.id = en.horse_id
  where en.user_id = (select auth.uid()) or h.owner_id = (select auth.uid())
  order by e.start_date desc, en.requested_at desc;
$$;

-- Una inscripción con todo su detalle (para quien inscribió, el dueño del caballo o el organizador)
create or replace function public.ev_entry_detail(p_entry uuid)
returns table(entry_id uuid, event_id uuid, event_title text, start_date date, end_date date, city text, state text,
              venue_name text, event_status text, poster_path text, contact_name text, contact_phone text,
              category_id uuid, category_name text, slot_name text, price numeric, currency text,
              doc_requirements jsonb, payment_mode text, payment_instructions text,
              status text, review_status text, review_note text, folio text, amount numeric, payment_status text,
              requested_at timestamptz, submitted_at timestamptz, confirmed_at timestamptz, paid_at timestamptz,
              display_name text, phone text, horse_id uuid, horse_name text, owner_name text, owner_phone text,
              horse_owner_name text, mine boolean, is_horse_owner boolean, editable boolean,
              schedule_published boolean, draw_group text, draw_time timestamptz, draw_order integer, draw_note text,
              wait_position integer, offer_expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select en.id, e.id, e.title, e.start_date, e.end_date, e.city, e.state, e.venue_name, e.status, e.poster_path,
         e.contact_name, e.contact_phone,
         c.id, c.name, sl.name, c.price, c.currency, c.doc_requirements, c.payment_mode, c.payment_instructions,
         en.status, en.review_status, en.review_note,
         case when en.status = 'confirmada' then public.ev_folio(en.seq) end, en.amount, en.payment_status,
         en.requested_at, en.submitted_at, en.confirmed_at, en.paid_at,
         en.display_name, en.phone, en.horse_id, en.horse_name, en.owner_name, en.owner_phone,
         case when h.owner_id is not null and h.owner_id <> en.user_id
              then coalesce(nullif(po.full_name, ''), 'Dueño en TrotApp') end,
         en.user_id = (select auth.uid()), coalesce(h.owner_id = (select auth.uid()), false), public.ev_entry_editable(en.id),
         c.schedule_published_at is not null,
         case when c.schedule_published_at is not null or public.ev_can_manage_event(e.id) then en.draw_group end,
         case when c.schedule_published_at is not null or public.ev_can_manage_event(e.id) then en.draw_time end,
         case when c.schedule_published_at is not null or public.ev_can_manage_event(e.id) then en.draw_order end,
         case when c.schedule_published_at is not null or public.ev_can_manage_event(e.id) then en.draw_note end,
         case when en.status = 'en_espera' then (
           select count(*)::int from public.ev_entries x
           where x.slot_id = en.slot_id and x.status = 'en_espera' and (x.requested_at, x.seq) <= (en.requested_at, en.seq)) end,
         en.offer_expires_at
  from public.ev_entries en
  join public.ev_events e on e.id = en.event_id
  join public.ev_categories c on c.id = en.category_id
  join public.ev_slots sl on sl.id = en.slot_id
  left join public.horses h on h.id = en.horse_id
  left join public.profiles po on po.id = h.owner_id
  where en.id = p_entry and public.ev_can_see_entry(en.id);
$$;

-- Rol de competencia público: solo de los grupos con horarios publicados (nombre, caballo, grupo, hora y orden)
create or replace function public.ev_public_schedule(p_event uuid)
returns table(category_id uuid, category_name text, draw_group text, draw_time timestamptz, draw_order integer,
              display_name text, horse_name text, team_members text, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, en.draw_group, en.draw_time, en.draw_order, en.display_name, en.horse_name, en.team_members,
         en.user_id = (select auth.uid())
  from public.ev_entries en
  join public.ev_categories c on c.id = en.category_id
  where en.event_id = p_event and public.ev_event_visible(p_event)
    and c.schedule_published_at is not null and en.status = 'confirmada'
  order by c.sort, c.name, en.draw_time nulls last, en.draw_group nulls last, en.draw_order nulls last, en.display_name;
$$;

-- =====================================================================
-- 9) Seguridad (RLS)
-- =====================================================================
-- El dueño del caballo también ve la inscripción y su historial
drop policy if exists "Ver inscripciones" on public.ev_entries;
create policy "Ver inscripciones" on public.ev_entries for select to authenticated
  using (user_id = (select auth.uid()) or public.ev_can_manage_event(event_id)
         or (horse_id is not null and public.is_horse_owner(horse_id)));
drop policy if exists "Ver historial" on public.ev_entry_log;
create policy "Ver historial" on public.ev_entry_log for select to authenticated
  using (public.ev_can_see_entry(entry_id));

alter table public.ev_entry_docs enable row level security;
drop policy if exists "Ver expediente" on public.ev_entry_docs;
create policy "Ver expediente" on public.ev_entry_docs for select to authenticated using (public.ev_can_see_entry(entry_id));
revoke all on public.ev_entry_docs from anon, authenticated;
grant select on public.ev_entry_docs to authenticated;

-- Columnas nuevas que el organizador puede escribir en sus grupos
grant insert (doc_requirements, payment_mode, payment_instructions) on public.ev_categories to authenticated;
grant update (doc_requirements, payment_mode, payment_instructions) on public.ev_categories to authenticated;

-- Funciones internas: nadie desde la app
revoke execute on function public.ev__needs_docs(uuid), public.ev__notify_entry(uuid, text, text, text),
  public.ev__category_docs(), public.ev__entry_defaults(), public.ev__notify_horse_owner()
  from public, anon, authenticated;
-- Consultas
revoke execute on function public.ev_folio(bigint), public.ev_public_schedule(uuid) from public;
grant execute on function public.ev_folio(bigint), public.ev_public_schedule(uuid) to anon, authenticated;
-- Con cuenta
revoke execute on function public.ev_can_see_entry(uuid), public.ev_entry_editable(uuid),
  public.ev_add_doc(uuid, text, text, text, text), public.ev_remove_doc(uuid), public.ev_set_entry_owner(uuid, text, text),
  public.ev_submit_entry(uuid), public.ev_request_changes(uuid, text, uuid[]), public.ev_set_draw(uuid, text, timestamptz, integer, text),
  public.ev_publish_schedule(uuid), public.ev_my_inscriptions(), public.ev_entry_detail(uuid)
  from public, anon;
grant execute on function public.ev_can_see_entry(uuid), public.ev_entry_editable(uuid),
  public.ev_add_doc(uuid, text, text, text, text), public.ev_remove_doc(uuid), public.ev_set_entry_owner(uuid, text, text),
  public.ev_submit_entry(uuid), public.ev_request_changes(uuid, text, uuid[]), public.ev_set_draw(uuid, text, timestamptz, integer, text),
  public.ev_publish_schedule(uuid), public.ev_my_inscriptions(), public.ev_entry_detail(uuid)
  to authenticated;

-- =====================================================================
-- 10) Carpeta privada para los expedientes: event-entry-docs/<evento>/<inscripción>/<archivo>  (máx. 10 MB; foto o PDF)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-entry-docs', 'event-entry-docs', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "Ver expedientes de eventos" on storage.objects;
create policy "Ver expedientes de eventos" on storage.objects for select to authenticated
  using (bucket_id = 'event-entry-docs' and public.ev_can_see_entry(((storage.foldername(name))[2])::uuid));
drop policy if exists "Subir expedientes de eventos" on storage.objects;
create policy "Subir expedientes de eventos" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-entry-docs' and public.ev_entry_editable(((storage.foldername(name))[2])::uuid)
              and exists (select 1 from public.ev_entries en where en.id = ((storage.foldername(name))[2])::uuid
                          and en.event_id = ((storage.foldername(name))[1])::uuid));
drop policy if exists "Borrar expedientes de eventos" on storage.objects;
create policy "Borrar expedientes de eventos" on storage.objects for delete to authenticated
  using (bucket_id = 'event-entry-docs' and public.ev_entry_editable(((storage.foldername(name))[2])::uuid));
