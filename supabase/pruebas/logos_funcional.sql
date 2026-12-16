-- Logos de lugares. Las líneas con "-- falla" deben dar ERROR (o no cambiar nada).
-- P = administra el lugar · D = dueña de Canela (vive ahí) · X = extraño
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000b1','p@x.com','{"full_name":"Paco"}'),
 ('00000000-0000-0000-0000-0000000000b2','d@x.com','{"full_name":"Diana"}'),
 ('00000000-0000-0000-0000-0000000000b4','x@x.com','{"full_name":"Xavi"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
insert into public.horses (id, owner_id, name, owner_name) values ('22222222-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','Canela','Diana');
insert into public.horse_members (horse_id, role, user_id, accepted_at, can_manage) values
 ('22222222-0000-0000-0000-000000000001','pension','00000000-0000-0000-0000-0000000000b1', now(), true);

\echo '== P crea un hípico, mete a Canela y sube su logo'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000b1');
insert into public.stables (id, name, kind) values ('33333333-0000-0000-0000-000000000001', 'Hípico Las Lomas', 'hipico');
select set_horse_stable('22222222-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001');
insert into storage.objects (bucket_id, name) values ('place-logos', '33333333-0000-0000-0000-000000000001/logo-1.jpg');
update public.stables set logo_path = '33333333-0000-0000-0000-000000000001/logo-1.jpg';
update public.stables set logo_path = '99999999-0000-0000-0000-000000000001/robado.jpg'; -- falla: tiene que estar en su carpeta
update public.stables set kind = 'castillo'; -- falla: tipo no válido
select name, kind, logo_path from place_logos();

\echo '== D (dueña) ve el logo del lugar donde vive su caballo, pero no puede cambiarlo'
select t_as('00000000-0000-0000-0000-0000000000b2');
select name, logo_path is not null as ve_logo from place_logos();
update public.stables set logo_path = null; -- no cambia nada (no lo administra)
insert into storage.objects (bucket_id, name) values ('place-logos', '33333333-0000-0000-0000-000000000001/otro.jpg'); -- falla
delete from storage.objects where bucket_id = 'place-logos';

\echo '== X (extraño) no ve nada'
select t_as('00000000-0000-0000-0000-0000000000b4');
select count(*) as logos_debe_0 from place_logos();
reset role;
select logo_path is not null as logo_sigue, (select count(*) from storage.objects where bucket_id = 'place-logos') as archivos_debe_1 from public.stables;
