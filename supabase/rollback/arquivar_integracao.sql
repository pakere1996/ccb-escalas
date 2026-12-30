-- Alternativa à reversão por versão, apenas quando a integração está instalada.
-- Interromper clientes e gravações. Arquivar todas as tabelas e rotinas do app
-- numa única transação, sem sobrescrever um arquivo ou reabrir acessos antigos.
begin;
set local search_path = pg_catalog, public;
do $$
begin
  if to_regnamespace('ccb_archive_20261230000200') is not null then
    raise exception 'O arquivo de integração já existe.';
  end if;
end;
$$;

lock table public.ccb_orgs,public.ccb_people,public.ccb_memberships,public.ccb_grades,
  public.ccb_blocks,public.ccb_confirmations,public.ccb_reports,public.ccb_snapshots,public.ccb_audit,
  ccb_private.publications,ccb_private.published_slots,ccb_private.exchange_requests,
  ccb_private.team_configs in access exclusive mode;

revoke all on schema ccb_private from public,anon,authenticated;
alter function public.ccb_exchange(uuid,text,date,text,jsonb) set schema ccb_private;
alter function public.ccb_team_config(uuid,text,text,jsonb) set schema ccb_private;
alter function public.ccb_service_catalog(uuid) set schema ccb_private;
alter function public.ccb_common(uuid,text,jsonb) set schema ccb_private;
revoke all on all functions in schema ccb_private from public,anon,authenticated;

do $$
declare
  tabela text;
begin
  foreach tabela in array array['ccb_orgs','ccb_people','ccb_memberships','ccb_grades',
    'ccb_blocks','ccb_confirmations','ccb_reports','ccb_snapshots','ccb_audit'] loop
    execute format('alter table public.%I disable trigger user',tabela);
    execute format('alter table public.%I set schema ccb_private',tabela);
  end loop;
end;
$$;
revoke all on all tables in schema ccb_private from public,anon,authenticated;
alter schema ccb_private rename to ccb_archive_20261230000200;
commit;
