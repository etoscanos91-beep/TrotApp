-- TrotApp · Pagos de la pensión (control de cobros, SIN cobrar dentro de la app)
-- 1) Cuota de cada caballo (stable_fees): cuánto paga al mes y qué día. La pone el administrador de la pensión.
-- 2) Cargos (stable_charges): cada mes se crea solo el cargo de la mensualidad (7 días antes de que venza).
--    El administrador también puede agregar cargos extra (herraje, medicinas…) o cambiar el monto de un mes.
-- 3) Pagos (stable_payments): el administrador registra lo que le pagan (efectivo, transferencia…) con foto del comprobante.
--    El dueño puede avisar "ya pagué" con su comprobante; queda "por confirmar" hasta que el administrador lo confirma.
-- 4) Avisos: al dueño le llega un aviso cuando faltan 3 días o menos y otro si se vence.
--    Los cargos y avisos se generan cuando alguien abre la app (función pension_sync), no hace falta nada más.
-- Lo ven: el administrador de la pensión y el dueño (o quien administra el caballo). El personal NO ve el dinero.
-- Solo agrega cosas nuevas. Para quitarlo: supabase/deshacer/20261222000000_pagos_pension_deshacer.sql

-- Fecha de hoy en México (la base de datos trabaja en hora UTC)
create or replace function public.mx_today()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Mexico_City')::date;
$$;

-- Día de vencimiento de un mes: si el día no existe (31 en febrero) se usa el último día del mes
create or replace function public.pension_due_date(month_start date, day int)
returns date language sql immutable set search_path = '' as $$
  select month_start + (least(day, extract(day from (month_start + interval '1 month' - interval '1 day'))::int) - 1);
$$;

-- ===== 1) Cuota de cada caballo =====
create table if not exists public.stable_fees (
  stable_id uuid not null references public.stables(id) on delete cascade,
  horse_id uuid not null references public.horses(id) on delete cascade,
  monthly_fee numeric(10,2) not null check (monthly_fee > 0 and monthly_fee < 1000000),
  due_day smallint not null default 1 check (due_day between 1 and 31),
  start_month date not null default date_trunc('month', now())::date check (extract(day from start_month) = 1),
  active boolean not null default true,
  notes text check (char_length(notes) <= 500),
  updated_at timestamptz not null default now(),
  primary key (horse_id, stable_id)
);
create index if not exists stable_fees_stable_idx on public.stable_fees(stable_id);

-- ===== 2) Cargos =====
create table if not exists public.stable_charges (
  id uuid primary key default gen_random_uuid(),
  stable_id uuid not null references public.stables(id) on delete cascade,
  horse_id uuid not null references public.horses(id) on delete cascade,
  kind text not null default 'extra' check (kind in ('mensualidad', 'extra')),
  period date,                                   -- mes que cubre (solo mensualidad), siempre día 1
  concept text not null check (char_length(concept) between 1 and 120),
  amount numeric(10,2) not null check (amount >= 0 and amount < 1000000),  -- 0 = ese mes no se cobra
  due_date date not null,
  notified_soon boolean not null default false,  -- ya se avisó que se acerca
  notified_late boolean not null default false,  -- ya se avisó que se venció
  created_at timestamptz not null default now(),
  check ((kind = 'mensualidad') = (period is not null))
);
create unique index if not exists stable_charges_month_uq on public.stable_charges(horse_id, stable_id, period) where kind = 'mensualidad';
create index if not exists stable_charges_horse_idx on public.stable_charges(horse_id, due_date);
create index if not exists stable_charges_stable_idx on public.stable_charges(stable_id, due_date);

