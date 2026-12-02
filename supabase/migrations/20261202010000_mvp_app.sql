-- TrotApp MVP: esquema final (equivalente a las migraciones aplicadas en Supabase:
-- mvp_core_schema, invites_by_link, revoke_handle_new_user, fix_horses_select_policy)

-- ===== Tipos =====
create type public.horse_sex as enum ('semental', 'castrado', 'yegua');
create type public.member_role as enum ('dueno', 'veterinario', 'herrero', 'caballerango', 'entrenador');
create type public.event_type as enum ('veterinaria', 'herraje', 'vacuna', 'desparasitacion', 'reproduccion', 'entrenamiento', 'otro');
create type public.repro_status as enum ('vacia', 'en_celo', 'servida', 'cargada', 'parida');

-- ===== Perfiles (se crean solos al registrarse) =====
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text check (char_length(full_name) <= 100),
  created_at timestamptz not null default now()
);
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), left(coalesce(new.raw_user_meta_data->>'full_name', ''), 100));
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== Caballos =====
create table public.horses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  breed text check (char_length(breed) <= 80),
  color text check (char_length(color) <= 60),
  birth_date date,
  sex public.horse_sex,
  is_registered boolean not null default false,
  registration_number text check (char_length(registration_number) <= 60),
  microchip text check (char_length(microchip) <= 40),
  sire text check (char_length(sire) <= 80),
  dam text check (char_length(dam) <= 80),
  sire_sire text check (char_length(sire_sire) <= 80),
  sire_dam text check (char_length(sire_dam) <= 80),
  dam_sire text check (char_length(dam_sire) <= 80),
  dam_dam text check (char_length(dam_dam) <= 80),
  markings text check (char_length(markings) <= 500),
  photo_path text check (char_length(photo_path) <= 300),
  created_at timestamptz not null default now()
);
create index horses_owner_idx on public.horses(owner_id);

