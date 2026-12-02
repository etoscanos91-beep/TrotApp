-- Registros ocultos al dueño (solo los ve el equipo)
alter table public.horse_events add column hidden_from_owner boolean not null default false;

drop policy "Ver bitácora" on public.horse_events;
create policy "Ver bitácora" on public.horse_events for select to authenticated using (
  created_by = (select auth.uid())
  or (public.is_horse_owner(horse_id) and not hidden_from_owner)
  or (public.my_member_id(horse_id) is not null
      and (visible_to is null or public.my_member_id(horse_id) = any(visible_to) or public.my_member_id(horse_id) = any(editors)))
);

drop policy "Autor, dueño o editores editan" on public.horse_events;
create policy "Autor, dueño o editores editan" on public.horse_events for update to authenticated
  using (created_by = (select auth.uid())
         or (public.is_horse_owner(horse_id) and not hidden_from_owner)
         or public.my_member_id(horse_id) = any(editors))
  with check (public.can_access_horse(horse_id));

drop policy "Autor o dueño borra" on public.horse_events;
create policy "Autor o dueño borra" on public.horse_events for delete to authenticated
  using (created_by = (select auth.uid()) or (public.is_horse_owner(horse_id) and not hidden_from_owner));

create or replace function public.protect_event_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.horse_id := old.horse_id;
  new.created_at := old.created_at;
  if old.created_by <> (select auth.uid()) then
    new.hidden_from_owner := old.hidden_from_owner;
    if not public.is_horse_owner(old.horse_id) then
      new.visible_to := old.visible_to;
      new.editors := old.editors;
    end if;
  end if;
  return new;
end $$;