-- ===== 3) Pagos =====
create table if not exists public.stable_payments (
  id uuid primary key default gen_random_uuid(),
  stable_id uuid not null references public.stables(id) on delete cascade,
  horse_id uuid not null references public.horses(id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0 and amount < 1000000),
  paid_on date not null default current_date,
  method text not null default 'efectivo' check (method in ('efectivo', 'transferencia', 'deposito', 'tarjeta', 'otro')),
  notes text check (char_length(notes) <= 500),
  receipt_path text check (char_length(receipt_path) <= 300),
  status text not null default 'confirmado' check (status in ('confirmado', 'por_confirmar')),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_by_name text check (char_length(created_by_name) <= 100),
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists stable_payments_horse_idx on public.stable_payments(horse_id, paid_on desc);
create index if not exists stable_payments_stable_idx on public.stable_payments(stable_id, paid_on desc);

-- ===== Funciones de acceso =====
-- ¿Puedo ver los cobros de este caballo en esta pensión? El administrador de la pensión,
-- o el dueño / quien administra el caballo (el personal de la pensión no ve el dinero).
create or replace function public.can_see_billing(sid uuid, hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_stable_admin(sid) or public.can_manage_horse(hid);
$$;
-- ¿Puede el dueño avisar que ya pagó? Sí, si el caballo tiene cuota o cargos en esa pensión
create or replace function public.can_report_payment(sid uuid, hid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_manage_horse(hid) and (
    exists (select 1 from public.stable_fees f where f.stable_id = sid and f.horse_id = hid)
    or exists (select 1 from public.stable_charges c where c.stable_id = sid and c.horse_id = hid));
$$;
-- ¿El caballo vive ahora en esta pensión?
create or replace function public.horse_in_stable(hid uuid, sid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.horses h where h.id = hid and h.stable_id = sid);
$$;
revoke execute on function public.can_see_billing(uuid, uuid), public.can_report_payment(uuid, uuid), public.horse_in_stable(uuid, uuid) from public, anon;
grant execute on function public.can_see_billing(uuid, uuid), public.can_report_payment(uuid, uuid), public.horse_in_stable(uuid, uuid) to authenticated;

-- ===== Reglas (RLS) =====
alter table public.stable_fees enable row level security;
alter table public.stable_charges enable row level security;
alter table public.stable_payments enable row level security;

-- Cuota: la ven el administrador y el dueño; solo el administrador la pone (y solo a caballos de su pensión)
drop policy if exists "Ver cuota" on public.stable_fees;
create policy "Ver cuota" on public.stable_fees for select to authenticated using (public.can_see_billing(stable_id, horse_id));
drop policy if exists "Administrador pone cuota" on public.stable_fees;
create policy "Administrador pone cuota" on public.stable_fees for insert to authenticated
  with check (public.is_stable_admin(stable_id) and public.horse_in_stable(horse_id, stable_id));
drop policy if exists "Administrador cambia cuota" on public.stable_fees;
create policy "Administrador cambia cuota" on public.stable_fees for update to authenticated
  using (public.is_stable_admin(stable_id)) with check (public.is_stable_admin(stable_id));
drop policy if exists "Administrador quita cuota" on public.stable_fees;
create policy "Administrador quita cuota" on public.stable_fees for delete to authenticated using (public.is_stable_admin(stable_id));

-- Cargos: los ve el administrador y el dueño. El administrador agrega extras, cambia montos y borra extras.
-- (Las mensualidades no se borran: si un mes no se cobra, se pone en $0; si no, se volvería a crear sola.)
drop policy if exists "Ver cargos" on public.stable_charges;
create policy "Ver cargos" on public.stable_charges for select to authenticated using (public.can_see_billing(stable_id, horse_id));
drop policy if exists "Administrador agrega cargo extra" on public.stable_charges;
create policy "Administrador agrega cargo extra" on public.stable_charges for insert to authenticated
  with check (kind = 'extra' and public.is_stable_admin(stable_id) and public.horse_in_stable(horse_id, stable_id));
drop policy if exists "Administrador cambia cargo" on public.stable_charges;
create policy "Administrador cambia cargo" on public.stable_charges for update to authenticated
  using (public.is_stable_admin(stable_id)) with check (public.is_stable_admin(stable_id));
drop policy if exists "Administrador borra cargo extra" on public.stable_charges;
create policy "Administrador borra cargo extra" on public.stable_charges for delete to authenticated
  using (kind = 'extra' and public.is_stable_admin(stable_id));

-- Pagos: los ve el administrador y el dueño.
--   * El administrador registra pagos (quedan confirmados) y confirma los que avisa el dueño.
--   * El dueño avisa que pagó: queda "por confirmar" y no cuenta hasta que el administrador lo confirma.
--   * Borrar: el administrador; el dueño solo su aviso mientras siga por confirmar.
drop policy if exists "Ver pagos" on public.stable_payments;
create policy "Ver pagos" on public.stable_payments for select to authenticated using (public.can_see_billing(stable_id, horse_id));
drop policy if exists "Registrar pago" on public.stable_payments;
create policy "Registrar pago" on public.stable_payments for insert to authenticated
  with check (created_by = (select auth.uid())
              and (receipt_path is null or split_part(receipt_path, '/', 1) = stable_id::text)
              and ((public.is_stable_admin(stable_id) and status = 'confirmado'
                    and (exists (select 1 from public.stable_fees f where f.stable_id = stable_payments.stable_id and f.horse_id = stable_payments.horse_id)
                         or exists (select 1 from public.stable_charges c where c.stable_id = stable_payments.stable_id and c.horse_id = stable_payments.horse_id)))
                   or (status = 'por_confirmar' and public.can_report_payment(stable_id, horse_id))));
drop policy if exists "Administrador confirma pago" on public.stable_payments;
create policy "Administrador confirma pago" on public.stable_payments for update to authenticated
  using (public.is_stable_admin(stable_id)) with check (public.is_stable_admin(stable_id));
drop policy if exists "Borrar pago" on public.stable_payments;
create policy "Borrar pago" on public.stable_payments for delete to authenticated
  using (public.is_stable_admin(stable_id) or (created_by = (select auth.uid()) and status = 'por_confirmar'));

-- ===== Permisos por columna =====
revoke all on public.stable_fees, public.stable_charges, public.stable_payments from anon;
revoke all on public.stable_fees, public.stable_charges, public.stable_payments from authenticated;
grant select, insert, delete on public.stable_fees to authenticated;
grant update (monthly_fee, due_day, start_month, active, notes) on public.stable_fees to authenticated;
grant select, insert, delete on public.stable_charges to authenticated;
grant update (concept, amount, due_date) on public.stable_charges to authenticated;
grant select, insert, delete on public.stable_payments to authenticated;
grant update (status) on public.stable_payments to authenticated;  -- solo para confirmar

-- La base pone la fecha de cambio de la cuota
create or replace function public.stamp_fee()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.start_month := date_trunc('month', new.start_month)::date;
  return new;
end $$;
revoke execute on function public.stamp_fee() from public, anon, authenticated;
drop trigger if exists stable_fees_stamp on public.stable_fees;
create trigger stable_fees_stamp before insert or update on public.stable_fees
  for each row execute function public.stamp_fee();

-- Un pago confirmado no regresa a "por confirmar"; al confirmarse se guarda cuándo
create or replace function public.stamp_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.confirmed_at := case when new.status = 'confirmado' then now() end;
    new.created_at := now();
  elsif new.status <> old.status then
    if old.status = 'confirmado' then new.status := 'confirmado'; else new.confirmed_at := now(); end if;
  end if;
  return new;
end $$;
revoke execute on function public.stamp_payment() from public, anon, authenticated;
drop trigger if exists stable_payments_stamp on public.stable_payments;
create trigger stable_payments_stamp before insert or update on public.stable_payments
  for each row execute function public.stamp_payment();

-- Avisos de pagos: al administrador cuando el dueño avisa que pagó; al dueño cuando se confirma
create or replace function public.notify_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare hname text; sname text; admin uuid;
begin
  select h.name into hname from public.horses h where h.id = new.horse_id;
  select s.name, s.admin_id into sname, admin from public.stables s where s.id = new.stable_id;
  if tg_op = 'INSERT' and new.status = 'por_confirmar' and admin is not null and admin <> new.created_by then
    insert into public.notifications (user_id, kind, title, body, link)
    values (admin, 'pago_por_confirmar', left('Pago por confirmar de ' || coalesce(hname, 'un caballo'), 160),
            left(coalesce(new.created_by_name, 'El dueño') || ' avisa que pagó $' || to_char(new.amount, 'FM999,999,990.00') || '. Revisa el comprobante y confírmalo.', 1000),
            '#/pagos/' || new.horse_id);
  elsif tg_op = 'UPDATE' and old.status = 'por_confirmar' and new.status = 'confirmado' and new.created_by <> admin then
    insert into public.notifications (user_id, kind, title, body, link)
    values (new.created_by, 'pago_confirmado', left('Pago confirmado de ' || coalesce(hname, 'tu caballo'), 160),
            left(coalesce(sname, 'La pensión') || ' confirmó tu pago de $' || to_char(new.amount, 'FM999,999,990.00') || '.', 1000),
            '#/pagos/' || new.horse_id);
  end if;
  return null;
end $$;
revoke execute on function public.notify_payment() from public, anon, authenticated;
drop trigger if exists stable_payments_notify on public.stable_payments;
create trigger stable_payments_notify after insert or update of status on public.stable_payments
  for each row execute function public.notify_payment();

-- ===== Crear cargos y avisos (se llama al abrir la app) =====
-- Para cada cuota activa de un caballo que sigue en la pensión, crea las mensualidades que falten
-- (desde el primer mes a cobrar hasta la que vence en los próximos 7 días) y avisa al dueño:
--   * "se acerca": cuando faltan 3 días o menos
--   * "vencido": al día siguiente de la fecha de pago, si todavía debe
-- Las mensualidades que ya estaban vencidas al poner la cuota no mandan aviso (para no llenar de avisos al dueño).
-- Solo toca lo que el usuario puede ver: pensiones que administra y caballos que administra.
create or replace function public.pension_sync()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); today date := public.mx_today(); r record; m date;
begin
  if uid is null then return; end if;
  for r in
    select f.*, h.owner_id, h.creator_role, h.name as horse_name
    from public.stable_fees f join public.horses h on h.id = f.horse_id and h.stable_id = f.stable_id
    where f.active and (public.is_stable_admin(f.stable_id) or public.can_manage_horse(f.horse_id))
  loop
    m := r.start_month;
    while public.pension_due_date(m, r.due_day) <= today + 7 loop
      insert into public.stable_charges (stable_id, horse_id, kind, period, concept, amount, due_date, notified_soon, notified_late)
      values (r.stable_id, r.horse_id, 'mensualidad', m,
              'Pensión de ' || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from m)::int] || ' ' || extract(year from m)::int,
              r.monthly_fee, public.pension_due_date(m, r.due_day),
              public.pension_due_date(m, r.due_day) < today, public.pension_due_date(m, r.due_day) < today)
      on conflict (horse_id, stable_id, period) where kind = 'mensualidad' do nothing;
      m := (m + interval '1 month')::date;
    end loop;
  end loop;

  -- Avisos al dueño (solo si el dueño ya está en TrotApp: creator_role vacío)
  -- "Se acerca": faltan 0 a 3 días y todavía debe algo
  with due as (
    update public.stable_charges c set notified_soon = true
    from public.horses h
    where h.id = c.horse_id and not c.notified_soon and c.amount > 0
      and c.due_date between today and today + 3
      and (public.is_stable_admin(c.stable_id) or public.can_manage_horse(c.horse_id))
    returning c.*, h.owner_id, h.creator_role, h.name as horse_name
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select d.owner_id, 'pago_proximo', left('Pago de pensión de ' || d.horse_name || (case when d.due_date = today then ': vence hoy' else ': vence el ' || to_char(d.due_date, 'DD/MM') end), 160),
         left(d.concept || ' · $' || to_char(d.amount, 'FM999,999,990.00') || ' en ' || coalesce(s.name, 'la pensión') || '.', 1000), '#/pagos/' || d.horse_id
  from due d join public.stables s on s.id = d.stable_id
  where d.creator_role is null and d.owner_id <> s.admin_id
    and public.pension_balance(d.stable_id, d.horse_id, d.due_date) > 0;

  -- "Vencido": ya pasó la fecha y debe algo
  with late as (
    update public.stable_charges c set notified_late = true, notified_soon = true
    from public.horses h
    where h.id = c.horse_id and not c.notified_late and c.amount > 0 and c.due_date < today
      and (public.is_stable_admin(c.stable_id) or public.can_manage_horse(c.horse_id))
    returning c.*, h.owner_id, h.creator_role, h.name as horse_name
  )
  insert into public.notifications (user_id, kind, title, body, link)
  select d.owner_id, 'pago_vencido', left('Pago de pensión vencido: ' || d.horse_name, 160),
         left(d.concept || ' venció el ' || to_char(d.due_date, 'DD/MM') || '. Debes $' ||
              to_char(public.pension_balance(d.stable_id, d.horse_id, today), 'FM999,999,990.00') || ' en ' || coalesce(s.name, 'la pensión') || '.', 1000),
         '#/pagos/' || d.horse_id
  from late d join public.stables s on s.id = d.stable_id
  where d.creator_role is null and d.owner_id <> s.admin_id
    and public.pension_balance(d.stable_id, d.horse_id, today) > 0;
end $$;

-- Lo que se debe de un caballo en una pensión hasta una fecha: cargos que vencen hasta ese día menos pagos confirmados.
-- (Negativo = saldo a favor)
create or replace function public.pension_balance(sid uuid, hid uuid, until date default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(c.amount) from public.stable_charges c
                   where c.stable_id = sid and c.horse_id = hid and c.due_date <= coalesce(until, public.mx_today())), 0)
       - coalesce((select sum(p.amount) from public.stable_payments p
                   where p.stable_id = sid and p.horse_id = hid and p.status = 'confirmado'), 0);