-- ===== Equipo por caballo (invitación con enlace único) =====
create table public.horse_members (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  role public.member_role not null,
  display_name text check (char_length(display_name) <= 100),
  user_id uuid references auth.users(id) on delete cascade,
  invite_token uuid not null default gen_random_uuid(),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index horse_members_token_unique on public.horse_members(invite_token);
create unique index horse_members_user_unique on public.horse_members(horse_id, user_id) where user_id is not null;
create index horse_members_user_idx on public.horse_members(user_id);

-- ===== Bitácora =====
create table public.horse_events (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  type public.event_type not null,
  event_date date not null default current_date,
  title text check (char_length(title) <= 120),
  findings text check (char_length(findings) <= 2000),
  treatment text check (char_length(treatment) <= 2000),
  next_date date,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_by_name text check (char_length(created_by_name) <= 100),
  created_at timestamptz not null default now()
);
create index horse_events_horse_idx on public.horse_events(horse_id, event_date desc);

-- ===== Reproducción (una fila por yegua) =====
create table public.reproduction (
  horse_id uuid primary key references public.horses(id) on delete cascade,
  status public.repro_status not null default 'vacia',
  last_heat_date date,
  next_service_date date,
  service_date date,
  stallion text check (char_length(stallion) <= 80),
  confirmed_date date,
  notes text check (char_length(notes) <= 1000),
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ===== Funciones de acceso =====
create or replace function public.is_horse_owner(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.owner_id = (select auth.uid()));
$$;
create or replace function public.can_access_horse(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.owner_id = (select auth.uid()))
      or exists (select 1 from public.horse_members m where m.horse_id = hid and m.user_id = (select auth.uid()));
$$;

create or replace function public.accept_invite(token uuid, member_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.horse_members%rowtype; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Debes iniciar sesión'; end if;
  select * into m from public.horse_members where invite_token = token for update;
  if not found then raise exception 'Invitación no válida'; end if;
  if m.user_id is not null and m.user_id <> uid then raise exception 'Esta invitación ya fue usada'; end if;
  if exists (select 1 from public.horses h where h.id = m.horse_id and h.owner_id = uid) then
    raise exception 'Ya eres el dueño de este caballo';
  end if;
  if exists (select 1 from public.horse_members x where x.horse_id = m.horse_id and x.user_id = uid and x.id <> m.id) then
    delete from public.horse_members where id = m.id;
    return m.horse_id;
  end if;
  update public.horse_members
     set user_id = uid, accepted_at = coalesce(accepted_at, now()),
         display_name = coalesce(nullif(left(member_name, 100), ''), display_name)
   where id = m.id;
  return m.horse_id;
end $$;

create or replace function public.invite_info(token uuid)
returns table(horse_name text, role public.member_role, used boolean)
language sql stable security definer set search_path = '' as $$
  select h.name, m.role, (m.user_id is not null and m.user_id <> auth.uid())
  from public.horse_members m join public.horses h on h.id = m.horse_id
  where m.invite_token = token;
$$;

create or replace function public.horse_team(hid uuid)
returns table(id uuid, role public.member_role, display_name text, accepted boolean, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.role, m.display_name, m.user_id is not null, m.user_id = auth.uid()
  from public.horse_members m
  where m.horse_id = hid and public.can_access_horse(hid)
  order by m.created_at;
$$;

revoke execute on function public.is_horse_owner(uuid), public.can_access_horse(uuid), public.accept_invite(uuid, text),
  public.invite_info(uuid), public.horse_team(uuid) from public, anon;
grant execute on function public.is_horse_owner(uuid), public.can_access_horse(uuid), public.accept_invite(uuid, text),
  public.invite_info(uuid), public.horse_team(uuid) to authenticated;

-- ===== RLS =====
alter table public.profiles enable row level security;
alter table public.horses enable row level security;
alter table public.horse_members enable row level security;
alter table public.horse_events enable row level security;
alter table public.reproduction enable row level security;

create policy "Ver mi perfil" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "Editar mi perfil" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Ver caballos accesibles" on public.horses for select to authenticated using (owner_id = (select auth.uid()) or public.can_access_horse(id));
create policy "Crear mis caballos" on public.horses for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Editar mis caballos" on public.horses for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Borrar mis caballos" on public.horses for delete to authenticated using (owner_id = (select auth.uid()));

create policy "Dueño ve equipo" on public.horse_members for select to authenticated using (public.is_horse_owner(horse_id) or user_id = (select auth.uid()));
create policy "Dueño agrega equipo" on public.horse_members for insert to authenticated with check (public.is_horse_owner(horse_id));
create policy "Dueño edita equipo" on public.horse_members for update to authenticated using (public.is_horse_owner(horse_id)) with check (public.is_horse_owner(horse_id));
create policy "Dueño quita equipo" on public.horse_members for delete to authenticated using (public.is_horse_owner(horse_id));

create policy "Ver bitácora" on public.horse_events for select to authenticated using (public.can_access_horse(horse_id));
create policy "Equipo registra" on public.horse_events for insert to authenticated with check (public.can_access_horse(horse_id) and created_by = (select auth.uid()));
create policy "Autor edita" on public.horse_events for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()) and public.can_access_horse(horse_id));
create policy "Autor o dueño borra" on public.horse_events for delete to authenticated using (created_by = (select auth.uid()) or public.is_horse_owner(horse_id));

create policy "Ver reproducción" on public.reproduction for select to authenticated using (public.can_access_horse(horse_id));
create policy "Equipo crea reproducción" on public.reproduction for insert to authenticated with check (public.can_access_horse(horse_id));
create policy "Equipo edita reproducción" on public.reproduction for update to authenticated using (public.can_access_horse(horse_id)) with check (public.can_access_horse(horse_id));

-- ===== Permisos =====
revoke all on public.profiles, public.horses, public.horse_members, public.horse_events, public.reproduction from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.horses, public.horse_events to authenticated;
grant select, delete on public.horse_members to authenticated;
grant insert (horse_id, role, display_name) on public.horse_members to authenticated;
grant update (role, display_name) on public.horse_members to authenticated;
grant select, insert, update on public.reproduction to authenticated;

-- ===== Fotos (bucket privado; carpeta = id del caballo) =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('horse-photos', 'horse-photos', false, 5242880, array['image/jpeg','image/png','image/webp']);
create policy "Ver fotos de caballos accesibles" on storage.objects for select to authenticated
  using (bucket_id = 'horse-photos' and public.can_access_horse(((storage.foldername(name))[1])::uuid));
create policy "Dueño sube fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'horse-photos' and public.is_horse_owner(((storage.foldername(name))[1])::uuid));
create policy "Dueño reemplaza fotos" on storage.objects for update to authenticated
  using (bucket_id = 'horse-photos' and public.is_horse_owner(((storage.foldername(name))[1])::uuid));
create policy "Dueño borra fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'horse-photos' and public.is_horse_owner(((storage.foldername(name))[1])::uuid));
