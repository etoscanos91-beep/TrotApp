-- Regresa al modelo con aprobación: los perfiles NUEVOS nacen "en revisión".
-- Los organizadores que ya existen conservan su estado actual.
alter table public.ev_organizers alter column approved set default false;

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