$$;

-- ===== Resúmenes que usa la app =====
-- Cobros de una pensión (solo su administrador): cada caballo con su cuota, lo que debe y el siguiente pago
create or replace function public.stable_billing(sid uuid)
returns table(horse_id uuid, name text, photo_path text, owner_name text, in_stable boolean,
              monthly_fee numeric, due_day smallint, active boolean, owed numeric, next_due date, next_amount numeric,
              oldest_unpaid date, to_confirm integer, last_paid date)
language sql stable security definer set search_path = '' as $$
  with hs as (
    select h.id, h.name, h.photo_path, h.owner_name, h.stable_id = sid as in_stable from public.horses h
    where h.stable_id = sid
       or exists (select 1 from public.stable_charges c where c.stable_id = sid and c.horse_id = h.id)
       or exists (select 1 from public.stable_fees f where f.stable_id = sid and f.horse_id = h.id)
  )
  select hs.id, hs.name, hs.photo_path, hs.owner_name, coalesce(hs.in_stable, false), f.monthly_fee, f.due_day, f.active,
         public.pension_balance(sid, hs.id),
         n.due_date, n.amount,
         (select min(c.due_date) from public.stable_charges c where c.stable_id = sid and c.horse_id = hs.id and c.due_date <= public.mx_today()
            and (select coalesce(sum(c2.amount), 0) from public.stable_charges c2 where c2.stable_id = sid and c2.horse_id = hs.id
                   and (c2.due_date, c2.created_at) <= (c.due_date, c.created_at))
              > (select coalesce(sum(p.amount), 0) from public.stable_payments p where p.stable_id = sid and p.horse_id = hs.id and p.status = 'confirmado')),
         (select count(*)::int from public.stable_payments p where p.stable_id = sid and p.horse_id = hs.id and p.status = 'por_confirmar'),
         (select max(p.paid_on) from public.stable_payments p where p.stable_id = sid and p.horse_id = hs.id and p.status = 'confirmado')
  from hs
  left join public.stable_fees f on f.stable_id = sid and f.horse_id = hs.id
  left join lateral (select c.due_date, c.amount from public.stable_charges c
                     where c.stable_id = sid and c.horse_id = hs.id and c.due_date > public.mx_today()
                     order by c.due_date limit 1) n on true
  where public.is_stable_admin(sid)
  order by coalesce(hs.in_stable, false) desc, hs.name;
