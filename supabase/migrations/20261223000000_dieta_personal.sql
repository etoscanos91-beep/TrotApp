-- TrotApp · El personal de la pensión (caballerango) puede cambiar la dieta
-- A veces el dueño del caballo le da la indicación directo al caballerango. Así él la anota
-- y el administrador de la pensión se entera de todo:
--   * staff_update_diet(): el personal aprobado cambia mañana, mediodía, tarde, suplementos e indicaciones,
--     y escribe quién lo pidió o por qué (ej. "Lo pidió el dueño"). No puede ocultar la dieta al dueño.
--   * diet_changes: historial de cada cambio a la dieta (quién, cuándo, antes y después, motivo).
--     Lo ven el administrador de la pensión, su personal y quien puede editar la dieta.
--   * Cada cambio que no hace el administrador le llega como aviso 🔔 al administrador de la pensión.
-- Usa is_horse_stable_member (20261219000000_foto_encuadre.sql) y notifications (20261215000000_eventos_mvp.sql).
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261223000000_dieta_personal_deshacer.sql

-- ===== Historial de cambios a la dieta =====
create table if not exists public.diet_changes (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  stable_id uuid references public.stables(id) on delete set null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_by_name text check (char_length(changed_by_name) <= 100),
  reason text check (char_length(reason) <= 300),
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists diet_changes_horse_idx on public.diet_changes(horse_id, created_at desc);

alter table public.diet_changes enable row level security;
drop policy if exists "Ver historial de dieta" on public.diet_changes;
create policy "Ver historial de dieta" on public.diet_changes for select to authenticated
  using (coalesce(public.can_edit_diet(horse_id), false) or public.is_horse_stable_member(horse_id));
-- Nadie escribe directo: lo llena la base de datos con cada cambio
revoke all on public.diet_changes from anon, authenticated;
grant select on public.diet_changes to authenticated;

-- ===== Cada cambio a la dieta queda en el historial (y avisa al administrador) =====
-- "security definer" para poder escribir en el historial y en los avisos aunque quien cambia sea el personal
create or replace function public.log_diet_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  f text[] := array['morning', 'midday', 'evening', 'supplements', 'notes'];
  b jsonb; a jsonb; who uuid := auth.uid(); who_name text; h public.horses%rowtype; s public.stables%rowtype;
  why text := nullif(current_setting('trotapp.diet_reason', true), '');
begin
  a := jsonb_build_object('morning', new.morning, 'midday', new.midday, 'evening', new.evening,
                          'supplements', new.supplements, 'notes', new.notes);
  if tg_op = 'UPDATE' then
    b := jsonb_build_object('morning', old.morning, 'midday', old.midday, 'evening', old.evening,
                            'supplements', old.supplements, 'notes', old.notes);
    if a = b then return new; end if; -- solo cambió "el dueño la ve": no es un cambio de dieta
  end if;
  select * into h from public.horses where id = new.horse_id;
  select coalesce(nullif(p.full_name, ''), new.updated_by_name, 'Alguien') into who_name
    from (select 1) x left join public.profiles p on p.id = who;
  insert into public.diet_changes (horse_id, stable_id, changed_by, changed_by_name, reason, before, after)
  values (new.horse_id, h.stable_id, who, left(who_name, 100), left(why, 300), b, a);
  -- Aviso al administrador de la pensión si el cambio lo hizo alguien más
  if h.stable_id is not null then
    select * into s from public.stables where id = h.stable_id;
    if found and s.admin_id is distinct from who then
      insert into public.notifications (user_id, kind, title, body, link)
      values (s.admin_id, 'dieta_cambiada',
              left(who_name || ' cambió la dieta de ' || h.name, 160),
              left(coalesce('Motivo: ' || why, 'Sin motivo escrito') || '. Toca para ver qué cambió.', 1000),
              '#/pension/' || h.stable_id || '/caballo/' || h.id);
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.log_diet_change() from public, anon, authenticated;
drop trigger if exists horse_diets_log on public.horse_diets;
create trigger horse_diets_log after insert or update on public.horse_diets
  for each row execute function public.log_diet_change();

-- ===== El personal cambia la dieta =====
-- Solo personal aprobado (o el administrador) de la pensión donde vive el caballo.
-- No toca "el dueño puede ver la alimentación": eso lo decide el administrador.
create or replace function public.staff_update_diet(hid uuid, p_morning text, p_midday text, p_evening text,
                                                    p_supplements text, p_notes text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); my_name text;
begin
  if uid is null then raise exception 'Debes iniciar sesión'; end if;
  if not public.is_horse_stable_member(hid) then
    raise exception 'Solo el personal de la pensión donde vive este caballo puede cambiar su dieta';
  end if;
  select coalesce(nullif(full_name, ''), 'Personal de la pensión') into my_name from public.profiles where id = uid;
  perform set_config('trotapp.diet_reason', coalesce(left(trim(p_reason), 300), ''), true);
  insert into public.horse_diets (horse_id, morning, midday, evening, supplements, notes, updated_by, updated_by_name, updated_at)
  values (hid, left(nullif(trim(p_morning), ''), 500), left(nullif(trim(p_midday), ''), 500), left(nullif(trim(p_evening), ''), 500),
          left(nullif(trim(p_supplements), ''), 500), left(nullif(trim(p_notes), ''), 1000), uid, left(my_name, 100), now())
  on conflict (horse_id) do update set
    morning = excluded.morning, midday = excluded.midday, evening = excluded.evening,
    supplements = excluded.supplements, notes = excluded.notes,
    updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name, updated_at = now();
  perform set_config('trotapp.diet_reason', '', true);
end $$;
revoke execute on function public.staff_update_diet(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.staff_update_diet(uuid, text, text, text, text, text, text) to authenticated;
