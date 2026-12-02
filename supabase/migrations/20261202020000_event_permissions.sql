-- Permisos por registro de la bitácora
-- visible_to: ids de miembros del equipo que pueden ver (null = todo el equipo)
-- editors: ids de miembros que además pueden editar
alter table public.horse_events
  add column visible_to uuid[],
  add column editors uuid[] not null default '{}';

create or replace function public.my_member_id(hid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.horse_members m where m.horse_id = hid and m.user_id = (select auth.uid()) limit 1;
$$;
revoke execute on function public.my_member_id(uuid) from public, anon;
grant execute on function public.my_member_id(uuid) to authenticated;

drop policy "Ver bitácora" on public.horse_events;
create policy "Ver bitácora" on public.horse_events for select to authenticated using (
  created_by = (select auth.uid())
  or public.is_horse_owner(horse_id)
  or (public.can_access_horse(horse_id) and (visible_to is null or public.my_member_id(horse_id) = any(visible_to) or public.my_member_id(horse_id) = any(editors)))
);

drop policy "Autor edita" on public.horse_events;
create policy "Autor, dueño o editores editan" on public.horse_events for update to authenticated
  using (created_by = (select auth.uid()) or public.is_horse_owner(horse_id) or public.my_member_id(horse_id) = any(editors))
  with check (public.can_access_horse(horse_id));

-- Nadie cambia autor ni caballo; solo autor o dueño cambian los permisos
create or replace function public.protect_event_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.horse_id := old.horse_id;
  new.created_at := old.created_at;
  if not (old.created_by = (select auth.uid()) or public.is_horse_owner(old.horse_id)) then
    new.visible_to := old.visible_to;
    new.editors := old.editors;
  end if;
  return new;
end $$;
revoke execute on function public.protect_event_fields() from public, anon, authenticated;
create trigger horse_events_protect before update on public.horse_events
  for each row execute function public.protect_event_fields();