$$;

-- Mis pagos de pensión (para el dueño): cada caballo que administro con cuota o cargos en alguna pensión
create or replace function public.my_pension_bills()
returns table(horse_id uuid, horse_name text, stable_id uuid, stable_name text, monthly_fee numeric, due_day smallint,
              owed numeric, next_due date, next_amount numeric, to_confirm integer)
language sql stable security definer set search_path = '' as $$
  with pairs as (
    select f.horse_id, f.stable_id from public.stable_fees f
    union select c.horse_id, c.stable_id from public.stable_charges c
  )
  select h.id, h.name, s.id, s.name, f.monthly_fee, f.due_day,
         public.pension_balance(s.id, h.id), n.due_date, n.amount,
         (select count(*)::int from public.stable_payments p where p.stable_id = s.id and p.horse_id = h.id and p.status = 'por_confirmar')
  from pairs x
  join public.horses h on h.id = x.horse_id
  join public.stables s on s.id = x.stable_id
  left join public.stable_fees f on f.stable_id = s.id and f.horse_id = h.id
  left join lateral (select c.due_date, c.amount from public.stable_charges c
                     where c.stable_id = s.id and c.horse_id = h.id and c.due_date > public.mx_today()
                     order by c.due_date limit 1) n on true
  where public.can_manage_horse(h.id) and s.admin_id <> (select auth.uid())
  order by h.name, s.name;
