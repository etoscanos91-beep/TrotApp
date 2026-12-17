-- Perfil de la cuenta. Las líneas con "-- falla" deben dar ERROR (o no cambiar nada).
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000e1','vet@x.com','{"full_name":"Vero","account_type":"veterinario"}'),
 ('00000000-0000-0000-0000-0000000000e2','cri@x.com','{"full_name":"Cris","account_type":"criador"}'),
 ('00000000-0000-0000-0000-0000000000e3','raro@x.com','{"full_name":"Raro","account_type":"astronauta"}'),
 ('00000000-0000-0000-0000-0000000000e4','viejo@x.com','{"full_name":"Viejo"}');
\echo '== Al crear la cuenta se guarda el perfil (raro y viejo quedan vacíos)'
select email, full_name, coalesce(account_type, '(vacío)') as perfil from public.profiles where email like '%@x.com' order by email;
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
\echo '== Viejo elige su perfil; Vero lo cambia'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000e4');
update public.profiles set account_type = 'pension' where id = '00000000-0000-0000-0000-0000000000e4';
update public.profiles set account_type = 'hacker' where id = '00000000-0000-0000-0000-0000000000e4'; -- falla: perfil que no existe
update public.profiles set account_type = 'otro' where id = '00000000-0000-0000-0000-0000000000e1'; -- no cambia nada: no es su cuenta
select t_as('00000000-0000-0000-0000-0000000000e1');
update public.profiles set account_type = 'herrero' where id = '00000000-0000-0000-0000-0000000000e1';
reset role;
select email, account_type as perfil_debe_herrero_y_pension from public.profiles where email in ('vet@x.com', 'viejo@x.com') order by email;
