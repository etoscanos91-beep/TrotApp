-- TrotApp · Pensiones: alimentación de cada caballo y personal de la pensión
-- 1) Pensiones (stables): las crea quien la administra; tiene un código para que el personal pida entrar
-- 2) Personal (stable_staff): el trabajador pide entrar, el administrador aprueba, rechaza o da de baja
-- 3) Caballos en una pensión (horses.stable_id): solo se cambia con la función set_horse_stable
-- 4) Dieta por caballo (horse_diets): la captura el administrador; él decide si el dueño del caballo la ve
-- 5) Entregas de alimento y "se acabó" (feed_logs) con foto de evidencia (carpeta privada feed-photos)
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261217000000_pension_alimentacion_deshacer.sql

-- ===== 1) Pensiones =====
create table if not exists public.stables (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  admin_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Código corto para que un trabajador pida entrar (ej. 7K2QXP)
  join_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  created_at timestamptz not null default now()
);
create index if not exists stables_admin_idx on public.stables(admin_id);

-- ===== 2) Personal =====
create table if not exists public.stable_staff (
  id uuid primary key default gen_random_uuid(),
  stable_id uuid not null references public.stables(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 100),
  phone text check (char_length(phone) <= 30),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobado')),
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (stable_id, user_id)
);
create index if not exists stable_staff_user_idx on public.stable_staff(user_id);

-- ===== 3) Caballo en una pensión =====
alter table public.horses add column if not exists stable_id uuid references public.stables(id) on delete set null;
create index if not exists horses_stable_idx on public.horses(stable_id);

-- ===== 4) Dieta =====
create table if not exists public.horse_diets (
  horse_id uuid primary key references public.horses(id) on delete cascade,
  morning text check (char_length(morning) <= 500),
  midday text check (char_length(midday) <= 500),
  evening text check (char_length(evening) <= 500),
  supplements text check (char_length(supplements) <= 500),
  notes text check (char_length(notes) <= 1000),
  owner_can_see boolean not null default true,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_by_name text check (char_length(updated_by_name) <= 100),
  updated_at timestamptz not null default now()
);

