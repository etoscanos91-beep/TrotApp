-- TrotApp · Equipo, administradores, archivos, contactos y ranchos
-- 1) Nuevos papeles: dueño de pensión e hípico
-- 2) Teléfono (para WhatsApp directo) y permiso "puede administrar" en el equipo
-- 3) Rancho o pensión de cada caballo
-- 4) Archivos por caballo (recetas, radiografías, estudios…)
-- 5) Contactos: la gente que trabaja con mis caballos

-- ===== 1) Papeles =====
alter type public.member_role add value if not exists 'pension';
alter type public.member_role add value if not exists 'hipico';

-- ===== 2) Teléfono y administradores =====
alter table public.profiles add column if not exists phone text check (char_length(phone) <= 30);
alter table public.horse_members
  add column if not exists phone text check (char_length(phone) <= 30),
  add column if not exists can_manage boolean not null default false;
-- Quien ya era "Administrador" sigue administrando
update public.horse_members set can_manage = true where role = 'administrador';

-- ===== 3) Rancho o pensión =====
alter table public.horses add column if not exists place_name text check (char_length(place_name) <= 80);

-- ¿Puedo administrar este caballo? (dueño o alguien del equipo con permiso)
create or replace function public.can_manage_horse(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.owner_id = (select auth.uid()))
      or exists (select 1 from public.horse_members m where m.horse_id = hid and m.user_id = (select auth.uid()) and m.can_manage);
$$;
revoke execute on function public.can_manage_horse(uuid) from public, anon;
grant execute on function public.can_manage_horse(uuid) to authenticated;

-- Caballos: el dueño y los administradores editan la ficha (solo el dueño la borra)
drop policy if exists "Editar mis caballos" on public.horses;
create policy "Dueño o administradores editan" on public.horses for update to authenticated
  using (public.can_manage_horse(id)) with check (public.can_manage_horse(id));

-- Nadie cambia al dueño desde la app (solo pasa al aceptar la invitación de dueño)
-- Sin "security definer": así current_user es 'authenticated' cuando el cambio viene de la app
create or replace function public.protect_horse_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    if old.owner_id is distinct from (select auth.uid()) then
      new.creator_role := old.creator_role;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.protect_horse_fields() from public, anon, authenticated;
drop trigger if exists horses_protect on public.horses;
create trigger horses_protect before update on public.horses
  for each row execute function public.protect_horse_fields();

-- Equipo: dueño y administradores invitan, editan y quitan; cada quien puede salirse
drop policy if exists "Dueño ve equipo" on public.horse_members;
drop policy if exists "Dueño agrega equipo" on public.horse_members;
drop policy if exists "Dueño edita equipo" on public.horse_members;
drop policy if exists "Dueño quita equipo" on public.horse_members;
create policy "Ver equipo" on public.horse_members for select to authenticated
  using (public.can_manage_horse(horse_id) or user_id = (select auth.uid()));
create policy "Administran equipo: agregar" on public.horse_members for insert to authenticated
  with check (public.can_manage_horse(horse_id));
create policy "Administran equipo: editar" on public.horse_members for update to authenticated
  using (public.can_manage_horse(horse_id)) with check (public.can_manage_horse(horse_id));
create policy "Administran equipo: quitar" on public.horse_members for delete to authenticated
  using (
    public.is_horse_owner(horse_id)
    or user_id = (select auth.uid())
    or (public.can_manage_horse(horse_id) and not can_manage and not transfer_ownership)
  );

-- Solo el dueño decide quién administra y quién recibe el caballo
-- Sin "security definer": así current_user es 'authenticated' cuando el cambio viene de la app
create or replace function public.protect_member_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not public.is_horse_owner(new.horse_id) then
    if tg_op = 'INSERT' then
      new.can_manage := false;
      new.transfer_ownership := false;
    else
      new.can_manage := old.can_manage;
      new.transfer_ownership := old.transfer_ownership;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.protect_member_fields() from public, anon, authenticated;
drop trigger if exists horse_members_protect on public.horse_members;
create trigger horse_members_protect before insert or update on public.horse_members
  for each row execute function public.protect_member_fields();

grant insert (phone, can_manage) on public.horse_members to authenticated;
grant update (phone, can_manage) on public.horse_members to authenticated;

