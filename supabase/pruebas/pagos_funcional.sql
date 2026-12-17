-- Pagos de la pensión. Las líneas con "-- falla" deben dar ERROR (o no cambiar nada).
-- P = administra la pensión · D = dueña de Canela (en la pensión) · W = trabajador aprobado · X = extraño
\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000e1','p@x.com','{"full_name":"Paco"}'),
 ('00000000-0000-0000-0000-0000000000e2','d@x.com','{"full_name":"Diana"}'),
 ('00000000-0000-0000-0000-0000000000e3','w@x.com','{"full_name":"Wili"}'),
 ('00000000-0000-0000-0000-0000000000e4','x@x.com','{"full_name":"Xavi"}');
create or replace function public.t_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
grant execute on function public.t_as(text) to anon, authenticated;
insert into public.stables (id, name, admin_id) values ('99999999-0000-0000-0000-000000000001', 'Pensión Los Encinos', '00000000-0000-0000-0000-0000000000e1');
insert into public.stable_staff (stable_id, user_id, status) values ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e3', 'aprobado');
insert into public.horses (id, owner_id, name, owner_name, sex, stable_id) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e2','Canela','Diana','yegua','99999999-0000-0000-0000-000000000001'),
 ('aaaaaaaa-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000e2','Trueno','Diana','semental', null);

\echo '== P pone la cuota de Canela: $3,500 desde hace 2 meses, vence en 2 días de cada mes'
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000e1');
insert into stable_fees (stable_id, horse_id, monthly_fee, due_day, start_month)
values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', 3500,
        least(28, extract(day from mx_today() + 2)::int), (date_trunc('month', mx_today()) - interval '2 month')::date);
insert into stable_fees (stable_id, horse_id, monthly_fee) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002', 1000); -- falla: Trueno no está en la pensión
select pension_sync();
select pension_sync(); -- dos veces no duplica
select count(*) filter (where due_date <= mx_today()) as vencidos, count(*) as total, sum(amount) as suma from stable_charges;
select concept, amount, due_date - mx_today() as dias from stable_charges order by due_date;
insert into stable_charges (stable_id, horse_id, concept, amount, due_date) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','Herraje', 600, mx_today());
insert into stable_charges (stable_id, horse_id, kind, period, concept, amount, due_date) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','mensualidad', date_trunc('month', mx_today() + 60)::date, 'Pensión falsa', 1, mx_today()); -- falla: las mensualidades las crea la base
insert into stable_payments (stable_id, horse_id, amount, method, created_by_name) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', 3500, 'efectivo', 'Paco');
select owed, next_due - mx_today() as dias_siguiente, next_amount, to_confirm from stable_billing('99999999-0000-0000-0000-000000000001');

\echo '== D (dueña) ve su cuenta, avisa que pagó con transferencia y no puede tocar nada más'
select t_as('00000000-0000-0000-0000-0000000000e2');
select horse_name, stable_name, owed, next_amount from my_pension_bills();
select count(*) as dueña_ve_cargos from stable_charges;
insert into stable_payments (stable_id, horse_id, amount, method, status, receipt_path, created_by_name) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', 3500, 'transferencia', 'por_confirmar', '99999999-0000-0000-0000-000000000001/aaaaaaaa-0000-0000-0000-000000000001/x.jpg', 'Diana');
insert into stable_payments (stable_id, horse_id, amount, method) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', 99999, 'efectivo'); -- falla: no puede registrar confirmado
update stable_payments set status = 'confirmado'; -- no cambia nada: no es administradora
update stable_fees set monthly_fee = 1; -- no cambia nada
update stable_charges set amount = 0; -- no cambia nada
delete from stable_charges; -- no borra
select count(*) as sigue_1_por_confirmar from stable_payments where status = 'por_confirmar';
select * from stable_billing('99999999-0000-0000-0000-000000000001'); -- debe salir vacío: solo para el administrador
select horse_name, owed, to_confirm from my_pension_bills();
select stable_name, i_admin, can_report, owner_phone is null as sin_telefono from horse_billing_info('aaaaaaaa-0000-0000-0000-000000000001');

\echo '== W (trabajador) y X (extraño) no ven nada de dinero'
select t_as('00000000-0000-0000-0000-0000000000e3');
select (select count(*) from stable_fees) + (select count(*) from stable_charges) + (select count(*) from stable_payments) as debe_0;
select count(*) as debe_0 from horse_billing_info('aaaaaaaa-0000-0000-0000-000000000001');
insert into stable_payments (stable_id, horse_id, amount, status) values ('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001', 10, 'por_confirmar'); -- falla
select t_as('00000000-0000-0000-0000-0000000000e4');
select count(*) as debe_0 from my_pension_bills();
select pension_balance('99999999-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001'); -- falla: función interna

\echo '== P confirma el pago de D; no se puede regresar a por confirmar'
select t_as('00000000-0000-0000-0000-0000000000e1');
select title from notifications order by created_at; -- P recibió "Pago por confirmar"
update stable_payments set status = 'confirmado' where status = 'por_confirmar';
update stable_payments set status = 'por_confirmar'; -- no cambia: sigue confirmado
update stable_payments set amount = 1; -- falla: el monto no se cambia (se borra y se registra otra vez)
select count(*) as confirmados_2, sum(amount) from stable_payments where status = 'confirmado' and confirmed_at is not null;
select owed from stable_billing('99999999-0000-0000-0000-000000000001');
update stable_charges set amount = 0 where concept = 'Herraje';
select owed as sin_herraje from stable_billing('99999999-0000-0000-0000-000000000001');

\echo '== Avisos de D (vencido de meses previos: no; se acerca: sí; confirmado: sí)'
select t_as('00000000-0000-0000-0000-0000000000e2');
select kind, title from notifications order by created_at;

\echo '== Si Canela sale de la pensión ya no se crean cargos, pero D sigue viendo su historial'
reset role;
update stable_charges set notified_soon = false where due_date > mx_today();
update horses set stable_id = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated; select t_as('00000000-0000-0000-0000-0000000000e1');
select pension_sync();
select count(*) as mismos_cargos from stable_charges;
select name, in_stable from stable_billing('99999999-0000-0000-0000-000000000001');
select t_as('00000000-0000-0000-0000-0000000000e2');
select horse_name, owed from my_pension_bills();
reset role;