-- ===== 5) Entregas de alimento y avisos de "se acabó" =====
create table if not exists public.feed_logs (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  kind text not null default 'entrega' check (kind in ('entrega', 'agotado')),
  log_date date not null default current_date,
  item text not null check (char_length(item) between 1 and 120),
  quantity text check (char_length(quantity) <= 60),
  notes text check (char_length(notes) <= 1000),
  photo_path text check (char_length(photo_path) <= 300),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_by_name text check (char_length(created_by_name) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists feed_logs_horse_idx on public.feed_logs(horse_id, log_date desc);

-- ===== Funciones de acceso =====
-- ¿Administro esta pensión?
create or replace function public.is_stable_admin(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.stables s where s.id = sid and s.admin_id = (select auth.uid()));
$$;
-- ¿Trabajo en esta pensión? (solo personal aprobado)
create or replace function public.is_stable_staff(sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.stable_staff t where t.stable_id = sid and t.user_id = (select auth.uid()) and t.status = 'aprobado');
$$;
-- ¿Quién edita la dieta? Si el caballo está en una pensión: su administrador.
-- Si no está en ninguna pensión: el dueño o quien administra el caballo.
create or replace function public.can_edit_diet(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case when h.stable_id is not null then public.is_stable_admin(h.stable_id) else public.can_manage_horse(hid) end
  from public.horses h where h.id = hid;
$$;
-- ¿Quién ve la alimentación (dieta y entregas)?
--   * quien la edita y el personal aprobado de la pensión
--   * el equipo del caballo; el dueño solo si la pensión lo permite (owner_can_see)
create or replace function public.can_see_feed(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.can_edit_diet(hid), false)
      or exists (select 1 from public.horses h where h.id = hid and h.stable_id is not null and public.is_stable_staff(h.stable_id))
      or (public.can_access_horse(hid) and (
            not public.is_horse_owner(hid)
            or exists (select 1 from public.horses h where h.id = hid and h.stable_id is null)
            or coalesce((select d.owner_can_see from public.horse_diets d where d.horse_id = hid), true)));
$$;
-- ¿Quién registra entregas? Quien edita la dieta, el personal de la pensión y,
-- si el caballo no está en una pensión, su equipo.
create or replace function public.can_log_feed(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.can_edit_diet(hid), false)
      or exists (select 1 from public.horses h where h.id = hid and (
            (h.stable_id is not null and public.is_stable_staff(h.stable_id))
            or (h.stable_id is null and public.can_access_horse(hid))));
$$;
revoke execute on function public.is_stable_admin(uuid), public.is_stable_staff(uuid), public.can_edit_diet(uuid),
  public.can_see_feed(uuid), public.can_log_feed(uuid) from public, anon;
grant execute on function public.is_stable_admin(uuid), public.is_stable_staff(uuid), public.can_edit_diet(uuid),
  public.can_see_feed(uuid), public.can_log_feed(uuid) to authenticated;

-- ===== Reglas (RLS) =====
alter table public.stables enable row level security;
alter table public.stable_staff enable row level security;
alter table public.horse_diets enable row level security;
alter table public.feed_logs enable row level security;

-- Pensiones: las ve su administrador y quien trabaja ahí o pidió entrar
drop policy if exists "Ver mis pensiones" on public.stables;
create policy "Ver mis pensiones" on public.stables for select to authenticated
  using (admin_id = (select auth.uid())
         or exists (select 1 from public.stable_staff t where t.stable_id = stables.id and t.user_id = (select auth.uid())));
drop policy if exists "Crear pensión" on public.stables;
create policy "Crear pensión" on public.stables for insert to authenticated with check (admin_id = (select auth.uid()));
drop policy if exists "Administrador edita pensión" on public.stables;
create policy "Administrador edita pensión" on public.stables for update to authenticated
  using (admin_id = (select auth.uid())) with check (admin_id = (select auth.uid()));
drop policy if exists "Administrador borra pensión" on public.stables;
create policy "Administrador borra pensión" on public.stables for delete to authenticated using (admin_id = (select auth.uid()));

-- Personal: el administrador ve a todos; cada quien se ve a sí mismo.
-- Para pedir entrar y aprobar se usan funciones (request_stable_join, approve_stable_staff).
-- Borrar = rechazar, dar de baja o salirse.
drop policy if exists "Ver personal" on public.stable_staff;
create policy "Ver personal" on public.stable_staff for select to authenticated
  using (user_id = (select auth.uid()) or public.is_stable_admin(stable_id));
drop policy if exists "Rechazar, dar de baja o salirse" on public.stable_staff;
create policy "Rechazar, dar de baja o salirse" on public.stable_staff for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_stable_admin(stable_id));

-- Dieta
drop policy if exists "Ver dieta" on public.horse_diets;
create policy "Ver dieta" on public.horse_diets for select to authenticated using (public.can_see_feed(horse_id));
drop policy if exists "Capturar dieta" on public.horse_diets;
create policy "Capturar dieta" on public.horse_diets for insert to authenticated with check (public.can_edit_diet(horse_id));
drop policy if exists "Editar dieta" on public.horse_diets;
create policy "Editar dieta" on public.horse_diets for update to authenticated
  using (public.can_edit_diet(horse_id)) with check (public.can_edit_diet(horse_id));
drop policy if exists "Borrar dieta" on public.horse_diets;
create policy "Borrar dieta" on public.horse_diets for delete to authenticated using (public.can_edit_diet(horse_id));

-- Entregas
drop policy if exists "Ver entregas" on public.feed_logs;
create policy "Ver entregas" on public.feed_logs for select to authenticated using (public.can_see_feed(horse_id));
drop policy if exists "Registrar entregas" on public.feed_logs;
create policy "Registrar entregas" on public.feed_logs for insert to authenticated
  with check (public.can_log_feed(horse_id) and created_by = (select auth.uid())
              and (photo_path is null or split_part(photo_path, '/', 1) = horse_id::text));
drop policy if exists "Autor o administrador borran entregas" on public.feed_logs;
create policy "Autor o administrador borran entregas" on public.feed_logs for delete to authenticated
  using (created_by = (select auth.uid()) or public.can_edit_diet(horse_id));

-- ===== Permisos por columna =====
revoke all on public.stables, public.stable_staff, public.horse_diets, public.feed_logs from anon;
grant select, insert, delete on public.stables to authenticated;
grant update (name) on public.stables to authenticated;
grant select, delete on public.stable_staff to authenticated;
grant select, insert, update, delete on public.horse_diets to authenticated;
grant select, insert, delete on public.feed_logs to authenticated;

-- El administrador de la pensión no se puede cambiar desde la app
create or replace function public.protect_stable_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.admin_id := old.admin_id;
    new.join_code := old.join_code;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
revoke execute on function public.protect_stable_fields() from public, anon, authenticated;
drop trigger if exists stables_protect on public.stables;
create trigger stables_protect before update on public.stables
  for each row execute function public.protect_stable_fields();

-- La pensión de un caballo solo se cambia con set_horse_stable (nadie la escribe directo desde la app)
-- Sin "security definer": así current_user es 'authenticated' cuando el cambio viene de la app
create or replace function public.protect_horse_stable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then new.stable_id := null; else new.stable_id := old.stable_id; end if;
  end if;
  return new;
end $$;
revoke execute on function public.protect_horse_stable() from public, anon, authenticated;
drop trigger if exists horses_protect_stable on public.horses;
create trigger horses_protect_stable before insert or update on public.horses
  for each row execute function public.protect_horse_stable();

-- Quién capturó la dieta lo pone la base, no la app
create or replace function public.stamp_diet()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.updated_by := (select auth.uid());
    new.updated_at := now();
  end if;
  return new;
end $$;
revoke execute on function public.stamp_diet() from public, anon, authenticated;
drop trigger if exists horse_diets_stamp on public.horse_diets;
create trigger horse_diets_stamp before insert or update on public.horse_diets
  for each row execute function public.stamp_diet();

-- ===== Funciones que usa la app =====
-- Ver el nombre de una pensión con su código (antes de pedir entrar)
create or replace function public.stable_by_code(code text)
returns table(id uuid, name text, admin_name text, my_status text, i_am_admin boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, coalesce(nullif(p.full_name, ''), 'el administrador'),
         (select t.status from public.stable_staff t where t.stable_id = s.id and t.user_id = (select auth.uid())),
         s.admin_id = (select auth.uid())
  from public.stables s left join public.profiles p on p.id = s.admin_id
  where s.join_code = upper(trim(code)) and (select auth.uid()) is not null;
$$;

-- Pedir entrar a una pensión con su código
create or replace function public.request_stable_join(code text, member_name text default null, member_phone text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.stables%rowtype; uid uuid := auth.uid(); new_id uuid;
begin
  if uid is null then raise exception 'Debes iniciar sesión'; end if;
  select * into s from public.stables where join_code = upper(trim(code));
  if not found then raise exception 'No encontramos una pensión con ese código'; end if;
  if s.admin_id = uid then raise exception 'Tú administras esta pensión'; end if;
  select id into new_id from public.stable_staff where stable_id = s.id and user_id = uid;
  if new_id is not null then return s.id; end if; -- ya lo había pedido
  insert into public.stable_staff (stable_id, user_id, display_name, phone)
  values (s.id, uid, left(nullif(trim(member_name), ''), 100), left(nullif(trim(member_phone), ''), 30));
  return s.id;
end $$;

-- El administrador aprueba a alguien (rechazar o dar de baja = borrar la fila)
create or replace function public.approve_stable_staff(staff_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.stable_staff%rowtype;
begin
  select * into t from public.stable_staff where id = staff_id for update;
  if not found or not public.is_stable_admin(t.stable_id) then raise exception 'Solo el administrador de la pensión puede aprobar'; end if;
  update public.stable_staff set status = 'aprobado', approved_at = coalesce(approved_at, now()) where id = staff_id;
end $$;

-- Cambiar el código (si se compartió con alguien que no debía)
create or replace function public.new_stable_code(sid uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
begin
  if not public.is_stable_admin(sid) then raise exception 'Solo el administrador de la pensión puede cambiar el código'; end if;
  update public.stables set join_code = c where id = sid;
  return c;
end $$;

-- Meter o sacar un caballo de una pensión
--   Meter: el administrador de la pensión, si además administra el caballo.
--   Sacar (sid = null): el dueño del caballo, quien lo administra o el administrador de la pensión.
create or replace function public.set_horse_stable(hid uuid, sid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare h public.horses%rowtype; s public.stables%rowtype;
begin
  select * into h from public.horses where id = hid for update;
  if not found then raise exception 'Caballo no encontrado'; end if;
  if sid is null then
    if not (public.can_manage_horse(hid) or (h.stable_id is not null and public.is_stable_admin(h.stable_id))) then
      raise exception 'No puedes sacar a este caballo de la pensión';
    end if;
    update public.horses set stable_id = null where id = hid;
    return;
  end if;
  select * into s from public.stables where id = sid;
  if not found or s.admin_id <> auth.uid() then raise exception 'Solo el administrador de la pensión puede agregar caballos'; end if;
  if not public.can_manage_horse(hid) then raise exception 'Solo puedes agregar caballos que administras'; end if;
  update public.horses set stable_id = sid, place_name = s.name where id = hid;
end $$;

-- Mis pensiones: las que administro y donde trabajo o pedí entrar
create or replace function public.my_stables()
returns table(id uuid, name text, is_admin boolean, status text, join_code text, horses integer, pending integer, admin_name text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.admin_id = (select auth.uid()),
         case when s.admin_id = (select auth.uid()) then 'administrador' else t.status end,
         case when s.admin_id = (select auth.uid()) then s.join_code end,
         case when s.admin_id = (select auth.uid()) or t.status = 'aprobado'
              then (select count(*)::int from public.horses h where h.stable_id = s.id) else 0 end,
         case when s.admin_id = (select auth.uid())
              then (select count(*)::int from public.stable_staff x where x.stable_id = s.id and x.status = 'pendiente') else 0 end,
         coalesce(nullif(p.full_name, ''), 'Administrador')
  from public.stables s
  left join public.stable_staff t on t.stable_id = s.id and t.user_id = (select auth.uid())
  left join public.profiles p on p.id = s.admin_id
  where s.admin_id = (select auth.uid()) or t.id is not null
  order by s.name;
$$;

-- Tablero de la pensión: cada caballo con su dieta (lo ven el administrador y el personal aprobado)
create or replace function public.stable_board(sid uuid)
returns table(horse_id uuid, name text, photo_path text, owner_name text, morning text, midday text, evening text,
              supplements text, notes text, owner_can_see boolean, diet_updated_at timestamptz,
              last_kind text, last_item text, last_date date)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name, h.photo_path, h.owner_name, d.morning, d.midday, d.evening, d.supplements, d.notes,
         coalesce(d.owner_can_see, true), d.updated_at, l.kind, l.item, l.log_date
  from public.horses h
  left join public.horse_diets d on d.horse_id = h.id
  left join lateral (select f.kind, f.item, f.log_date from public.feed_logs f where f.horse_id = h.id
                     order by f.log_date desc, f.created_at desc limit 1) l on true
  where h.stable_id = sid and (public.is_stable_admin(sid) or public.is_stable_staff(sid))
  order by h.name;
$$;

-- Alimentación de un caballo: qué puedo hacer y (para quien edita) el WhatsApp del dueño para avisarle
create or replace function public.horse_feed_info(hid uuid)
returns table(horse_id uuid, name text, photo_path text, stable_id uuid, stable_name text, owner_name text,
              can_see boolean, can_edit boolean, can_log boolean, i_am_owner boolean, owner_phone text)
language sql stable security definer set search_path = '' as $$
  select h.id, h.name, h.photo_path, h.stable_id, s.name, h.owner_name,
         public.can_see_feed(h.id), coalesce(public.can_edit_diet(h.id), false), public.can_log_feed(h.id),
         h.owner_id = (select auth.uid()) and h.creator_role is null,
         case when coalesce(public.can_edit_diet(h.id), false) then coalesce(
           (select nullif(m.phone, '') from public.horse_members m where m.horse_id = h.id and m.transfer_ownership and m.user_id is null limit 1),
           (select nullif(p.phone, '') from public.profiles p where p.id = h.owner_id and h.owner_id <> (select auth.uid()))) end
  from public.horses h left join public.stables s on s.id = h.stable_id
  where h.id = hid and public.can_see_feed(h.id);
$$;

revoke execute on function public.stable_by_code(text), public.request_stable_join(text, text, text), public.approve_stable_staff(uuid),
  public.new_stable_code(uuid), public.set_horse_stable(uuid, uuid), public.my_stables(), public.stable_board(uuid),
  public.horse_feed_info(uuid) from public, anon;
grant execute on function public.stable_by_code(text), public.request_stable_join(text, text, text), public.approve_stable_staff(uuid),
  public.new_stable_code(uuid), public.set_horse_stable(uuid, uuid), public.my_stables(), public.stable_board(uuid),
  public.horse_feed_info(uuid) to authenticated;

-- ===== Fotos =====
-- El personal de la pensión ve la foto de cada caballo (para reconocerlo)
drop policy if exists "Personal de la pensión ve fotos de caballos" on storage.objects;
create policy "Personal de la pensión ve fotos de caballos" on storage.objects for select to authenticated
  using (bucket_id = 'horse-photos' and exists (
    select 1 from public.horses h
    where h.id = ((storage.foldername(name))[1])::uuid and h.stable_id is not null
      and (public.is_stable_admin(h.stable_id) or public.is_stable_staff(h.stable_id))));

-- Evidencia de alimento: feed-photos/<id del caballo>/<foto>  (máx. 8 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feed-photos', 'feed-photos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;
drop policy if exists "Ver evidencia de alimento" on storage.objects;
create policy "Ver evidencia de alimento" on storage.objects for select to authenticated
  using (bucket_id = 'feed-photos' and public.can_see_feed(((storage.foldername(name))[1])::uuid));
drop policy if exists "Subir evidencia de alimento" on storage.objects;
create policy "Subir evidencia de alimento" on storage.objects for insert to authenticated
  with check (bucket_id = 'feed-photos' and public.can_log_feed(((storage.foldername(name))[1])::uuid));
drop policy if exists "Borrar evidencia de alimento" on storage.objects;
create policy "Borrar evidencia de alimento" on storage.objects for delete to authenticated
  using (bucket_id = 'feed-photos' and (owner_id = (select auth.uid())::text
         or public.can_edit_diet(((storage.foldername(name))[1])::uuid)));
