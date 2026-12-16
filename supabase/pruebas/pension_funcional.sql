-- Flujo de pensión: dietas, entregas y personal. Las líneas con "-- falla" deben dar ERROR.
-- P = administra la pensión · D = dueño del caballo · W = trabajador · X = extraño · V = veterinario del equipo de Trueno
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','p@x.com','{"full_name":"Paco Pensión"}'),
 ('00000000-0000-0000-0000-0000000000a2','d@x.com','{"full_name":"Diana Dueña"}'),
 ('00000000-0000-0000-0000-0000000000a3','w@x.com','{"full_name":"Wili Trabajador"}'),
 ('00000000-0000-0000-0000-0000000000a4','x@x.com','{"full_name":"Xavi Extraño"}'),
 ('00000000-0000-0000-0000-0000000000a5','v@x.com','{"full_name":"Vero Vet"}');
update public.profiles set phone = '5512345678' where id = '00000000-0000-0000-0000-0000000000a2';
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
-- Canela: la registró P y ya la aceptó D (P sigue administrando). Trueno: es de D, P no lo administra.
insert into public.horses (id, owner_id, name, owner_name) values
 ('11111111-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2','Canela','Diana'),
 ('11111111-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2','Trueno','Diana');
insert into public.horse_members (horse_id, role, user_id, accepted_at, can_manage) values
 ('11111111-0000-0000-0000-000000000001','pension','00000000-0000-0000-0000-0000000000a1', now(), true),
 ('11111111-0000-0000-0000-000000000002','veterinario','00000000-0000-0000-0000-0000000000a5', now(), false);

\echo '== P crea su pensión y mete a Canela'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000a1');
insert into public.stables (name) values ('Pensión Los Encinos');
select set_horse_stable('11111111-0000-0000-0000-000000000001', (select id from stables));
select set_horse_stable('11111111-0000-0000-0000-000000000002', (select id from stables)); -- falla: no administra a Trueno
update public.stables set admin_id = '00000000-0000-0000-0000-0000000000a4'; -- falla: no se puede cambiar el administrador
select name, admin_id = '00000000-0000-0000-0000-0000000000a1' as sigo_admin from stables;
\echo '== P captura la dieta, oculta al dueño'
insert into public.horse_diets (horse_id, morning, evening, owner_can_see) values ('11111111-0000-0000-0000-000000000001','2 kg avena','Alfalfa', false);
select owner_phone as tel_dueno_para_aviso, can_edit from horse_feed_info('11111111-0000-0000-0000-000000000001');
insert into public.feed_logs (horse_id, kind, item, quantity) values ('11111111-0000-0000-0000-000000000001','entrega','Avena','3 bultos');

\echo '== D (dueño) no ve la dieta oculta, ni puede editarla, ni cambiar la pensión directo'
select t_as('00000000-0000-0000-0000-0000000000a2');
select count(*) as dieta_vista_por_dueno_debe_0 from horse_diets;
select count(*) as entregas_vistas_por_dueno_debe_0 from feed_logs;
select count(*) as info_debe_0 from horse_feed_info('11111111-0000-0000-0000-000000000001');
insert into public.horse_diets (horse_id, morning) values ('11111111-0000-0000-0000-000000000002','x'); -- ok: Trueno no está en pensión
update public.horse_diets set morning = 'hackeado' where horse_id = '11111111-0000-0000-0000-000000000001';
update public.horses set stable_id = null where id = '11111111-0000-0000-0000-000000000001'; -- se ignora
reset role; select stable_id is not null as sigue_en_pension, place_name from horses where name = 'Canela';
select morning as dieta_sin_cambio from horse_diets where horse_id = '11111111-0000-0000-0000-000000000001';

\echo '== P deja que el dueño vea'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000a1');
update public.horse_diets set owner_can_see = true where horse_id = '11111111-0000-0000-0000-000000000001';
select t_as('00000000-0000-0000-0000-0000000000a2');
select count(*) as dieta_vista_por_dueno_debe_2 from horse_diets;

\echo '== W pide entrar'
select t_as('00000000-0000-0000-0000-0000000000a3');
reset role; select join_code as codigo from stables \gset
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000a3');
select name, my_status from stable_by_code(lower(:'codigo'));
select request_stable_join(:'codigo', 'Wili', '5599999999') is not null as pedido;
select request_stable_join(:'codigo', 'Wili', null) is not null as pedido_otra_vez_no_duplica;
select approve_stable_staff((select id from stable_staff)); -- falla: no es admin
select count(*) as tablero_pendiente_debe_0 from stable_board((select id from stables));
select count(*) as dietas_pendiente_debe_0 from horse_diets;
select status from my_stables();

\echo '== P aprueba'
select t_as('00000000-0000-0000-0000-0000000000a1');
select pending from my_stables();
select approve_stable_staff((select id from stable_staff));
select t_as('00000000-0000-0000-0000-0000000000a3');
select name, morning, evening from stable_board((select id from stables));
select count(*) as dietas_debe_1 from horse_diets;
select count(*) as fichas_debe_0 from horses;
update public.horse_diets set morning = 'nada';
select morning as w_no_edita from horse_diets;
insert into public.feed_logs (horse_id, kind, item, quantity) values ('11111111-0000-0000-0000-000000000001','agotado','Avena', null);
insert into public.feed_logs (horse_id, kind, item) values ('11111111-0000-0000-0000-000000000002','entrega','x'); -- falla: Trueno no es de la pensión
select owner_phone is null as w_no_ve_tel_del_dueno, can_log, can_edit from horse_feed_info('11111111-0000-0000-0000-000000000001');
insert into storage.objects (bucket_id, name, owner_id) values ('feed-photos', '11111111-0000-0000-0000-000000000001/a.jpg', '00000000-0000-0000-0000-0000000000a3');
insert into storage.objects (bucket_id, name, owner_id) values ('feed-photos', '11111111-0000-0000-0000-000000000002/a.jpg', '00000000-0000-0000-0000-0000000000a3'); -- falla
select count(*) as foto_caballo_visible from storage.objects where bucket_id = 'feed-photos';

\echo '== X (extraño) no ve nada'
select t_as('00000000-0000-0000-0000-0000000000a4');
select (select count(*) from stables) + (select count(*) from stable_staff) + (select count(*) from horse_diets) + (select count(*) from feed_logs)
     + (select count(*) from stable_board((select id from stables))) as todo_debe_0;
insert into public.feed_logs (horse_id, item) values ('11111111-0000-0000-0000-000000000001','x'); -- falla
select set_horse_stable('11111111-0000-0000-0000-000000000001', null); -- falla

\echo '== V (veterinario de Trueno) ve la dieta de Trueno, no la de Canela'
select t_as('00000000-0000-0000-0000-0000000000a5');
select h.name from horse_diets d join horses h on h.id = d.horse_id;

\echo '== P da de baja a W'
select t_as('00000000-0000-0000-0000-0000000000a1');
delete from stable_staff;
select t_as('00000000-0000-0000-0000-0000000000a3');
select count(*) as tablero_tras_baja_debe_0 from stable_board((select id from stables));
select count(*) as fotos_tras_baja_debe_0 from storage.objects;

\echo '== D saca a Canela de la pensión: ya edita la dieta ella'
select t_as('00000000-0000-0000-0000-0000000000a2');
select set_horse_stable('11111111-0000-0000-0000-000000000001', null);
select can_edit from horse_feed_info('11111111-0000-0000-0000-000000000001');
reset role;
