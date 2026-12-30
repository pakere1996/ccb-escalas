-- Reversão conservadora de teste. Não sobrescreve arquivo anterior e não
-- reabre as permissões do legado. Interromper a escrita da aplicação antes.
begin;
create schema ccb_archive_20261229000100;
revoke all on schema ccb_archive_20261229000100 from public, anon, authenticated;

do $$
declare
  tabela text;
begin
  foreach tabela in array array['ccb_orgs','ccb_people','ccb_memberships','ccb_grades','ccb_blocks',
                               'ccb_confirmations','ccb_reports','ccb_snapshots','ccb_audit'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('alter table public.%I disable trigger user', tabela);
    execute format('alter table public.%I set schema ccb_archive_20261229000100', tabela);
  end loop;
end;
$$;

revoke execute on all functions in schema ccb_private from public, anon, authenticated;
revoke all on schema ccb_private from public, anon, authenticated;
alter schema ccb_private rename to ccb_private_archive_20261229000100;
commit;
