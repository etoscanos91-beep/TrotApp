-- Flujo completo del módulo de Eventos. Las líneas con "-- falla" deben dar ERROR.
\set ON_ERROR_STOP 0
\pset pager off
-- usuarios
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000f','org@x.com','{"full_name":"Organizador Uno"}'),
 ('00000000-0000-0000-0000-00000000000a','a@x.com','{"full_name":"Ana"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.com','{"full_name":"Beto"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.com','{"full_name":"Carla"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.com','{"full_name":"Dani"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.com','{"full_name":"Eli"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;

\echo '== Organizador crea perfil e intenta aprobarse'
set role authenticated; select t_as('00000000-0000-0000-0000-00000000000f');
insert into ev_organizers (name, city, state) values ('Lazadas del Bajío','León','Guanajuato');
update ev_organizers set approved = true;  -- debe ignorarse (sin permiso de columna -> error)
select approved from ev_organizers;
\echo '== Crea evento, grupo y cupos'
insert into ev_events (organizer_id, discipline_id, title, start_date, end_date, city, state)
  select id, 'team_roping', 'Lazada Navideña', current_date + 10, current_date + 11, 'León', 'Guanajuato' from ev_organizers;
select status from ev_events;  -- borrador aunque pidió publicado
insert into ev_categories (event_id, name, offer_hours) select id, '#9', 1 from ev_events;
insert into ev_slots (category_id, name, capacity) select id, 'Cabecero', 2 from ev_categories;
insert into ev_slots (category_id, name, capacity) select id, 'Pialador', 2 from ev_categories;
update ev_events set status = 'publicado';  -- falla: no aprobado
reset role;
update ev_organizers set approved = true;
set role authenticated; select t_as('00000000-0000-0000-0000-00000000000f');
update ev_events set status = 'publicado';
select status, published_at is not null as publicado from ev_events;

\echo '== Visitante sin cuenta'
set role anon; select t_as('');
select title from ev_events;
select c.name, s.name, s.capacity from ev_categories c join ev_slots s on s.category_id=c.id order by s.name;
select * from ev_register((select id from ev_slots where name='Cabecero'));  -- sin permiso
reset role;
\echo '== Inscripciones'
set role authenticated;
select t_as('00000000-0000-0000-0000-00000000000a'); select * from ev_register((select id from ev_slots where name='Cabecero'));
select * from ev_register((select id from ev_slots where name='Cabecero'));  -- duplicado
select * from ev_register((select id from ev_slots where name='Pialador'));  -- otro lado: permitido
select t_as('00000000-0000-0000-0000-00000000000b'); select * from ev_register((select id from ev_slots where name='Cabecero'));
select t_as('00000000-0000-0000-0000-00000000000c'); select * from ev_register((select id from ev_slots where name='Cabecero'));
select t_as('00000000-0000-0000-0000-00000000000d'); select * from ev_register((select id from ev_slots where name='Cabecero'), 'Dani R.');
insert into ev_entries (event_id, category_id, slot_id, user_id, display_name, status) select e.id, c.id, s.id, auth.uid(), 'trampa', 'confirmada' from ev_events e, ev_categories c, ev_slots s limit 1; -- debe fallar
select count(*) as entradas_que_ve_dani from ev_entries;
select * from ev_my_entries();
\echo '== Ana cancela Cabecero -> Carla recibe el lugar'
select t_as('00000000-0000-0000-0000-00000000000a');
select ev_cancel((select id from ev_entries where slot_id=(select id from ev_slots where name='Cabecero') and user_id=auth.uid()));
select display_name, status, wait_position from ev_public_entries((select id from ev_events));
\echo '== Carla no responde: vence y pasa a Dani'
reset role; update ev_entries set offer_expires_at = now() - interval '1 minute' where status='ofrecida';
set role anon; select ev_expire_offers((select id from ev_events));
set role authenticated;
select display_name, status, wait_position from ev_public_entries((select id from ev_events));
select t_as('00000000-0000-0000-0000-00000000000c');
select ev_accept_offer((select id from ev_entries where user_id=auth.uid() and status='vencida'));  -- falla
select t_as('00000000-0000-0000-0000-00000000000d');
select ev_accept_offer((select id from ev_entries where user_id=auth.uid() and status='ofrecida'));
\echo '== Organizador baja y sube cupo'
select t_as('00000000-0000-0000-0000-00000000000f');
update ev_slots set capacity = 1 where name='Cabecero'; -- falla
update ev_slots set capacity = 3 where name='Cabecero';
select t_as('00000000-0000-0000-0000-00000000000e'); select * from ev_register((select id from ev_slots where name='Cabecero'));
\echo '== Grupo con aprobación manual'
select t_as('00000000-0000-0000-0000-00000000000f');
insert into ev_categories (event_id, name, approval_mode, entry_type, allow_both_sides) select id, 'Juvenil', 'manual', 'equipo', false from ev_events;
insert into ev_slots (category_id, name, capacity) select id, 'Equipos', 1 from ev_categories where name='Juvenil';
select t_as('00000000-0000-0000-0000-00000000000b');
select * from ev_register((select s.id from ev_slots s join ev_categories c on c.id=s.category_id where c.name='Juvenil'));  -- falla sin equipo
select * from ev_register((select s.id from ev_slots s join ev_categories c on c.id=s.category_id where c.name='Juvenil'), null, '5512345678', null, 'Tornado', 'Beto, Luis, Juan');
select t_as('00000000-0000-0000-0000-00000000000c');
select * from ev_register((select s.id from ev_slots s join ev_categories c on c.id=s.category_id where c.name='Juvenil'), null, null, null, null, 'Carla y Pepe');
select t_as('00000000-0000-0000-0000-00000000000a');
select ev_review_entry((select id from ev_entries where status='pendiente' limit 1), true); -- Ana no es organizadora
select t_as('00000000-0000-0000-0000-00000000000f');
select ev_review_entry((select id from ev_entries where status='pendiente'), false, 'Falta credencial');
select display_name, horse_name, team_members, status, wait_position from ev_public_entries((select id from ev_events)) p join ev_slots s on s.id=p.slot_id where s.name='Equipos';
select count(*) as entradas_que_ve_org from ev_entries;
\echo '== Cambio de fecha avisa'
update ev_events set start_date = start_date + 1, end_date = end_date + 1;
update ev_events set status='borrador'; -- falla
update ev_events set organizer_id = gen_random_uuid(); -- ignorado
select ev_can_manage_event(id) from ev_events;
\echo '== Avisos de Dani'
select t_as('00000000-0000-0000-0000-00000000000d');
select kind, title from notifications order by created_at;
update notifications set title='hack'; -- falla (columna)
update notifications set read_at = now(); 
select count(*) from notifications where read_at is null;
\echo '== Otro usuario no ve avisos ajenos'
select t_as('00000000-0000-0000-0000-00000000000e'); select count(*) from notifications;
\echo '== Historial'
select t_as('00000000-0000-0000-0000-00000000000f');
select en.display_name, l.from_status, l.to_status, l.note, l.actor is null as sistema from ev_entry_log l join ev_entries en on en.id=l.entry_id order by l.id;
select * from ev_slot_counts((select id from ev_events));
\echo '== Caballos: inscribirse con mi caballo y con uno ajeno'
select t_as('00000000-0000-0000-0000-00000000000e');
insert into horses (name) values ('Relámpago de Eli') returning id \gset
select t_as('00000000-0000-0000-0000-00000000000c');
select * from ev_register((select id from ev_slots where name='Pialador'), null, null, :'id'); -- falla
select t_as('00000000-0000-0000-0000-00000000000e');
select * from ev_register((select id from ev_slots where name='Pialador'), null, null, :'id');
select horse_name from ev_entries where user_id = auth.uid() and horse_id is not null;
\echo '== Cancelar evento'
select t_as('00000000-0000-0000-0000-00000000000f');
update ev_events set status='cancelado', cancel_reason='Lluvia';
update ev_events set status='publicado'; -- falla
reset role;
select kind, count(*) from notifications group by kind order by 1;