-- Fotos del caballo: también las cambian los administradores
drop policy if exists "Dueño sube fotos" on storage.objects;
drop policy if exists "Dueño reemplaza fotos" on storage.objects;
drop policy if exists "Dueño borra fotos" on storage.objects;
create policy "Administran fotos: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'horse-photos' and public.can_manage_horse(((storage.foldername(name))[1])::uuid));
create policy "Administran fotos: reemplazar" on storage.objects for update to authenticated
  using (bucket_id = 'horse-photos' and public.can_manage_horse(((storage.foldername(name))[1])::uuid));
create policy "Administran fotos: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'horse-photos' and public.can_manage_horse(((storage.foldername(name))[1])::uuid));

-- Equipo con teléfono y permiso de administrar
drop function if exists public.horse_team(uuid);
create function public.horse_team(hid uuid)
returns table(id uuid, role public.member_role, display_name text, accepted boolean, is_me boolean,
              transfer boolean, phone text, can_manage boolean, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.id, m.role, coalesce(nullif(p.full_name, ''), m.display_name), m.user_id is not null,
         m.user_id = auth.uid(), m.transfer_ownership, coalesce(nullif(p.phone, ''), m.phone), m.can_manage, m.user_id
  from public.horse_members m
  left join public.profiles p on p.id = m.user_id
  where m.horse_id = hid and public.can_access_horse(hid)
  order by m.transfer_ownership desc, m.can_manage desc, m.created_at;
$$;
revoke execute on function public.horse_team(uuid) from public, anon;
grant execute on function public.horse_team(uuid) to authenticated;

-- Al aceptar la invitación de dueño, quien registró el caballo queda como administrador
create or replace function public.accept_invite(token uuid, member_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.horse_members%rowtype; h public.horses%rowtype; uid uuid := auth.uid(); old_owner_name text;
begin
  if uid is null then raise exception 'Debes iniciar sesión'; end if;
  select * into m from public.horse_members where invite_token = token for update;
  if not found then raise exception 'Invitación no válida'; end if;
  select * into h from public.horses where id = m.horse_id for update;
  if h.owner_id = uid then raise exception 'Ya eres el dueño de este caballo'; end if;

  if m.transfer_ownership then
    select coalesce(nullif(p.full_name, ''), p.email) into old_owner_name from public.profiles p where p.id = h.owner_id;
    delete from public.horse_members where horse_id = h.id and user_id = uid;
    delete from public.horse_members where id = m.id;
    insert into public.horse_members (horse_id, role, display_name, user_id, accepted_at, can_manage)
    values (h.id, coalesce(h.creator_role, 'caballerango'), old_owner_name, h.owner_id, now(), true)
    on conflict do nothing;
    update public.horses set owner_id = uid,
      owner_name = coalesce(nullif(left(member_name, 100), ''), owner_name), creator_role = null
    where id = h.id;
    return h.id;
  end if;

  if m.user_id is not null and m.user_id <> uid then raise exception 'Esta invitación ya fue usada'; end if;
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

-- ===== 4) Archivos por caballo =====
create table if not exists public.horse_documents (
  id uuid primary key default gen_random_uuid(),
  horse_id uuid not null references public.horses(id) on delete cascade,
  kind text not null default 'otro' check (kind in ('receta', 'radiografia', 'estudio', 'foto', 'documento', 'otro')),
  title text not null check (char_length(title) between 1 and 120),
  notes text check (char_length(notes) <= 1000),
  doc_date date not null default current_date,
  file_path text not null check (char_length(file_path) <= 300),
  file_name text check (char_length(file_name) <= 200),
  mime_type text check (char_length(mime_type) <= 100),
  size_bytes integer,
  uploaded_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  uploaded_by_name text check (char_length(uploaded_by_name) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists horse_documents_horse_idx on public.horse_documents(horse_id, doc_date desc);
alter table public.horse_documents enable row level security;

create policy "Ver archivos" on public.horse_documents for select to authenticated
  using (public.can_access_horse(horse_id));
create policy "Equipo sube archivos" on public.horse_documents for insert to authenticated
  with check (public.can_access_horse(horse_id) and uploaded_by = (select auth.uid())
              and split_part(file_path, '/', 1) = horse_id::text);
create policy "Autor o administradores editan archivos" on public.horse_documents for update to authenticated
  using (uploaded_by = (select auth.uid()) or public.can_manage_horse(horse_id))
  with check (public.can_access_horse(horse_id));
create policy "Autor o administradores borran archivos" on public.horse_documents for delete to authenticated
  using (uploaded_by = (select auth.uid()) or public.can_manage_horse(horse_id));

revoke all on public.horse_documents from anon;
grant select, insert, delete on public.horse_documents to authenticated;
grant update (kind, title, notes, doc_date) on public.horse_documents to authenticated;

-- Carpeta privada: horse-docs/<id del caballo>/<archivo>  (máx. 15 MB; fotos y PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('horse-docs', 'horse-docs', false, 15728640,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;
create policy "Ver archivos de caballos accesibles" on storage.objects for select to authenticated
  using (bucket_id = 'horse-docs' and public.can_access_horse(((storage.foldername(name))[1])::uuid));
create policy "Equipo sube archivos de caballos" on storage.objects for insert to authenticated
  with check (bucket_id = 'horse-docs' and public.can_access_horse(((storage.foldername(name))[1])::uuid));
create policy "Autor o administradores borran archivos de caballos" on storage.objects for delete to authenticated
  using (bucket_id = 'horse-docs' and (owner_id = (select auth.uid())::text
         or public.can_manage_horse(((storage.foldername(name))[1])::uuid)));

-- ===== 5) Contactos =====
-- Una fila por persona y caballo: el equipo de mis caballos y los dueños de los caballos donde estoy
create or replace function public.my_contacts()
returns table(user_id uuid, member_id uuid, display_name text, role public.member_role, phone text,
              accepted boolean, is_owner boolean, can_manage boolean, horse_id uuid, horse_name text, place_name text)
language sql stable security definer set search_path = '' as $$
  with mine as (
    select h.* from public.horses h
    where h.owner_id = (select auth.uid())
       or exists (select 1 from public.horse_members x where x.horse_id = h.id and x.user_id = (select auth.uid()))
  )
  select m.user_id, m.id, coalesce(nullif(p.full_name, ''), m.display_name), m.role, coalesce(nullif(p.phone, ''), m.phone),
         m.user_id is not null, m.transfer_ownership, m.can_manage, h.id, h.name, h.place_name
  from mine h
  join public.horse_members m on m.horse_id = h.id
  left join public.profiles p on p.id = m.user_id
  where m.user_id is distinct from (select auth.uid())
  union all
  select h.owner_id, null, coalesce(nullif(p.full_name, ''), case when h.creator_role is null then h.owner_name end, p.email),
         coalesce(h.creator_role, 'dueno'), nullif(p.phone, ''), true, h.creator_role is null, true, h.id, h.name, h.place_name
  from mine h
  left join public.profiles p on p.id = h.owner_id
  where h.owner_id <> (select auth.uid());
$$;
revoke execute on function public.my_contacts() from public, anon;
grant execute on function public.my_contacts() to authenticated;

-- Agregar a alguien de mis contactos al equipo de otro caballo (sin mandar enlace)
create or replace function public.add_contact_to_horse(hid uuid, contact uuid, member_role public.member_role, manage boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid; contact_name text;
begin
  if not public.can_manage_horse(hid) then raise exception 'No puedes administrar el equipo de este caballo'; end if;
  if contact is null or contact = auth.uid() then raise exception 'Elige a otra persona'; end if;
  if exists (select 1 from public.horses h where h.id = hid and h.owner_id = contact) then
    raise exception 'Esa persona ya es la dueña de este caballo';
  end if;
  if exists (select 1 from public.horse_members m where m.horse_id = hid and m.user_id = contact) then
    raise exception 'Esa persona ya está en el equipo';
  end if;
  if not exists (select 1 from public.my_contacts() c where c.user_id = contact) then
    raise exception 'Solo puedes agregar a personas de tus contactos';
  end if;
  select coalesce(nullif(p.full_name, ''), p.email) into contact_name from public.profiles p where p.id = contact;
  insert into public.horse_members (horse_id, role, display_name, user_id, accepted_at, can_manage)
  values (hid, member_role, left(contact_name, 100), contact, now(), coalesce(manage, false) and public.is_horse_owner(hid))
  returning id into new_id;
  return new_id;
end $$;
revoke execute on function public.add_contact_to_horse(uuid, uuid, public.member_role, boolean) from public, anon;
grant execute on function public.add_contact_to_horse(uuid, uuid, public.member_role, boolean) to authenticated;
