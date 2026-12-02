-- Agregar un caballo de otra persona y transferírselo cuando acepte la invitación
alter table public.horses
  add column owner_name text check (char_length(owner_name) <= 100),
  add column creator_role public.member_role;

alter table public.horse_members add column transfer_ownership boolean not null default false;
create unique index horse_members_one_transfer on public.horse_members(horse_id) where transfer_ownership;
grant insert (transfer_ownership) on public.horse_members to authenticated;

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
    insert into public.horse_members (horse_id, role, display_name, user_id, accepted_at)
    values (h.id, coalesce(h.creator_role, 'caballerango'), old_owner_name, h.owner_id, now())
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

drop function public.invite_info(uuid);
create function public.invite_info(token uuid)
returns table(horse_name text, role public.member_role, used boolean, transfer boolean, invited_by text)
language sql stable security definer set search_path = '' as $$
  select h.name, m.role, (m.user_id is not null and m.user_id <> auth.uid()), m.transfer_ownership,
         (select coalesce(nullif(p.full_name, ''), 'Alguien') from public.profiles p where p.id = h.owner_id)
  from public.horse_members m join public.horses h on h.id = m.horse_id
  where m.invite_token = token;
$$;
revoke execute on function public.invite_info(uuid) from public, anon;
grant execute on function public.invite_info(uuid) to authenticated;

drop function public.horse_team(uuid);
create function public.horse_team(hid uuid)
returns table(id uuid, role public.member_role, display_name text, accepted boolean, is_me boolean, transfer boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.role, m.display_name, m.user_id is not null, m.user_id = auth.uid(), m.transfer_ownership
  from public.horse_members m
  where m.horse_id = hid and public.can_access_horse(hid)
  order by m.transfer_ownership desc, m.created_at;
$$;
revoke execute on function public.horse_team(uuid) from public, anon;
grant execute on function public.horse_team(uuid) to authenticated;