$$;

-- Datos de un caballo para la pantalla de pagos: pensiones donde tiene cobros, si soy el administrador
-- y (para el administrador) el WhatsApp del dueño para recordarle el pago
create or replace function public.horse_billing_info(hid uuid)
returns table(horse_id uuid, name text, photo_path text, owner_name text, stable_id uuid, stable_name text,
              in_stable boolean, i_admin boolean, can_report boolean, owner_phone text, admin_name text)
language sql stable security definer set search_path = '' as $$
  with ss as (
    select h.stable_id as sid from public.horses h where h.id = hid and h.stable_id is not null
    union select f.stable_id from public.stable_fees f where f.horse_id = hid
    union select c.stable_id from public.stable_charges c where c.horse_id = hid
  )
  select h.id, h.name, h.photo_path, h.owner_name, s.id, s.name, coalesce(h.stable_id = s.id, false),
         public.is_stable_admin(s.id), public.can_report_payment(s.id, h.id),
         case when public.is_stable_admin(s.id) then coalesce(
           (select nullif(m.phone, '') from public.horse_members m where m.horse_id = h.id and m.transfer_ownership and m.user_id is null limit 1),
           (select nullif(p.phone, '') from public.profiles p where p.id = h.owner_id and h.owner_id <> (select auth.uid()))) end,
         coalesce(nullif(ap.full_name, ''), 'el administrador')
  from ss join public.stables s on s.id = ss.sid
  join public.horses h on h.id = hid
  left join public.profiles ap on ap.id = s.admin_id
  where public.can_see_billing(s.id, h.id)
  order by coalesce(h.stable_id = s.id, false) desc, s.name;
