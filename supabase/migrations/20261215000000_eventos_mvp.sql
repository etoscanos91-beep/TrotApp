-- TrotApp · Módulo de EVENTOS (etapa 1, MVP)
-- Solo AGREGA cosas nuevas: no modifica ninguna tabla de caballos.
-- Se puede volver a correr completo sin error.
--
-- Piezas:
--   ev_disciplines  catálogo de disciplinas (con plantilla de cupos)
--   ev_organizers   perfil público del organizador (lo apruebas tú)
--   ev_events       la convocatoria
--   ev_categories   grupos del evento (precio, apertura, cierre, aprobación…)
--   ev_slots        cupos o "lados" de cada grupo, cada uno con su lista de espera
--   ev_entries      inscripciones (solo se crean y cambian con funciones)
--   ev_entry_log    historial de cada cambio de estado
--   notifications   avisos dentro de la app
--
-- Estados de una inscripción:
--   confirmada · pendiente (espera aprobación, aparta lugar) · en_espera · ofrecida (lugar liberado, con plazo)
--   cancelada · rechazada · vencida (no respondió a tiempo) · retirada (la quitó el organizador)
-- Ocupan lugar: confirmada, pendiente y ofrecida.

-- =====================================================================
-- 1) Disciplinas
-- =====================================================================
create table if not exists public.ev_disciplines (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (char_length(name) between 1 and 80),
  icon text check (char_length(icon) <= 16),
  sort integer not null default 100,
  -- Plantilla sugerida al crear un grupo: tipo de inscripción y cupos
  -- {"entry_type":"individual","team_size":null,"slots":["Cabecero","Pialador"]}
  template jsonb not null default '{"entry_type":"individual","slots":["General"]}',
  active boolean not null default true
);

insert into public.ev_disciplines (id, name, icon, sort, template) values
  ('team_roping',   'Lazo por equipos (Team Roping)', '🪢', 10, '{"entry_type":"individual","slots":["Cabecero","Pialador"]}'),
  ('barriles',      'Carreras de barriles',           '🛢️', 20, '{"entry_type":"individual","slots":["General"]}'),
  ('team_penning',  'Team Penning',                   '🐄', 30, '{"entry_type":"equipo","team_size":3,"slots":["Equipos"]}'),
  ('rodeo',         'Rodeo',                          '🤠', 40, '{"entry_type":"individual","slots":["General"]}'),
  ('ranch_sorting', 'Ranch Sorting',                  '🐂', 50, '{"entry_type":"equipo","team_size":2,"slots":["Equipos"]}'),
  ('charreada',     'Charreada',                      '🇲🇽', 60, '{"entry_type":"equipo","slots":["Equipos"]}'),
  ('coleadero',     'Coleadero',                      '🐃', 70, '{"entry_type":"individual","slots":["General"]}'),
  ('salto',         'Salto ecuestre',                 '🏇', 80, '{"entry_type":"individual","slots":["General"]}'),
  ('reining',       'Reining',                        '🐎', 90, '{"entry_type":"individual","slots":["General"]}'),
  ('calas_charras', 'Calas y disciplinas charras',    '🎖️', 100, '{"entry_type":"individual","slots":["General"]}'),
  ('otro',          'Otros eventos ecuestres',        '🐴', 999, '{"entry_type":"individual","slots":["General"]}')
on conflict (id) do nothing;

-- =====================================================================
-- 2) Organizadores (un perfil por usuario; "approved" solo lo cambias tú desde Supabase)
-- =====================================================================
create table if not exists public.ev_organizers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  description text check (char_length(description) <= 1000),
  city text check (char_length(city) <= 80),
  state text check (char_length(state) <= 60),
  phone text check (char_length(phone) <= 30),
  email text check (char_length(email) <= 254),
  logo_path text check (char_length(logo_path) <= 300),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 3) Eventos (convocatorias)
