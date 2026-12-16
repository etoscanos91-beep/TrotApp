-- TrotApp · Foto del caballo: encuadre y cambio desde la pensión
-- 1) Encuadre de la foto (horses.photo_x, photo_y, photo_zoom): en qué punto se centra y cuánto se acerca
-- 2) El administrador de la pensión puede cambiar la foto y su encuadre de los caballos que viven en su pensión.
--    Lo hace solo con la función set_horse_photo: así únicamente toca la foto, nunca otros datos del dueño.
-- 3) Storage: el administrador de la pensión sube fotos a horse-photos/<id del caballo>/ y solo puede borrar
--    las fotos que él mismo subió (la foto original del dueño nunca la borra la pensión).
-- 4) Función horse_photo_info: encuadre y si puedo cambiar la foto (para las vistas de la pensión)
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261219000000_foto_encuadre_deshacer.sql

-- ===== 1) Encuadre =====
-- photo_x / photo_y: punto de enfoque en % (50 = centro). photo_zoom: 1 = sin acercar, hasta 3 veces.
alter table public.horses
  add column if not exists photo_x smallint not null default 50 check (photo_x between 0 and 100),
  add column if not exists photo_y smallint not null default 50 check (photo_y between 0 and 100),
  add column if not exists photo_zoom numeric(3,2) not null default 1 check (photo_zoom between 1 and 3);

-- ===== 2) Cambiar foto y encuadre =====
-- Pueden: quien administra el caballo (dueño o equipo con permiso) y el administrador de la pensión donde vive.
-- path = null → solo cambia el encuadre y deja la misma foto.
-- Regresa la foto anterior (para que la app intente borrarla; Storage decide si se puede).
create or replace function public.set_horse_photo(hid uuid, path text, x integer, y integer, zoom numeric)
returns text language plpgsql security definer set search_path = '' as $$
declare h public.horses%rowtype;
begin
  select * into h from public.horses where id = hid for update;
  if not found then raise exception 'Caballo no encontrado'; end if;
  if not (public.can_manage_horse(hid) or (h.stable_id is not null and public.is_stable_admin(h.stable_id))) then
    raise exception 'Solo el dueño, quien administra el caballo o el administrador de su pensión pueden cambiar la foto';
  end if;
  if path is not null then
    if split_part(path, '/', 1) <> hid::text then raise exception 'La foto tiene que estar en la carpeta del caballo'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'horse-photos' and o.name = path) then
      raise exception 'No encontramos la foto. Vuelve a subirla.';
    end if;
  end if;
  update public.horses set
    photo_path = coalesce(path, photo_path),
    photo_x = greatest(0, least(100, coalesce(x, 50))),
    photo_y = greatest(0, least(100, coalesce(y, 50))),
    photo_zoom = greatest(1, least(3, round(coalesce(zoom, 1), 2)))
  where id = hid;
  return case when path is not null and h.photo_path is distinct from path then h.photo_path end;
end $$;

-- ===== 4) Encuadre y permiso, para quien ve el caballo (equipo, pensión o su personal) =====
create or replace function public.horse_photo_info(hids uuid[])
returns table(horse_id uuid, photo_x smallint, photo_y smallint, photo_zoom numeric, can_change boolean)
language sql stable security definer set search_path = '' as $$
  select h.id, h.photo_x, h.photo_y, h.photo_zoom,
         public.can_manage_horse(h.id) or (h.stable_id is not null and public.is_stable_admin(h.stable_id))
  from public.horses h
  where h.id = any(hids)
    and (public.can_access_horse(h.id)
         or (h.stable_id is not null and (public.is_stable_admin(h.stable_id) or public.is_stable_staff(h.stable_id))));
$$;

revoke execute on function public.set_horse_photo(uuid, text, integer, integer, numeric), public.horse_photo_info(uuid[]) from public, anon;
grant execute on function public.set_horse_photo(uuid, text, integer, integer, numeric), public.horse_photo_info(uuid[]) to authenticated;

-- ===== 3) Fotos en Storage =====
-- ¿El caballo vive en una pensión que administro? ¿O donde trabajo?
-- Con "security definer" porque la pensión no siempre puede leer la ficha del caballo (tabla horses)
create or replace function public.is_horse_stable_admin(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.stable_id is not null and public.is_stable_admin(h.stable_id));
$$;
create or replace function public.is_horse_stable_member(hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.stable_id is not null
                 and (public.is_stable_admin(h.stable_id) or public.is_stable_staff(h.stable_id)));
$$;
revoke execute on function public.is_horse_stable_admin(uuid), public.is_horse_stable_member(uuid) from public, anon;
grant execute on function public.is_horse_stable_admin(uuid), public.is_horse_stable_member(uuid) to authenticated;

-- Ver: corrige la regla anterior, que no funcionaba si la pensión no estaba en el equipo del caballo
drop policy if exists "Personal de la pensión ve fotos de caballos" on storage.objects;
create policy "Personal de la pensión ve fotos de caballos" on storage.objects for select to authenticated
  using (bucket_id = 'horse-photos' and public.is_horse_stable_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "Pensión sube fotos de sus caballos" on storage.objects;
create policy "Pensión sube fotos de sus caballos" on storage.objects for insert to authenticated
  with check (bucket_id = 'horse-photos' and public.is_horse_stable_admin(((storage.foldername(name))[1])::uuid));
-- Borrar: solo las fotos que subió él mismo (owner_id lo pone Supabase al subir)
drop policy if exists "Pensión borra las fotos que subió" on storage.objects;
create policy "Pensión borra las fotos que subió" on storage.objects for delete to authenticated
  using (bucket_id = 'horse-photos' and owner_id = (select auth.uid())::text
         and public.is_horse_stable_admin(((storage.foldername(name))[1])::uuid));