$$;

revoke execute on function public.pension_sync(), public.pension_balance(uuid, uuid, date), public.stable_billing(uuid),
  public.my_pension_bills(), public.horse_billing_info(uuid) from public, anon;
grant execute on function public.pension_sync(), public.stable_billing(uuid),
  public.my_pension_bills(), public.horse_billing_info(uuid) to authenticated;
-- pension_balance solo se usa por dentro (no deja ver saldos de otros)
revoke execute on function public.pension_balance(uuid, uuid, date) from authenticated;

-- ===== Comprobantes de pago =====
-- payment-receipts/<id de la pensión>/<id del caballo>/<foto>  (privada, máx. 8 MB; foto o PDF)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 8388608,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;
drop policy if exists "Ver comprobantes de pago" on storage.objects;
create policy "Ver comprobantes de pago" on storage.objects for select to authenticated
  using (bucket_id = 'payment-receipts'
         and public.can_see_billing(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[2])::uuid));
drop policy if exists "Subir comprobantes de pago" on storage.objects;
create policy "Subir comprobantes de pago" on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts'
              and (public.is_stable_admin(((storage.foldername(name))[1])::uuid)
                   or public.can_report_payment(((storage.foldername(name))[1])::uuid, ((storage.foldername(name))[2])::uuid)));
drop policy if exists "Borrar comprobantes de pago" on storage.objects;
create policy "Borrar comprobantes de pago" on storage.objects for delete to authenticated
  using (bucket_id = 'payment-receipts' and (owner_id = (select auth.uid())::text
         or public.is_stable_admin(((storage.foldername(name))[1])::uuid)));
