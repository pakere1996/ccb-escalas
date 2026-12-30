-- Interromper o uso da função antes de reverter. Preservar as publicações,
-- os pedidos e seus vínculos. A auditoria da etapa 1 continua intacta.
begin;
set local search_path = pg_catalog, public;
create schema ccb_archive_20261230000100;
revoke all on schema ccb_archive_20261230000100 from public, anon, authenticated;
revoke all on function public.ccb_exchange(uuid,text,date,text,jsonb) from public, anon, authenticated;
drop function public.ccb_exchange(uuid,text,date,text,jsonb);
revoke all on ccb_private.publications, ccb_private.published_slots, ccb_private.exchange_requests
  from public, anon, authenticated;
alter table ccb_private.publications set schema ccb_archive_20261230000100;
alter table ccb_private.published_slots set schema ccb_archive_20261230000100;
alter table ccb_private.exchange_requests set schema ccb_archive_20261230000100;
commit;
