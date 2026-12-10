-- Traspaso de dueño: al aceptar, quien entrega el caballo puede seguir en el equipo o salirse (venta)
alter table public.horse_members add column if not exists transfer_keep boolean not null default true;
grant insert (transfer_keep) on public.horse_members to authenticated;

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
    -- Si quien lo entrega se queda, sigue en el equipo administrando; si lo vendió, sale
    if m.transfer_keep then
      insert into public.horse_members (horse_id, role, display_name, user_id, accepted_at, can_manage)
      values (h.id, coalesce(h.creator_role, 'caballerango'), old_owner_name, h.owner_id, now(), true)
      on conflict do nothing;
    end if;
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

drop function if exists public.invite_info(uuid);
create function public.invite_info(token uuid)
returns table(horse_name text, role public.member_role, used boolean, transfer boolean, invited_by text, transfer_keep boolean)
language sql stable security definer set search_path = '' as $$
  select h.name, m.role, (m.user_id is not null and m.user_id <> auth.uid()), m.transfer_ownership,
         (select coalesce(nullif(p.full_name, ''), 'Alguien') from public.profiles p where p.id = h.owner_id),
         m.transfer_keep
  from public.horse_members m join public.horses h on h.id = m.horse_id
  where m.invite_token = token;
$$;
revoke execute on function public.invite_info(uuid) from public, anon;
grant execute on function public.invite_info(uuid) to authenticated;
