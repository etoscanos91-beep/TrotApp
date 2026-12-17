-- Bitácora del personal de la pensión. Las líneas con "-- falla" deben dar ERROR (o no cambiar nada).
-- P = administra la pensión · D = dueña de Canela y Trueno · V = veterinario (equipo de Canela)
-- W = trabajador aprobado · N = trabajador pendiente · X = extraño
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000d1','p@x.com','{"full_name":"Paco"}'),
 ('00000000-0000-0000-0000-0000000000d2','d@x.com','{"full_name":"Diana"}'),
 ('00000000-0000-0000-0000-0000000000d3','v@x.com','{"full_name":"Vero"}'),
 ('00000000-0000-0000-0000-0000000000d4','w@x.com','{"full_name":"Wili"}'),
 ('00000000-0000-0000-0000-0000000000d5','n@x.com','{"full_name":"Nico"}'),
 ('00000000-0000-0000-0000-0000000000d6','x@x.com','{"full_name":"Xavi"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
insert into public.stables (id, name, admin_id) values ('66666666-0000-0000-0000-000000000001', 'Pensión Los Encinos', '00000000-0000-0000-0000-0000000000d1');
insert into public.stable_staff (stable_id, user_id, status) values
 ('66666666-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d4', 'aprobado'),
 ('66666666-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d5', 'pendiente');
insert into public.horses (id, owner_id, name, owner_name, sex, stable_id) values
 ('77777777-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2','Canela','Diana','yegua','66666666-0000-0000-0000-000000000001'),
 ('77777777-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000d2','Trueno','Diana','semental', null);
insert into public.horse_members (id, horse_id, role, display_name, user_id) values
 ('88888888-0000-0000-0000-000000000001','77777777-0000-0000-0000-000000000001','veterinario','Vero','00000000-0000-0000-0000-0000000000d3');
-- Registros previos: uno para todos, uno solo para el veterinario, uno oculto a la dueña
insert into public.horse_events (horse_id, type, title, created_by, created_by_name, visible_to, hidden_from_owner) values
 ('77777777-0000-0000-0000-000000000001','herraje','Herraje completo','00000000-0000-0000-0000-0000000000d2','Diana', null, false),
 ('77777777-0000-0000-0000-000000000001','veterinaria','Privado del vete','00000000-0000-0000-0000-0000000000d2','Diana', array['88888888-0000-0000-0000-000000000001']::uuid[], false),
 ('77777777-0000-0000-0000-000000000001','veterinaria','Oculto a la dueña','00000000-0000-0000-0000-0000000000d3','Vero', null, true),
 ('77777777-0000-0000-0000-000000000002','vacuna','Vacuna de Trueno','00000000-0000-0000-0000-0000000000d2','Diana', null, false);

\echo '== W (trabajador) ve solo lo abierto de Canela y registra'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000d4');
select string_agg(title, ', ' order by title) as debe_solo_herraje from horse_events;
select name, sex, stable_name from stable_log_horses();
select count(*) as debe_0 from stable_log_horses('77777777-0000-0000-0000-000000000002');
insert into horse_events (horse_id, type, title, treatment, created_by_name) values ('77777777-0000-0000-0000-000000000001','otro','Cojea mano izquierda','Se dejó en descanso','Wili');
insert into horse_events (horse_id, type, title, hidden_from_owner) values ('77777777-0000-0000-0000-000000000001','otro','Que no lo vea', true); -- falla: no puede ocultar a la dueña
insert into horse_events (horse_id, type, title, visible_to) values ('77777777-0000-0000-0000-000000000001','otro','Solo vete', array['88888888-0000-0000-0000-000000000001']::uuid[]); -- falla
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000002','otro','Trueno no está en la pensión'); -- falla
insert into horse_events (horse_id, type, title, created_by) values ('77777777-0000-0000-0000-000000000001','otro','A nombre de otro','00000000-0000-0000-0000-0000000000d2'); -- falla
update horse_events set treatment = 'Descanso 3 días' where title = 'Cojea mano izquierda';
update horse_events set hidden_from_owner = true where title = 'Cojea mano izquierda'; -- falla: no puede ocultarlo
update horse_events set title = 'Cambiado' where title = 'Herraje completo'; -- no cambia nada: no es suyo
delete from horse_events where title = 'Herraje completo'; -- no borra: no es suyo
select title, treatment, created_by_name from horse_events order by title;

\echo '== D (dueña) y V (vete) ven lo que escribió el trabajador'
select t_as('00000000-0000-0000-0000-0000000000d2');
select count(*) as dueña_ve_cojea_1 from horse_events where title = 'Cojea mano izquierda';
select t_as('00000000-0000-0000-0000-0000000000d3');
select count(*) as vete_ve_cojea_1 from horse_events where title = 'Cojea mano izquierda';

\echo '== P (administrador de la pensión, no está en el equipo) también ve y registra'
select t_as('00000000-0000-0000-0000-0000000000d1');
select count(*) as ve_2 from horse_events;
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000001','desparasitacion','Desparasitación');

\echo '== N (pendiente) y X (extraño) no ven ni registran'
select t_as('00000000-0000-0000-0000-0000000000d5');
select count(*) as debe_0 from horse_events;
select count(*) as debe_0 from stable_log_horses();
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000001','otro','Pendiente'); -- falla
select t_as('00000000-0000-0000-0000-0000000000d6');
select count(*) as debe_0 from horse_events;
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000001','otro','Extraño'); -- falla

\echo '== W borra lo suyo; al darlo de baja deja de ver (lo que escribió se queda)'
select t_as('00000000-0000-0000-0000-0000000000d4');
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000001','otro','Borrar esto');
delete from horse_events where title = 'Borrar esto';
reset role; delete from public.stable_staff where user_id = '00000000-0000-0000-0000-0000000000d4';
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000d4');
select string_agg(title, ', ') as solo_lo_suyo from horse_events;
insert into horse_events (horse_id, type, title) values ('77777777-0000-0000-0000-000000000001','otro','Ya no trabaja'); -- falla
update horse_events set title = 'Cambio tras la baja' where title = 'Cojea mano izquierda'; -- falla: ya no trabaja ahí
reset role;
select string_agg(title, ', ' order by title) as canela_queda from public.horse_events where horse_id = '77777777-0000-0000-0000-000000000001';
