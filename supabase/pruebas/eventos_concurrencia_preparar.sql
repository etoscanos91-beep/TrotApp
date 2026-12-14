insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000f','org@x.com');
insert into auth.users (id, email) select ('00000000-0000-0000-0001-' || lpad(i::text, 12, '0'))::uuid, 'u'||i||'@x.com' from generate_series(1,50) i;
insert into ev_organizers (user_id, name, approved) values ('00000000-0000-0000-0000-00000000000f','Org', true);
insert into ev_events (organizer_id, discipline_id, title, start_date, end_date, city, state, created_by) select id,'barriles','Barriles',current_date+5,current_date+5,'León','Gto','00000000-0000-0000-0000-00000000000f' from ev_organizers;
insert into ev_categories (event_id, name) select id,'Abierto' from ev_events;
insert into ev_slots (category_id, name, capacity) select id,'General',20 from ev_categories;
update ev_events set status='publicado';
