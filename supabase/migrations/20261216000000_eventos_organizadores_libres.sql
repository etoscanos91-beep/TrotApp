-- =====================================================================
-- TrotApp · Eventos: cualquiera puede publicar (sin aprobación previa)
-- =====================================================================
-- Antes: cada perfil de organizador nacía "en revisión" (approved = false)
-- y había que aprobarlo a mano en Supabase.
-- Ahora: todos los perfiles nacen aprobados y pueden publicar de inmediato.
--
-- La columna "approved" se queda, pero ahora significa "puede publicar":
--   * Para BLOQUEAR a alguien: en la tabla ev_organizers pon approved = false.
--     Ya no podrá publicar eventos nuevos ni volver a publicar uno pausado,
--     y su perfil deja de verse para los demás.
--   * Para volver al modelo con aprobación: corre el archivo
--     supabase/deshacer/20261216000000_eventos_organizadores_libres_deshacer.sql
--
-- Córrelo una sola vez. Si después bloqueas a alguien y lo vuelves a correr,
-- ese organizador quedaría desbloqueado.
-- =====================================================================

alter table public.ev_organizers alter column approved set default true;

-- Nadie puede aprobarse ni bloquearse a sí mismo desde la app;
-- los perfiles nuevos nacen aprobados.
create or replace function public.ev__protect_organizer()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.approved := true;
      new.user_id := auth.uid();
    else
      new.approved := old.approved;
      new.user_id := old.user_id;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;

-- Aprobar a quienes estaban esperando revisión
update public.ev_organizers set approved = true where approved = false;

-- Mensaje claro si un organizador bloqueado intenta publicar (misma función, solo cambia el texto)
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
        raise exception 'Tu perfil de organizador está suspendido y no puede publicar eventos. Si crees que es un error, escríbenos';
      end if;
      if not exists (select 1 from public.ev_categories c join public.ev_slots s on s.category_id = c.id where c.event_id = new.id) then
        raise exception 'Agrega al menos un grupo con su cupo antes de publicar';
      end if;
      new.published_at := coalesce(old.published_at, now());
    end if;
  end if;
  return new;
end $$;