-- =====================================================================
create table if not exists public.ev_events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.ev_organizers(id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  discipline_id text not null references public.ev_disciplines(id),
  title text not null check (char_length(title) between 3 and 120),
  description text check (char_length(description) <= 5000),
  poster_path text check (char_length(poster_path) <= 300),
  start_date date not null,
  end_date date not null,
  schedule text check (char_length(schedule) <= 300),            -- "Sábado 9:00 a 19:00, domingo 8:00…"
  venue_name text check (char_length(venue_name) <= 120),        -- "Lienzo charro El Pitayo"
  address text check (char_length(address) <= 300),
  city text not null check (char_length(city) between 2 and 80),
  state text not null check (char_length(state) between 2 and 60),
  region text check (char_length(region) <= 60),                 -- zona: "Bajío", "Norte"…
  lat numeric(9,6) check (lat between -90 and 90),
  lng numeric(9,6) check (lng between -180 and 180),
  contact_name text check (char_length(contact_name) <= 100),
  contact_phone text check (char_length(contact_phone) <= 30),
  contact_email text check (char_length(contact_email) <= 254),
  requirements text check (char_length(requirements) <= 3000),
  rules_path text check (char_length(rules_path) <= 300),        -- reglamento (PDF)
  rules_name text check (char_length(rules_name) <= 200),
  registration_closes_at timestamptz,                            -- fecha límite general (opcional)
  status text not null default 'borrador'
    check (status in ('borrador', 'publicado', 'pausado', 'cerrado', 'finalizado', 'cancelado')),
  cancel_reason text check (char_length(cancel_reason) <= 500),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists ev_events_list_idx on public.ev_events (status, start_date);
create index if not exists ev_events_organizer_idx on public.ev_events (organizer_id);
create index if not exists ev_events_discipline_idx on public.ev_events (discipline_id, start_date);

-- =====================================================================
-- 4) Categorías (grupos) y cupos (lados)
-- =====================================================================
create table if not exists public.ev_categories (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.ev_events(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  requirements text check (char_length(requirements) <= 2000),
  sort integer not null default 0,
  price numeric(10,2) not null default 0 check (price >= 0),
  currency text not null default 'MXN' check (currency in ('MXN', 'USD')),
  opens_at timestamptz,             -- vacío = abre al publicar
  closes_at timestamptz,            -- vacío = hasta el inicio del evento
  approval_mode text not null default 'automatica' check (approval_mode in ('automatica', 'manual')),
  offer_hours integer not null default 24 check (offer_hours between 1 and 168),
  entry_type text not null default 'individual' check (entry_type in ('individual', 'equipo')),
  team_size integer check (team_size between 2 and 20),
  allow_both_sides boolean not null default true,  -- ¿una persona puede entrar en dos cupos del mismo grupo?
  config jsonb not null default '{}',              -- reglas futuras (handicap, edad…) sin cambiar la lógica
  created_at timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index if not exists ev_categories_event_idx on public.ev_categories (event_id, sort);

create table if not exists public.ev_slots (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.ev_categories(id) on delete cascade,
  name text not null default 'General' check (char_length(name) between 1 and 60),
  capacity integer not null check (capacity between 1 and 10000),
  sort integer not null default 0
);
create index if not exists ev_slots_category_idx on public.ev_slots (category_id, sort);

-- =====================================================================
-- 5) Inscripciones e historial
-- =====================================================================
create table if not exists public.ev_entries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.ev_events(id) on delete cascade,
  category_id uuid not null references public.ev_categories(id) on delete restrict,
  slot_id uuid not null references public.ev_slots(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  phone text check (char_length(phone) <= 30),                    -- solo lo ve el organizador
  horse_id uuid references public.horses(id) on delete set null,
  horse_name text check (char_length(horse_name) <= 80),
  team_members text check (char_length(team_members) <= 500),
  notes text check (char_length(notes) <= 500),
  status text not null check (status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida',
                                         'cancelada', 'rechazada', 'vencida', 'retirada')),
  requested_at timestamptz not null default now(),   -- reloj de la base, nunca del celular
  seq bigint generated always as identity,           -- desempate si dos llegan en el mismo instante
  offer_expires_at timestamptz,
  payment_status text not null default 'no_aplica' check (payment_status in ('no_aplica', 'pendiente', 'pagado', 'reembolsado')),
  updated_at timestamptz not null default now()
);
-- Nadie tiene dos inscripciones activas en el mismo cupo
create unique index if not exists ev_entries_one_active
  on public.ev_entries (slot_id, user_id) where status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
create index if not exists ev_entries_queue_idx on public.ev_entries (slot_id, status, requested_at, seq);
create index if not exists ev_entries_user_idx on public.ev_entries (user_id, requested_at desc);
create index if not exists ev_entries_event_idx on public.ev_entries (event_id);
create index if not exists ev_entries_offers_idx on public.ev_entries (offer_expires_at) where status = 'ofrecida';

create table if not exists public.ev_entry_log (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.ev_entries(id) on delete cascade,
  event_id uuid not null references public.ev_events(id) on delete cascade,
  actor uuid,                         -- quién hizo el cambio (vacío = el sistema, por ejemplo un plazo vencido)
  from_status text,
  to_status text not null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists ev_entry_log_entry_idx on public.ev_entry_log (entry_id, id);
create index if not exists ev_entry_log_event_idx on public.ev_entry_log (event_id, id desc);

-- =====================================================================
-- 6) Avisos dentro de la app (sirven también para caballos más adelante)
-- =====================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  title text not null check (char_length(title) <= 160),
  body text check (char_length(body) <= 1000),
  link text check (char_length(link) <= 300),       -- ruta dentro de la app, por ejemplo #/evento/<id>
  event_id uuid references public.ev_events(id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- =====================================================================
-- 7) Funciones de apoyo
-- =====================================================================
-- ¿Soy el organizador de este evento?
create or replace function public.ev_can_manage_event(eid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_events e join public.ev_organizers o on o.id = e.organizer_id
                 where e.id = eid and o.user_id = (select auth.uid()));
$$;
-- ¿Este perfil de organizador es mío?
create or replace function public.ev_is_my_organizer(oid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_organizers o where o.id = oid and o.user_id = (select auth.uid()));
$$;
-- ¿El evento se puede ver? (publicado o ya no borrador, o soy el organizador)
create or replace function public.ev_event_visible(eid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ev_events e where e.id = eid and e.status <> 'borrador')
      or public.ev_can_manage_event(eid);
$$;

-- Crear un aviso (uso interno)
create or replace function public.ev__notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_event uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, link, event_id)
  values (p_user, p_kind, left(p_title, 160), left(p_body, 1000), p_link, p_event);
