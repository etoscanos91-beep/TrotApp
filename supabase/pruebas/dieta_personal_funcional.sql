-- El caballerango cambia la dieta. Las líneas con "-- falla" deben dar ERROR.
-- P = administra la pensión · D = dueña · W = trabajador aprobado · N = pendiente · X = extraño
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000e1','p@x.com','{"full_name":"Paco"}'),
 ('00000000-0000-0000-0000-0000000000e2','d@x.com','{"full_name":"Diana"}'),
 ('00000000-0000-0000-0000-0000000000e4','w@x.com','{"full_name":"Joaquin"}'),
 ('00000000-0000-0000-0000-0000000000e5','n@x.com','{"full_name":"Nico"}'),
 ('00000000-0000-0000-0000-0000000000e6','x@x.com','{"full_name":"Xavi"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
insert into public.stables (id, name, admin_id) values ('66666666-0000-0000-0000-0000000000e1', 'Toscanos ranch', '00000000-0000-0000-0000-0000000000e1');
insert into public.stable_staff (stable_id, user_id, status) values
 ('66666666-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e4', 'aprobado'),
 ('66666666-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e5', 'pendiente');
insert into public.horses (id, owner_id, name, owner_name, stable_id) values
 ('77777777-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2','Aria','Diana','66666666-0000-0000-0000-0000000000e1'),
 ('77777777-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e2','Trueno','Diana', null);

\echo '== P captura la dieta y la oculta a la dueña (P no recibe aviso de su propio cambio)'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000e1');
insert into public.horse_diets (horse_id, morning, owner_can_see) values ('77777777-0000-0000-0000-0000000000e1', '2 kg avena', false);
select count(*) as avisos_p_debe_0 from notifications;

\echo '== W (caballerango) cambia la dieta con motivo'
select t_as('00000000-0000-0000-0000-0000000000e4');
select staff_update_diet('77777777-0000-0000-0000-0000000000e1', '3 kg avena', 'Alfalfa', null, null, null, 'Lo pidió la dueña');
select morning, midday, owner_can_see as sigue_oculta_debe_f, updated_by_name from horse_diets;
select changed_by_name, reason, before->>'morning' as antes, after->>'morning' as despues from diet_changes order by created_at;
select staff_update_diet('77777777-0000-0000-0000-0000000000e2', 'x', null, null, null, null, null); -- falla: Trueno no está en su pensión
update public.horse_diets set morning = 'directo' where horse_id = '77777777-0000-0000-0000-0000000000e1';
select morning as no_cambio_directo from horse_diets where horse_id = '77777777-0000-0000-0000-0000000000e1';
insert into public.diet_changes (horse_id, reason) values ('77777777-0000-0000-0000-0000000000e1', 'falso'); -- falla

\echo '== N (pendiente) y X (extraño) no pueden'
select t_as('00000000-0000-0000-0000-0000000000e5');
select staff_update_diet('77777777-0000-0000-0000-0000000000e1', 'x', null, null, null, null, null); -- falla
select count(*) as historial_n_debe_0 from diet_changes;
select t_as('00000000-0000-0000-0000-0000000000e6');
select staff_update_diet('77777777-0000-0000-0000-0000000000e1', 'x', null, null, null, null, null); -- falla

\echo '== P recibe el aviso y ve el historial'
select t_as('00000000-0000-0000-0000-0000000000e1');
select kind, title, body, link like '#/pension/%/caballo/%' as link_ok from notifications;
select count(*) as historial_p_debe_2 from diet_changes;
\echo '== Cambiar solo "el dueño la ve" no crea historial'
update public.horse_diets set owner_can_see = true where horse_id = '77777777-0000-0000-0000-0000000000e1';
select count(*) as historial_sigue_2 from diet_changes;
\echo '== D (dueña) ya ve la dieta pero no el historial ni puede usar la función'
select t_as('00000000-0000-0000-0000-0000000000e2');
select count(*) as historial_d_debe_0 from diet_changes;
select staff_update_diet('77777777-0000-0000-0000-0000000000e1', 'x', null, null, null, null, null); -- falla
reset role;
