-- Deshace supabase/migrations/20261222000000_pagos_pension.sql
-- OJO: borra las cuotas, cargos y pagos capturados. Los comprobantes (fotos) se quedan en la carpeta
-- payment-receipts de Storage; bórralos desde el panel de Supabase si ya no los quieres.
drop policy if exists "Ver comprobantes de pago" on storage.objects;
drop policy if exists "Subir comprobantes de pago" on storage.objects;
drop policy if exists "Borrar comprobantes de pago" on storage.objects;
drop function if exists public.pension_sync();
drop function if exists public.stable_billing(uuid);
drop function if exists public.my_pension_bills();
drop function if exists public.horse_billing_info(uuid);
drop table if exists public.stable_payments;
drop table if exists public.stable_charges;
drop table if exists public.stable_fees;
drop function if exists public.pension_balance(uuid, uuid, date);
drop function if exists public.can_see_billing(uuid, uuid);
drop function if exists public.can_report_payment(uuid, uuid);
drop function if exists public.horse_in_stable(uuid, uuid);
drop function if exists public.stamp_fee();
drop function if exists public.stamp_payment();
drop function if exists public.notify_payment();
drop function if exists public.pension_due_date(date, int);
drop function if exists public.mx_today();
-- Los avisos de pagos que ya se mandaron se quedan en la lista de avisos de cada quien.