$$;

-- Avisar a todos los inscritos activos de un evento (uso interno)
create or replace function public.ev__notify_entrants(p_event uuid, p_kind text, p_title text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, link, event_id)
  select distinct en.user_id, p_kind, left(p_title, 160), left(p_body, 1000), '#/evento/' || p_event, p_event
  from public.ev_entries en
  where en.event_id = p_event and en.status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida');
$$;

-- Cambiar el estado de una inscripción dejando nota en el historial (uso interno)
-- p_system = true cuando el cambio lo hace el sistema (plazo vencido, lugar liberado), no una persona
create or replace function public.ev__set_status(p_entry uuid, p_status text, p_note text,
                                                 p_offer_until timestamptz default null, p_system boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('trot.ev_note', coalesce(p_note, ''), true);
  perform set_config('trot.ev_system', case when p_system then '1' else '' end, true);
  update public.ev_entries
     set status = p_status, offer_expires_at = p_offer_until, updated_at = now()
   where id = p_entry;
  perform set_config('trot.ev_note', '', true);
  perform set_config('trot.ev_system', '', true);
end $$;

-- Historial automático de cada cambio de estado
create or replace function public.ev__log_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.ev_entry_log (entry_id, event_id, actor, from_status, to_status, note)
    values (new.id, new.event_id,
            case when current_setting('trot.ev_system', true) = '1' then null else auth.uid() end, case when tg_op = 'UPDATE' then old.status end, new.status,
            nullif(current_setting('trot.ev_note', true), ''));
  end if;
  return new;
end $$;
drop trigger if exists ev_entries_log on public.ev_entries;
create trigger ev_entries_log after insert or update on public.ev_entries
  for each row execute function public.ev__log_entry();

-- Lugares ocupados de un cupo
create or replace function public.ev__occupied(p_slot uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.ev_entries
  where slot_id = p_slot and status in ('confirmada', 'pendiente', 'ofrecida');
$$;

-- Ofrecer los lugares libres de un cupo a la lista de espera, en orden estricto (uso interno).
-- Quien llama ya tiene bloqueado el cupo.
create or replace function public.ev__fill_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s record; nxt record; free integer;
begin
  select sl.capacity, c.offer_hours, c.name as cat_name, sl.name as slot_name, e.id as event_id, e.title, e.status as ev_status
    into s
    from public.ev_slots sl join public.ev_categories c on c.id = sl.category_id join public.ev_events e on e.id = c.event_id
   where sl.id = p_slot;
  if not found or s.ev_status in ('cancelado', 'finalizado') then return; end if;
  free := s.capacity - public.ev__occupied(p_slot);
  while free > 0 loop
    select id, user_id into nxt from public.ev_entries
     where slot_id = p_slot and status = 'en_espera'
     order by requested_at, seq
     limit 1 for update;
    exit when not found;
    perform public.ev__set_status(nxt.id, 'ofrecida', 'Se liberó un lugar', now() + make_interval(hours => s.offer_hours), true);
    perform public.ev__notify(nxt.user_id, 'lugar_liberado', '¡Se liberó un lugar para ti!',
      s.title || ' · ' || s.cat_name || ' (' || s.slot_name || '). Tienes ' || s.offer_hours || ' h para aceptarlo.',
      '#/mis-eventos', s.event_id);
    free := free - 1;
  end loop;
end $$;

-- Vencer las ofertas sin respuesta de un cupo y pasar el lugar al siguiente (uso interno).
create or replace function public.ev__expire_slot(p_slot uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; t text;
begin
  for r in select id, user_id, event_id from public.ev_entries
            where slot_id = p_slot and status = 'ofrecida' and offer_expires_at <= now()
            order by requested_at, seq for update
  loop
    perform public.ev__set_status(r.id, 'vencida', 'No respondió a tiempo', null, true);
    select title into t from public.ev_events where id = r.event_id;
    perform public.ev__notify(r.user_id, 'oferta_vencida', 'Venció el plazo para tu lugar',
      t || ': el lugar pasó a la siguiente persona en la lista de espera.', '#/mis-eventos', r.event_id);
  end loop;
  perform public.ev__fill_slot(p_slot);
end $$;

-- Bloquear grupo y cupo, siempre en ese orden para evitar bloqueos cruzados (uso interno)
create or replace function public.ev__lock(p_slot uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cat uuid;
begin
  select category_id into cat from public.ev_slots where id = p_slot;
  if not found then raise exception 'Ese cupo no existe'; end if;
  perform 1 from public.ev_categories where id = cat for update;
  perform 1 from public.ev_slots where id = p_slot for update;
  return cat;
end $$;

-- =====================================================================
-- 8) Funciones que usa la app
-- =====================================================================

-- Inscribirme a un cupo. Devuelve el estado con el que quedé y mi lugar en la espera.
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
  v_name text; v_horse text; v_status text; v_id uuid; v_pos integer; org_user uuid;
begin
  if uid is null then raise exception 'Debes iniciar sesión para inscribirte'; end if;
  perform public.ev__lock(p_slot);
  select * into sl from public.ev_slots where id = p_slot;
  select * into cat from public.ev_categories where id = sl.category_id;
  select * into ev from public.ev_events where id = cat.event_id;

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
             and x.status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida')) then
    raise exception 'Ya estás inscrito en este grupo';
  end if;
  if not cat.allow_both_sides and exists (select 1 from public.ev_entries x where x.category_id = cat.id and x.user_id = uid
             and x.status in ('confirmada', 'pendiente', 'en_espera', 'ofrecida')) then
    raise exception 'En este grupo solo puedes inscribirte en un lado';
  end if;
  if cat.entry_type = 'equipo' and coalesce(btrim(p_team_members), '') = '' then
    raise exception 'Escribe los nombres de tu equipo';
  end if;

  -- Caballo: uno de los míos (o al que tengo acceso) o solo el nombre
  v_horse := nullif(btrim(left(p_horse_name, 80)), '');
  if p_horse_id is not null then
    if not public.can_access_horse(p_horse_id) then raise exception 'No tienes acceso a ese caballo'; end if;
    select h.name into v_horse from public.horses h where h.id = p_horse_id;
  end if;

  select coalesce(nullif(btrim(left(p_display_name, 100)), ''), nullif(p.full_name, ''), split_part(p.email, '@', 1))
    into v_name from public.profiles p where p.id = uid;
  v_name := coalesce(v_name, 'Participante');

  -- Primero se vencen ofertas viejas para contar bien
  perform public.ev__expire_slot(p_slot);

  if public.ev__occupied(p_slot) < sl.capacity
     and not exists (select 1 from public.ev_entries x where x.slot_id = p_slot and x.status = 'en_espera') then
    v_status := case when cat.approval_mode = 'manual' then 'pendiente' else 'confirmada' end;
  else
    v_status := 'en_espera';
  end if;

  -- requested_at = hora exacta en que se atendió (después del bloqueo), así el orden coincide con quién llegó primero
  insert into public.ev_entries (event_id, category_id, slot_id, user_id, display_name, phone, horse_id, horse_name,
                                 team_members, notes, status, requested_at)
  values (ev.id, cat.id, p_slot, uid, v_name, nullif(btrim(left(p_phone, 30)), ''), p_horse_id, v_horse,
          nullif(btrim(left(p_team_members, 500)), ''), nullif(btrim(left(p_notes, 500)), ''), v_status, clock_timestamp())
  returning id into v_id;

  if v_status = 'en_espera' then
    select count(*)::int into v_pos from public.ev_entries x, public.ev_entries me
     where me.id = v_id and x.slot_id = p_slot and x.status = 'en_espera'
       and (x.requested_at, x.seq) <= (me.requested_at, me.seq);
  end if;

  perform public.ev__notify(uid, 'inscripcion',
    case v_status when 'confirmada' then 'Inscripción confirmada'
                  when 'pendiente' then 'Solicitud enviada'
                  else 'Estás en la lista de espera' end,
    ev.title || ' · ' || cat.name || ' (' || sl.name || ')' ||
    case v_status when 'pendiente' then '. El organizador debe aprobarla.'
                  when 'en_espera' then '. Tu lugar en la espera: ' || v_pos || '.'
                  else '.' end,
    '#/mis-eventos', ev.id);

  if v_status = 'pendiente' then
    select o.user_id into org_user from public.ev_organizers o where o.id = ev.organizer_id;
    perform public.ev__notify(org_user, 'solicitud_nueva', 'Nueva solicitud por aprobar',
      v_name || ' · ' || cat.name || ' (' || sl.name || ')', '#/organizar/' || ev.id, ev.id);
  end if;

  return query select v_id, v_status, v_pos;
end $$;

-- Cancelar mi inscripción (o rechazar un lugar ofrecido). El lugar pasa al primero de la espera.
create or replace function public.ev_cancel(p_entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; ev public.ev_events%rowtype;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or en.user_id is distinct from auth.uid() then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.status not in ('confirmada', 'pendiente', 'en_espera', 'ofrecida') then
    raise exception 'Esta inscripción ya no está activa';
  end if;
  select * into ev from public.ev_events where id = en.event_id;
  if (now() at time zone 'America/Mexico_City')::date > ev.end_date then
    raise exception 'El evento ya terminó';
  end if;
  perform public.ev__set_status(p_entry, 'cancelada',
    case when en.status = 'ofrecida' then 'Rechazó el lugar ofrecido' else 'Canceló el participante' end);
  perform public.ev__fill_slot(en.slot_id);
end $$;

-- Aceptar un lugar ofrecido
create or replace function public.ev_accept_offer(p_entry uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; cat public.ev_categories%rowtype; v_status text; org_user uuid; t text;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or en.user_id is distinct from auth.uid() then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  perform public.ev__expire_slot(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.status = 'vencida' then raise exception 'El plazo para aceptar este lugar ya venció'; end if;
  if en.status <> 'ofrecida' then raise exception 'Este lugar ya no está disponible'; end if;
  select * into cat from public.ev_categories where id = en.category_id;
  v_status := case when cat.approval_mode = 'manual' then 'pendiente' else 'confirmada' end;
  perform public.ev__set_status(p_entry, v_status, 'Aceptó el lugar ofrecido');
  select o.user_id, e.title into org_user, t from public.ev_events e join public.ev_organizers o on o.id = e.organizer_id where e.id = en.event_id;
  perform public.ev__notify(org_user, 'lugar_aceptado', 'Lugar aceptado de la lista de espera',
    en.display_name || ' · ' || cat.name, '#/organizar/' || en.event_id, en.event_id);
  return v_status;
end $$;

-- Organizador: aprobar o rechazar una solicitud pendiente
create or replace function public.ev_review_entry(p_entry uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; t text;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or not public.ev_can_manage_event(en.event_id) then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.status <> 'pendiente' then raise exception 'Esta solicitud ya fue atendida'; end if;
  select title into t from public.ev_events where id = en.event_id;
  if p_approve then
    perform public.ev__set_status(p_entry, 'confirmada', coalesce(nullif(btrim(p_note), ''), 'Aprobada por el organizador'));
    perform public.ev__notify(en.user_id, 'aprobada', 'Tu inscripción fue aprobada', t, '#/mis-eventos', en.event_id);
  else
    perform public.ev__set_status(p_entry, 'rechazada', coalesce(nullif(btrim(p_note), ''), 'Rechazada por el organizador'));
    perform public.ev__notify(en.user_id, 'rechazada', 'Tu solicitud no fue aprobada',
      t || coalesce('. Motivo: ' || nullif(btrim(p_note), ''), ''), '#/mis-eventos', en.event_id);
    perform public.ev__fill_slot(en.slot_id);
  end if;
end $$;

-- Organizador: quitar a alguien (confirmado, pendiente, en espera u ofrecido). No puede moverlo de lugar.
create or replace function public.ev_remove_entry(p_entry uuid, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare en public.ev_entries%rowtype; t text;
begin
  select * into en from public.ev_entries where id = p_entry;
  if not found or not public.ev_can_manage_event(en.event_id) then raise exception 'Inscripción no encontrada'; end if;
  perform public.ev__lock(en.slot_id);
  select * into en from public.ev_entries where id = p_entry;
  if en.status not in ('confirmada', 'pendiente', 'en_espera', 'ofrecida') then
    raise exception 'Esta inscripción ya no está activa';
  end if;
  select title into t from public.ev_events where id = en.event_id;
  perform public.ev__set_status(p_entry, 'retirada', coalesce(nullif(btrim(p_note), ''), 'Retirada por el organizador'));
  perform public.ev__notify(en.user_id, 'retirada', 'El organizador retiró tu inscripción',
    t || coalesce('. Motivo: ' || nullif(btrim(p_note), ''), ''), '#/mis-eventos', en.event_id);
  perform public.ev__fill_slot(en.slot_id);
end $$;

-- Vencer ofertas sin respuesta de un evento (la ficha lo llama al abrirse)
create or replace function public.ev_expire_offers(p_event uuid)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if p_event is null then return 0; end if;
  return public.ev__expire_all(p_event);
end $$;

-- Vencer ofertas de un evento o de todos (la tarea automática de pg_cron lo llama sin evento)
create or replace function public.ev__expire_all(p_event uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare s uuid; n integer := 0;
begin
  for s in select distinct slot_id from public.ev_entries
            where status = 'ofrecida' and offer_expires_at <= now() and (p_event is null or event_id = p_event)
  loop
    perform public.ev__lock(s);
    perform public.ev__expire_slot(s);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Cupos de un evento: capacidad, ocupados y en espera (público)
create or replace function public.ev_slot_counts(p_event uuid)
returns table(slot_id uuid, category_id uuid, capacity integer, occupied integer, confirmed integer, waiting integer)
language sql stable security definer set search_path = '' as $$
  select sl.id, sl.category_id, sl.capacity,
         count(en.id) filter (where en.status in ('confirmada', 'pendiente', 'ofrecida'))::int,
         count(en.id) filter (where en.status = 'confirmada')::int,
         count(en.id) filter (where en.status = 'en_espera')::int
  from public.ev_slots sl
  join public.ev_categories c on c.id = sl.category_id
  left join public.ev_entries en on en.slot_id = sl.id
  where c.event_id = p_event and public.ev_event_visible(p_event)
  group by sl.id, sl.category_id, sl.capacity;
$$;

-- Lista pública de inscritos y lista de espera (solo nombre, caballo, estado y lugar; nunca teléfono ni correo)
create or replace function public.ev_public_entries(p_event uuid)
returns table(slot_id uuid, display_name text, horse_name text, team_members text, status text, wait_position integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select en.slot_id, en.display_name, en.horse_name, en.team_members, en.status,
         case when en.status = 'en_espera'
              then (row_number() over (partition by en.slot_id, (en.status = 'en_espera') order by en.requested_at, en.seq))::int end,
         en.user_id = auth.uid()
  from public.ev_entries en
  where en.event_id = p_event and public.ev_event_visible(p_event)
    and en.status in ('confirmada', 'pendiente', 'ofrecida', 'en_espera')
  order by en.slot_id, (en.status = 'en_espera'), en.requested_at, en.seq;
$$;

-- Mis inscripciones con mi lugar en la espera
create or replace function public.ev_my_entries()
returns table(entry_id uuid, event_id uuid, event_title text, start_date date, end_date date, city text, state text,
              event_status text, category_name text, slot_name text, slot_id uuid, status text, wait_position integer,
              offer_expires_at timestamptz, requested_at timestamptz, horse_name text, poster_path text)
language sql stable security definer set search_path = '' as $$
  select en.id, e.id, e.title, e.start_date, e.end_date, e.city, e.state, e.status, c.name, sl.name, sl.id, en.status,
         case when en.status = 'en_espera' then (
           select count(*)::int from public.ev_entries x
           where x.slot_id = en.slot_id and x.status = 'en_espera' and (x.requested_at, x.seq) <= (en.requested_at, en.seq)) end,
         en.offer_expires_at, en.requested_at, en.horse_name, e.poster_path
  from public.ev_entries en
  join public.ev_events e on e.id = en.event_id
  join public.ev_categories c on c.id = en.category_id
  join public.ev_slots sl on sl.id = en.slot_id
  where en.user_id = auth.uid()
  order by e.start_date desc, en.requested_at desc;
$$;

-- =====================================================================
-- 9) Reglas automáticas (triggers)
-- =====================================================================
-- Organizador: nadie se aprueba solo ni cambia de usuario
-- (sin "security definer": así current_user es 'authenticated' cuando el cambio viene de la app)
create or replace function public.ev__protect_organizer()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.approved := false;
      new.user_id := auth.uid();
    else
      new.approved := old.approved;
      new.user_id := old.user_id;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ev_organizers_protect on public.ev_organizers;
create trigger ev_organizers_protect before insert or update on public.ev_organizers
  for each row execute function public.ev__protect_organizer();

-- Eventos: campos protegidos, estados válidos y avisos a inscritos cuando algo importante cambia
create or replace function public.ev__event_rules()
returns trigger language plpgsql set search_path = '' as $$
declare ok boolean;
begin
  if tg_op = 'INSERT' then
    if current_user = 'authenticated' then
      new.created_by := auth.uid();
      new.published_at := null;
      if new.status <> 'borrador' then new.status := 'borrador'; end if;
    end if;
    new.created_at := now(); new.updated_at := now();
    return new;
  end if;

  new.updated_at := now();
  if current_user = 'authenticated' then
    new.organizer_id := old.organizer_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.published_at := old.published_at;
  end if;

  if new.status is distinct from old.status then
    if old.status in ('cancelado', 'finalizado') then
      raise exception 'Un evento cancelado o finalizado ya no puede cambiar de estado';
    end if;
    if new.status = 'borrador' and old.status <> 'borrador' then
      raise exception 'Un evento publicado no puede volver a borrador. Puedes pausarlo o cancelarlo';
    end if;
    if new.status = 'publicado' then
      select o.approved into ok from public.ev_organizers o where o.id = new.organizer_id;
      if not coalesce(ok, false) then
        raise exception 'Tu perfil de organizador aún no está aprobado. Te avisaremos en cuanto lo esté';
      end if;
      if not exists (select 1 from public.ev_categories c join public.ev_slots s on s.category_id = c.id where c.event_id = new.id) then
        raise exception 'Agrega al menos un grupo con su cupo antes de publicar';
      end if;
      new.published_at := coalesce(old.published_at, now());
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ev_events_rules on public.ev_events;
create trigger ev_events_rules before insert or update on public.ev_events
  for each row execute function public.ev__event_rules();

create or replace function public.ev__event_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelado' and old.status <> 'cancelado' then
    perform public.ev__notify_entrants(new.id, 'evento_cancelado', 'Evento cancelado: ' || new.title,
      coalesce(nullif(new.cancel_reason, ''), 'El organizador canceló el evento.'));
  elsif new.status = 'pausado' and old.status = 'publicado' then
    perform public.ev__notify_entrants(new.id, 'inscripciones_pausadas', 'Inscripciones pausadas: ' || new.title,
      'Tu inscripción se conserva. Te avisaremos si hay cambios.');
  end if;
  if old.status <> 'borrador' and new.status not in ('cancelado', 'finalizado') then
    if new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date
       or new.schedule is distinct from old.schedule then
      perform public.ev__notify_entrants(new.id, 'cambio_fecha', 'Cambió la fecha u horario: ' || new.title,
        'Revisa los nuevos datos en la ficha del evento.');
    end if;
    if new.venue_name is distinct from old.venue_name or new.address is distinct from old.address
       or new.city is distinct from old.city or new.lat is distinct from old.lat or new.lng is distinct from old.lng then
      perform public.ev__notify_entrants(new.id, 'cambio_lugar', 'Cambió la ubicación: ' || new.title,
        'Revisa la nueva ubicación en la ficha del evento.');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists ev_events_notify on public.ev_events;
create trigger ev_events_notify after update on public.ev_events
  for each row execute function public.ev__event_notify();

-- Cupos: no bajar por debajo de los ocupados; si se suben, ofrecer los lugares nuevos a la espera
create or replace function public.ev__slot_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
declare occ integer;
begin
  new.category_id := old.category_id;
  if new.capacity < old.capacity then
    occ := public.ev__occupied(old.id);
    if new.capacity < occ then
      raise exception 'Ya hay % lugares ocupados en "%". El cupo no puede ser menor', occ, old.name;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ev_slots_rules on public.ev_slots;
create trigger ev_slots_rules before update on public.ev_slots
  for each row execute function public.ev__slot_rules();

create or replace function public.ev__slot_fill_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.capacity > old.capacity then perform public.ev__fill_slot(new.id); end if;
  return null;
end $$;
drop trigger if exists ev_slots_fill on public.ev_slots;
create trigger ev_slots_fill after update on public.ev_slots
  for each row execute function public.ev__slot_fill_after();

-- Grupos: no se cambian de evento
create or replace function public.ev__category_rules()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.event_id := old.event_id;
  return new;
end $$;
drop trigger if exists ev_categories_rules on public.ev_categories;
create trigger ev_categories_rules before update on public.ev_categories
  for each row execute function public.ev__category_rules();

-- =====================================================================
-- 10) Seguridad (RLS)
-- =====================================================================
alter table public.ev_disciplines enable row level security;
alter table public.ev_organizers enable row level security;
alter table public.ev_events enable row level security;
alter table public.ev_categories enable row level security;
alter table public.ev_slots enable row level security;
alter table public.ev_entries enable row level security;
alter table public.ev_entry_log enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "Todos ven disciplinas" on public.ev_disciplines;
create policy "Todos ven disciplinas" on public.ev_disciplines for select to anon, authenticated using (active);

drop policy if exists "Ver organizadores" on public.ev_organizers;
create policy "Ver organizadores" on public.ev_organizers for select to anon, authenticated
  using (approved or user_id = (select auth.uid()));
drop policy if exists "Crear mi perfil de organizador" on public.ev_organizers;
create policy "Crear mi perfil de organizador" on public.ev_organizers for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "Editar mi perfil de organizador" on public.ev_organizers;
create policy "Editar mi perfil de organizador" on public.ev_organizers for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Ver eventos" on public.ev_events;
create policy "Ver eventos" on public.ev_events for select to anon, authenticated
  using (status <> 'borrador' or public.ev_is_my_organizer(organizer_id));
drop policy if exists "Organizador crea eventos" on public.ev_events;
create policy "Organizador crea eventos" on public.ev_events for insert to authenticated
  with check (public.ev_is_my_organizer(organizer_id));
drop policy if exists "Organizador edita eventos" on public.ev_events;
create policy "Organizador edita eventos" on public.ev_events for update to authenticated
  using (public.ev_is_my_organizer(organizer_id)) with check (public.ev_is_my_organizer(organizer_id));
drop policy if exists "Organizador borra borradores" on public.ev_events;
create policy "Organizador borra borradores" on public.ev_events for delete to authenticated
  using (public.ev_is_my_organizer(organizer_id) and status = 'borrador');

drop policy if exists "Ver grupos" on public.ev_categories;
create policy "Ver grupos" on public.ev_categories for select to anon, authenticated using (public.ev_event_visible(event_id));
drop policy if exists "Organizador crea grupos" on public.ev_categories;
create policy "Organizador crea grupos" on public.ev_categories for insert to authenticated with check (public.ev_can_manage_event(event_id));
drop policy if exists "Organizador edita grupos" on public.ev_categories;
create policy "Organizador edita grupos" on public.ev_categories for update to authenticated
  using (public.ev_can_manage_event(event_id)) with check (public.ev_can_manage_event(event_id));
drop policy if exists "Organizador borra grupos" on public.ev_categories;
create policy "Organizador borra grupos" on public.ev_categories for delete to authenticated using (public.ev_can_manage_event(event_id));

create or replace function public.ev_slot_event(p_category uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select event_id from public.ev_categories where id = p_category;
$$;
drop policy if exists "Ver cupos" on public.ev_slots;
create policy "Ver cupos" on public.ev_slots for select to anon, authenticated using (public.ev_event_visible(public.ev_slot_event(category_id)));
drop policy if exists "Organizador crea cupos" on public.ev_slots;
create policy "Organizador crea cupos" on public.ev_slots for insert to authenticated with check (public.ev_can_manage_event(public.ev_slot_event(category_id)));
drop policy if exists "Organizador edita cupos" on public.ev_slots;
create policy "Organizador edita cupos" on public.ev_slots for update to authenticated
  using (public.ev_can_manage_event(public.ev_slot_event(category_id))) with check (public.ev_can_manage_event(public.ev_slot_event(category_id)));
drop policy if exists "Organizador borra cupos" on public.ev_slots;
create policy "Organizador borra cupos" on public.ev_slots for delete to authenticated using (public.ev_can_manage_event(public.ev_slot_event(category_id)));

-- Inscripciones: cada quien ve las suyas, el organizador todas las de su evento. Nadie escribe directo.
drop policy if exists "Ver inscripciones" on public.ev_entries;
create policy "Ver inscripciones" on public.ev_entries for select to authenticated
  using (user_id = (select auth.uid()) or public.ev_can_manage_event(event_id));
drop policy if exists "Ver historial" on public.ev_entry_log;
create policy "Ver historial" on public.ev_entry_log for select to authenticated
  using (public.ev_can_manage_event(event_id)
         or exists (select 1 from public.ev_entries en where en.id = entry_id and en.user_id = (select auth.uid())));

drop policy if exists "Ver mis avisos" on public.notifications;
create policy "Ver mis avisos" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Marcar mis avisos" on public.notifications;
create policy "Marcar mis avisos" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Borrar mis avisos" on public.notifications;
create policy "Borrar mis avisos" on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- =====================================================================
-- 11) Permisos por columna y por función
-- =====================================================================
revoke all on public.ev_disciplines, public.ev_organizers, public.ev_events, public.ev_categories, public.ev_slots,
              public.ev_entries, public.ev_entry_log, public.notifications from anon, authenticated;

grant select on public.ev_disciplines, public.ev_organizers, public.ev_events, public.ev_categories, public.ev_slots to anon, authenticated;
grant select on public.ev_entries, public.ev_entry_log, public.notifications to authenticated;

grant insert (name, description, city, state, phone, email, logo_path) on public.ev_organizers to authenticated;
grant update (name, description, city, state, phone, email, logo_path) on public.ev_organizers to authenticated;

grant insert (organizer_id, discipline_id, title, description, poster_path, start_date, end_date, schedule, venue_name, address,
              city, state, region, lat, lng, contact_name, contact_phone, contact_email, requirements, rules_path, rules_name,
              registration_closes_at) on public.ev_events to authenticated;
grant update (discipline_id, title, description, poster_path, start_date, end_date, schedule, venue_name, address,
              city, state, region, lat, lng, contact_name, contact_phone, contact_email, requirements, rules_path, rules_name,
              registration_closes_at, status, cancel_reason) on public.ev_events to authenticated;
grant delete on public.ev_events to authenticated;

grant insert (event_id, name, requirements, sort, price, currency, opens_at, closes_at, approval_mode, offer_hours,
              entry_type, team_size, allow_both_sides, config) on public.ev_categories to authenticated;
grant update (name, requirements, sort, price, currency, opens_at, closes_at, approval_mode, offer_hours,
              entry_type, team_size, allow_both_sides, config) on public.ev_categories to authenticated;
grant delete on public.ev_categories to authenticated;

grant insert (category_id, name, capacity, sort) on public.ev_slots to authenticated;
grant update (name, capacity, sort) on public.ev_slots to authenticated;
grant delete on public.ev_slots to authenticated;

grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;

-- Funciones internas: nadie desde la app
revoke execute on function public.ev__notify(uuid, text, text, text, text, uuid), public.ev__notify_entrants(uuid, text, text, text),
  public.ev__set_status(uuid, text, text, timestamptz, boolean), public.ev__log_entry(), public.ev__occupied(uuid),
  public.ev__fill_slot(uuid), public.ev__expire_slot(uuid), public.ev__lock(uuid), public.ev__expire_all(uuid),
  public.ev__protect_organizer(), public.ev__event_rules(), public.ev__event_notify(), public.ev__slot_rules(),
  public.ev__slot_fill_after(), public.ev__category_rules()
  from public, anon, authenticated;

-- Funciones de consulta: también sin cuenta
revoke execute on function public.ev_can_manage_event(uuid), public.ev_is_my_organizer(uuid), public.ev_event_visible(uuid),
  public.ev_slot_event(uuid), public.ev_slot_counts(uuid), public.ev_public_entries(uuid), public.ev_expire_offers(uuid)
  from public;
grant execute on function public.ev_can_manage_event(uuid), public.ev_is_my_organizer(uuid), public.ev_event_visible(uuid),
  public.ev_slot_event(uuid), public.ev_slot_counts(uuid), public.ev_public_entries(uuid), public.ev_expire_offers(uuid)
  to anon, authenticated;

-- Funciones de inscripción: solo con cuenta
revoke execute on function public.ev_register(uuid, text, text, uuid, text, text, text), public.ev_cancel(uuid),
  public.ev_accept_offer(uuid), public.ev_review_entry(uuid, boolean, text), public.ev_remove_entry(uuid, text),
  public.ev_my_entries() from public, anon;
grant execute on function public.ev_register(uuid, text, text, uuid, text, text, text), public.ev_cancel(uuid),
  public.ev_accept_offer(uuid), public.ev_review_entry(uuid, boolean, text), public.ev_remove_entry(uuid, text),
  public.ev_my_entries() to authenticated;

-- =====================================================================
-- 12) Carpeta pública para carteles, logos y reglamentos: event-media/<id del organizador>/<archivo>
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-media', 'event-media', true, 15728640,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "Organizador sube archivos de eventos" on storage.objects;
create policy "Organizador sube archivos de eventos" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-media' and public.ev_is_my_organizer(((storage.foldername(name))[1])::uuid));
drop policy if exists "Organizador reemplaza archivos de eventos" on storage.objects;
create policy "Organizador reemplaza archivos de eventos" on storage.objects for update to authenticated
  using (bucket_id = 'event-media' and public.ev_is_my_organizer(((storage.foldername(name))[1])::uuid));
drop policy if exists "Organizador borra archivos de eventos" on storage.objects;
create policy "Organizador borra archivos de eventos" on storage.objects for delete to authenticated
  using (bucket_id = 'event-media' and public.ev_is_my_organizer(((storage.foldername(name))[1])::uuid));

-- =====================================================================
-- 13) Tarea automática: vencer ofertas sin respuesta cada 5 minutos (pg_cron)
-- Si pg_cron no se puede activar, no pasa nada grave: la ficha del evento también revisa al abrirse.
-- =====================================================================
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('ev-expire-offers', '*/5 * * * *', 'select public.ev__expire_all()');
exception when others then
  raise notice 'pg_cron no disponible (%). Actívalo en Database > Extensions y vuelve a correr este bloque.', sqlerrm;
end $$;
