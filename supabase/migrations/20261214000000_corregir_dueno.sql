-- Corregir el nombre del dueño antes del traspaso
-- El nombre del dueño (horses.owner_name) solo lo cambia quien tiene el caballo a su cuenta (owner_id):
--   * Mientras el dueño no acepta, owner_id sigue siendo quien dio de alta el caballo, así que puede corregirlo.
--   * Ya que el dueño aceptó, owner_id es el dueño: solo él lo cambia (los administradores del equipo ya no).
-- El traspaso (accept_invite) corre como "security definer", así que esta regla no le estorba.
create or replace function public.protect_horse_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    if old.owner_id is distinct from (select auth.uid()) then
      new.creator_role := old.creator_role;
      new.owner_name := old.owner_name;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.protect_horse_fields() from public, anon, authenticated;
