-- Foto del caballo desde la pensión. Las líneas con "-- falla" deben dar ERROR (o no cambiar nada).
-- P = administra la pensión (NO administra a Canela) · D = dueña de Canela · W = trabajador · X = extraño
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000c1','p@x.com','{"full_name":"Paco"}'),
 ('00000000-0000-0000-0000-0000000000c2','d@x.com','{"full_name":"Diana"}'),
 ('00000000-0000-0000-0000-0000000000c3','w@x.com','{"full_name":"Wili"}'),
 ('00000000-0000-0000-0000-0000000000c4','x@x.com','{"full_name":"Xavi"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
-- Canela vive en la pensión de P (la metió alguien que la administraba y luego dejó de hacerlo); Trueno no
insert into public.stables (id, name, admin_id) values ('44444444-0000-0000-0000-000000000001', 'Pensión Los Encinos', '00000000-0000-0000-0000-0000000000c1');
insert into public.stable_staff (stable_id, user_id, status) values ('44444444-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c3', 'aprobado');
insert into public.horses (id, owner_id, name, owner_name, photo_path, stable_id) values
 ('55555555-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000c2','Canela','Diana','55555555-0000-0000-0000-000000000001/original.jpg','44444444-0000-0000-0000-000000000001'),
 ('55555555-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000c2','Trueno','Diana', null, null);
insert into storage.objects (bucket_id, name, owner_id) values ('horse-photos', '55555555-0000-0000-0000-000000000001/original.jpg', '00000000-0000-0000-0000-0000000000c2');

\echo '== P (pensión) ajusta el encuadre y cambia la foto de Canela'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000c1');
select horse_id is not null as ve, can_change as puede_debe_t from horse_photo_info(array['55555555-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000002']::uuid[]);
select set_horse_photo('55555555-0000-0000-0000-000000000001', null, 30, 20, 1.5) as anterior_debe_vacio;
insert into storage.objects (bucket_id, name, owner_id) values ('horse-photos', '55555555-0000-0000-0000-000000000001/pension-1.jpg', '00000000-0000-0000-0000-0000000000c1');
select set_horse_photo('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001/pension-1.jpg', 40, 60, 9) as anterior_es_original;
select set_horse_photo('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001/no-existe.jpg', 50, 50, 1); -- falla: no subió esa foto
select set_horse_photo('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002/pension-1.jpg', 50, 50, 1); -- falla: carpeta de otro caballo
select set_horse_photo('55555555-0000-0000-0000-000000000002', null, 10, 10, 1); -- falla: Trueno no está en su pensión
insert into storage.objects (bucket_id, name, owner_id) values ('horse-photos', '55555555-0000-0000-0000-000000000002/x.jpg', '00000000-0000-0000-0000-0000000000c1'); -- falla
update public.horses set name = 'Hackeada', photo_x = 0 where id = '55555555-0000-0000-0000-000000000001'; -- no cambia nada (no administra la ficha)
delete from storage.objects where bucket_id = 'horse-photos' and name like '%original.jpg'; -- no borra: la subió la dueña
reset role;
select name as nombre_sin_cambio, photo_path, photo_x, photo_y, photo_zoom as zoom_max_3 from public.horses where id = '55555555-0000-0000-0000-000000000001';
select count(*) as archivos_debe_2 from storage.objects where bucket_id = 'horse-photos';
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000c1');
delete from storage.objects where bucket_id = 'horse-photos' and name like '%pension-1.jpg'; -- ok: la subió él
reset role; select count(*) as archivos_debe_1 from storage.objects where bucket_id = 'horse-photos';

\echo '== W (trabajador) ve la foto y el encuadre, pero no cambia la foto'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000c3');
select count(*) as ve_foto_debe_1 from storage.objects where bucket_id = 'horse-photos';
insert into storage.objects (bucket_id, name, owner_id) values ('horse-photos', '55555555-0000-0000-0000-000000000001/w.jpg', '00000000-0000-0000-0000-0000000000c3'); -- falla
select count(*) as ve_1, bool_or(can_change) as puede_debe_f from horse_photo_info(array['55555555-0000-0000-0000-000000000001']::uuid[]);
select set_horse_photo('55555555-0000-0000-0000-000000000001', null, 10, 10, 1); -- falla

\echo '== D (dueña) ajusta directo y con la función'
select t_as('00000000-0000-0000-0000-0000000000c2');
update public.horses set photo_x = 70, photo_y = 30, photo_zoom = 1.2 where id = '55555555-0000-0000-0000-000000000002';
update public.horses set photo_zoom = 5 where id = '55555555-0000-0000-0000-000000000002'; -- falla: máximo 3
select set_horse_photo('55555555-0000-0000-0000-000000000001', null, 50, 50, 1) is null as ok;
select h.name, h.photo_x, h.photo_y, h.photo_zoom, i.can_change from horses h join horse_photo_info(array[h.id]) i on i.horse_id = h.id order by h.name;

\echo '== X (extraño) no ve ni cambia nada'
select t_as('00000000-0000-0000-0000-0000000000c4');
select count(*) as fotos_debe_0 from storage.objects;
select count(*) as debe_0 from horse_photo_info(array['55555555-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000002']::uuid[]);
select set_horse_photo('55555555-0000-0000-0000-000000000001', null, 0, 0, 1); -- falla
reset role;
