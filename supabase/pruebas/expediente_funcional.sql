-- Inscripción con requisitos (expediente), comprobante, revisión, folio, aviso al dueño y horarios.
-- Las líneas con "-- falla" deben dar ERROR.
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000f1','org@x.com','{"full_name":"Comité del Torneo"}'),
 ('00000000-0000-0000-0000-0000000000d1','duena@x.com','{"full_name":"Elena Dueña"}'),
 ('00000000-0000-0000-0000-0000000000a1','arrendador@x.com','{"full_name":"Toño Arrendador"}'),
 ('00000000-0000-0000-0000-0000000000c1','otro@x.com','{"full_name":"Curioso"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
insert into public.horses (id, owner_id, name) values ('77777777-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000d1','Canelo');
insert into public.horse_members (horse_id, role, user_id, accepted_at)
  values ('77777777-0000-0000-0000-0000000000a1', 'entrenador', '00000000-0000-0000-0000-0000000000a1', now());
insert into public.ev_organizers (user_id, name, approved) values ('00000000-0000-0000-0000-0000000000f1', 'Comité', true);

\echo '== Organizador arma el caladero con requisitos y comprobante'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000f1');
insert into ev_events (organizer_id, discipline_id, title, start_date, end_date, city, state)
  select id, 'calas_charras', 'Torneo de caladeros', current_date + 30, current_date + 32, 'Guadalajara', 'Jalisco' from ev_organizers;
insert into ev_categories (event_id, name, price, payment_mode, payment_instructions, doc_requirements)
  select id, 'Caladero Abierto', 20000, 'comprobante', 'Depósito a la cuenta 0123',
   '[{"key":"registro","label":"Foto del registro"},{"key":"fotos","label":"Fotos del caballo","min":4,"hint":"frente, atrás y lados"},{"label":"Sin clave"}]'
  from ev_events;
select approval_mode as debe_manual, doc_requirements->2->>'key' as clave_generada from ev_categories;
insert into ev_categories (event_id, name, doc_requirements) select id, 'Malo', '[{"label":""}]' from ev_events; -- falla
insert into ev_slots (category_id, name, capacity) select id, 'General', 2 from ev_categories;
update ev_events set status = 'publicado';
update ev_categories set approval_mode = 'automatica'; -- se ignora: sigue manual
select approval_mode as sigue_manual from ev_categories;

\echo '== El arrendador inscribe a Canelo (caballo de Elena)'
select t_as('00000000-0000-0000-0000-0000000000a1');
select * from ev_register((select id from ev_slots), null, null, null, null); -- falla: pide caballo
select status, wait_position is null from ev_register((select id from ev_slots), null, '3312345678', '77777777-0000-0000-0000-0000000000a1');
select ev_set_entry_owner((select id from ev_entries), 'Elena', '3399999999');
select status, review_status, amount from ev_entries;
\echo '-- Toño también inscribe otro caballo (sin TrotApp) en el mismo cupo'
select status from ev_register((select id from ev_slots), null, null, null, 'Lucero');
select * from ev_register((select id from ev_slots), null, null, null, 'lucero'); -- falla: mismo caballo
\echo '-- Mandar a revisión sin todo'
select ev_submit_entry((select id from ev_entries where horse_name='Canelo')); -- falla: falta registro
select ev_add_doc((select id from ev_entries where horse_name='Canelo'), 'registro', 'otro/ruta/x.jpg'); -- falla: ruta
select ev_add_doc(id, 'registro', event_id || '/' || id || '/reg.jpg', 'reg.jpg', 'image/jpeg') is not null from ev_entries where horse_name='Canelo';
select ev_add_doc(id, 'fotos', event_id || '/' || id || '/f' || g || '.jpg') is not null from ev_entries, generate_series(1,3) g where horse_name='Canelo';
select ev_add_doc(id, 'inventada', event_id || '/' || id || '/z.jpg') from ev_entries where horse_name='Canelo'; -- falla
select ev_submit_entry((select id from ev_entries where horse_name='Canelo')); -- falla: 3 de 4 fotos
select ev_add_doc(id, 'fotos', event_id || '/' || id || '/f4.jpg') is not null from ev_entries where horse_name='Canelo';
select ev_add_doc(id, 'req_3', event_id || '/' || id || '/s.jpg') is not null from ev_entries where horse_name='Canelo';
select ev_submit_entry((select id from ev_entries where horse_name='Canelo')); -- falla: falta comprobante
select ev_add_doc(id, 'pago', event_id || '/' || id || '/pago.jpg') is not null from ev_entries where horse_name='Canelo';
\echo '-- Storage: Toño puede subir a su carpeta, otro no'
insert into storage.objects (bucket_id, name, owner_id) select 'event-entry-docs', event_id || '/' || id || '/f5.jpg', auth.uid() from ev_entries where horse_name='Canelo';
select ev_submit_entry((select id from ev_entries where horse_name='Canelo'));
select review_status from ev_entries where horse_name='Canelo';
select ev_add_doc(id, 'fotos', event_id || '/' || id || '/f6.jpg') from ev_entries where horse_name='Canelo'; -- falla: en revisión
select t_as('00000000-0000-0000-0000-0000000000c1');
select count(*) as curioso_ve_0 from ev_entries;
select count(*) as curioso_docs_0 from ev_entry_docs;
select count(*) as curioso_detalle_0 from ev_entry_detail((select id from ev_entries limit 1));
insert into storage.objects (bucket_id, name, owner_id) select 'event-entry-docs', event_id || '/' || id || '/intruso.jpg', auth.uid() from ev_entries where horse_name='Canelo'; -- no inserta (no la ve)
reset role; select count(*) as archivos_en_carpeta_debe_1 from storage.objects where bucket_id='event-entry-docs'; set role authenticated; select t_as('00000000-0000-0000-0000-0000000000c1');
insert into storage.objects (bucket_id, name, owner_id) values ('event-entry-docs', gen_random_uuid() || '/' || gen_random_uuid() || '/c.jpg', auth.uid()); -- falla

\echo '== Elena (dueña) ve la inscripción de su caballo y sus avisos'
select t_as('00000000-0000-0000-0000-0000000000d1');
select horse_name, status, mine as hecha_por_mi_debe_f from ev_my_inscriptions();
select count(*) as docs_que_ve_elena from ev_entry_docs;
select kind, title from notifications order by created_at;

\echo '== Organizador pide corregir una foto'
select t_as('00000000-0000-0000-0000-0000000000f1');
select ev_request_changes((select id from ev_entries where horse_name='Canelo'), 'La foto del registro no se lee',
  array[(select id from ev_entry_docs where req_key='registro')]);
select req_key, state from ev_entry_docs order by req_key, created_at;
select t_as('00000000-0000-0000-0000-0000000000a1');
select review_status, review_note from ev_entries where horse_name='Canelo';
select ev_submit_entry((select id from ev_entries where horse_name='Canelo')); -- falla: registro rechazado
select ev_remove_doc((select id from ev_entry_docs where req_key='registro'));
select ev_add_doc(id, 'registro', event_id || '/' || id || '/reg2.jpg') is not null from ev_entries where horse_name='Canelo';
select ev_submit_entry((select id from ev_entries where horse_name='Canelo'));

\echo '== Organizador aprueba: folio, pagado y aviso a Toño y a Elena'
select t_as('00000000-0000-0000-0000-0000000000a1');
select ev_review_entry((select id from ev_entries where horse_name='Canelo'), true); -- falla: no es organizador
select t_as('00000000-0000-0000-0000-0000000000f1');
select ev_review_entry((select id from ev_entries where horse_name='Canelo'), true);
select status, review_status, payment_status, confirmed_at is not null as con_fecha, ev_folio(seq) from ev_entries where horse_name='Canelo';
select t_as('00000000-0000-0000-0000-0000000000d1');
select title from notifications where kind='aprobada';
select folio is not null as tiene_folio from ev_my_inscriptions();

\echo '== Grupos y horarios'
select t_as('00000000-0000-0000-0000-0000000000f1');
select ev_publish_schedule((select id from ev_categories)); -- falla: nadie asignado
select ev_set_draw((select id from ev_entries where horse_name='Lucero'), 'Grupo 1', now()); -- falla: no confirmado
select ev_set_draw((select id from ev_entries where horse_name='Canelo'), 'Grupo 3', (current_date + 31)::timestamptz + interval '16 hours', 5, 'Presentarse 1 h antes');
select t_as('00000000-0000-0000-0000-0000000000a1');
select draw_group is null as oculto_antes_de_publicar from ev_my_inscriptions() where horse_name='Canelo';
select t_as('00000000-0000-0000-0000-0000000000f1');
select ev_publish_schedule((select id from ev_categories)) as avisados;
select t_as('00000000-0000-0000-0000-0000000000a1');
select draw_group, draw_order from ev_my_inscriptions() where horse_name='Canelo';
set role anon; select t_as('');
select category_name, draw_group, display_name, horse_name from ev_public_schedule((select id from ev_events));
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000f1');
select ev_set_draw((select id from ev_entries where horse_name='Canelo'), 'Grupo 4', (current_date + 31)::timestamptz + interval '17 hours', 2);
select t_as('00000000-0000-0000-0000-0000000000d1');
select kind, title from notifications order by created_at;

\echo '== Grupo sin requisitos sigue igual (automática)'
select t_as('00000000-0000-0000-0000-0000000000f1');
insert into ev_categories (event_id, name) select id, 'Libre' from ev_events;
insert into ev_slots (category_id, name, capacity) select id, 'General', 5 from ev_categories where name='Libre';
select t_as('00000000-0000-0000-0000-0000000000c1');
select status from ev_register((select s.id from ev_slots s join ev_categories c on c.id=s.category_id where c.name='Libre'));
select review_status is null as sin_expediente from ev_entries;
reset role;
