-- Executar a consulta inteira em uma sessão somente leitura, antes da migração.
-- Examina somente catálogos. Os privilégios indicados não avaliam o efeito da RLS.
-- A presença dos nomes esperados não certifica tipos ou o conteúdo das políticas.
with esperado(grupo, tabela, colunas, politicas, gatilhos) as (
  values
    ('legado','profiles',null,3,1),
    ('legado','events',null,4,1),
    ('legado','event_assignments',null,3,1),
    ('legado','scale_templates',null,2,1),
    ('legado','scale_positions',null,2,0),
    ('legado','notifications',null,3,0),
    ('legado','availabilities',null,2,1),
    ('etapa1','ccb_orgs','id name',1,0),
    ('etapa1','ccb_people','id org_id user_id name admin active',2,2),
    ('etapa1','ccb_memberships','id org_id person_id team manager starts_on ends_on',2,1),
    ('etapa1','ccb_grades','id org_id person_id grade active',2,1),
    ('etapa1','ccb_blocks','id org_id membership_id starts_on ends_on pattern weekdays excluded shift service uncertain cancelled updated_at',2,3),
    ('etapa1','ccb_confirmations','id org_id membership_id month confirmed_at needs_review',2,2),
    ('etapa1','ccb_reports','id org_id grade_id grade person_id date time service location teams teams_known details status updated_at',4,2),
    ('etapa1','ccb_snapshots','id org_id team month version assignments warnings updated_at',2,3),
    ('etapa1','ccb_audit','id org_id actor_id entity record_id action created_at changes',1,0),
    ('trocas','publications','id org_id team month snapshot_id snapshot_updated_at version published_at published_by revision',0,0),
    ('trocas','published_slots','id org_id publication_id membership_id date shift service post',0,0),
    ('trocas','exchange_requests','id org_id publication_id from_slot to_slot sender recipient requested_at status resolved_at resolved_by',0,0),
    ('integracao','team_configs','id org_id team revision setup access',0,0)
  union all
  select 'dyad', nome, null, null, null from unnest(array[
    'voluntarios','funcoes','postos','comum_congregacao','comum_cargo','tipos_servico',
    'dias_servico','eventos','necessidades_evento','escalas','indisponibilidades','trocas',
    'regras_rodizio','notificacoes','avisos','datas_bloqueadas',
    'dias_fixos','escala_posto','necessidades_cargo_dia_servico','necessidades_dia_servico',
    'servico_pontual_necessidades','servicos_pontuais','voluntario_posto'
  ]) as dyad(nome)
), ambiente as (
  select
    to_regnamespace('ccb_private') is not null as esquema_etapa1,
    to_regnamespace('ccb_archive_20261230000200') is not null as arquivo_integracao,
    exists (select from pg_catalog.pg_class where relnamespace=to_regnamespace('ccb_private')
      and relname='team_configs' and relkind='r') as integrada,
    a.id is not null as auth_users,
    (select oid from pg_catalog.pg_roles where rolname = 'anon') as anon,
    (select oid from pg_catalog.pg_roles where rolname = 'authenticated') as autenticado,
    coalesce((
      select case t.tgenabled when 'D' then 'desativado' when 'R' then 'replica' else 'ativo' end
      from pg_catalog.pg_trigger t
      where t.tgrelid = a.id and t.tgname = 'on_auth_user_created' and not t.tgisinternal
    ), 'ausente') as gatilho_auth_legado
  from (select (
    select oid from pg_catalog.pg_class
    where relnamespace = to_regnamespace('auth') and relname = 'users'
  ) as id) a
), inventario as (
  select e.grupo, e.tabela, c.oid is not null as presente, c.relrowsecurity as rls,
    -- Mesmas duas assinaturas e os mesmos sete nomes do preâmbulo da migração.
    exists (select from pg_catalog.pg_policy p where p.polrelid = c.oid and
      ((e.tabela = 'profiles' and p.polname = 'Users can view all profiles') or
       (e.tabela = 'availabilities' and p.polname = 'Everyone can view availabilities'))) as assinatura,
    (select count(*) from pg_catalog.pg_policy p where p.polrelid = c.oid) = e.politicas as numero_politicas_ok,
    (select count(*) from pg_catalog.pg_trigger t where t.tgrelid = c.oid and not t.tgisinternal
      and t.tgenabled in ('O','A')) = e.gatilhos + case
        when a.integrada and e.tabela in ('ccb_blocks','ccb_reports','ccb_snapshots') then 1 else 0 end
      and (not a.integrada or e.tabela not in ('ccb_blocks','ccb_reports','ccb_snapshots') or exists (
        select from pg_catalog.pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal
        and t.tgenabled in ('O','A') and t.tgname=case e.tabela
          when 'ccb_blocks' then 'ccb_check_block_type'
          when 'ccb_reports' then 'ccb_check_report_type'
          when 'ccb_snapshots' then 'ccb_validate_snapshot_profiles' end)) as numero_gatilhos_ok,
    string_to_array(e.colunas,' ') <@ array(
      select attname::text from pg_catalog.pg_attribute where attrelid = c.oid and attnum > 0 and not attisdropped
    ) as colunas_ok,
    has_any_column_privilege(a.anon,c.oid,'select,insert,update,references')
      or has_table_privilege(a.anon,c.oid,'delete,truncate,trigger') as acesso_anon,
    has_any_column_privilege(a.autenticado,c.oid,'select,insert,update,references')
      or has_table_privilege(a.autenticado,c.oid,'delete,truncate,trigger') as acesso_autenticado
  from esperado e cross join ambiente a
  left join pg_catalog.pg_class c on c.relname = e.tabela
    and c.relnamespace = to_regnamespace(case when e.grupo in ('trocas','integracao')
      then 'ccb_private' else 'public' end) and c.relkind in ('r','p')
), resumo as (
  select
    count(*) filter (where grupo='legado' and presente)::int as tabelas_legado,
    count(*) filter (where grupo='etapa1' and presente)::int as tabelas_etapa1,
    count(*) filter (where grupo='trocas' and presente)::int as tabelas_trocas,
    count(*) filter (where grupo='integracao' and presente)::int as tabelas_integracao,
    array_agg(tabela order by tabela) filter (where presente and grupo in ('trocas','integracao')
      and (not rls or not numero_politicas_ok or not numero_gatilhos_ok or not colunas_ok
        or acesso_anon or acesso_autenticado)) as privadas_divergentes,
    count(*) filter (where grupo='dyad' and presente)::int as tabelas_dyad,
    array_agg(tabela order by tabela) filter (where grupo='dyad' and presente) as nomes_dyad,
    bool_or(tabela='profiles' and assinatura) as politica_perfis,
    bool_or(tabela='availabilities' and assinatura) as politica_disponibilidades,
    array_agg(tabela order by tabela) filter (where presente and not rls) as sem_rls,
    array_agg(tabela order by tabela) filter (where presente and not numero_politicas_ok) as politicas_divergentes,
    array_agg(tabela order by tabela) filter (where presente and not numero_gatilhos_ok) as gatilhos_divergentes,
    array_agg(tabela order by tabela) filter (where presente and grupo='etapa1' and not colunas_ok) as colunas_faltando_etapa1,
    array_agg(tabela order by tabela) filter (where acesso_anon) as privilegios_anon,
    array_agg(tabela order by tabela) filter (where acesso_autenticado) as privilegios_autenticado,
    bool_or(grupo='etapa1' and presente and (
      not rls or not numero_politicas_ok or not numero_gatilhos_ok or not colunas_ok
    )) as etapa1_divergente
  from inventario
), rotinas(grupo,assinatura) as (
  values
    ('trocas','public.ccb_exchange(uuid,text,date,text,jsonb)'),
    ('integracao','public.ccb_team_config(uuid,text,text,jsonb)'),
    ('integracao','public.ccb_common(uuid,text,jsonb)'),
    ('integracao','public.ccb_service_catalog(uuid)')
), rpc as (
  select count(*) filter(where grupo='trocas' and p.oid is not null)::int as rpc_trocas,
    count(*) filter(where grupo='integracao' and p.oid is not null)::int as rpc_integracao,
    array_agg(assinatura order by assinatura) filter(where p.oid is not null and (
      not p.prosecdef or p.prorettype<>'jsonb'::regtype or
      has_function_privilege(a.anon,p.oid,'execute') is not false or
      has_function_privilege(a.autenticado,p.oid,'execute') is not true)) as rpc_divergentes
  from rotinas cross join ambiente a
  left join pg_catalog.pg_proc p on p.oid=to_regprocedure(assinatura)
), estado as (
  select *,tabelas_etapa1=9 and esquema_etapa1 and not etapa1_divergente as base_ok,
    tabelas_trocas=3 and rpc_trocas=1 and privadas_divergentes is null
      and rpc_divergentes is null as trocas_ok
  from resumo cross join ambiente cross join rpc
)
select
  case
    when tabelas_dyad>0 then 'possivel_legado_dyad'
    when tabelas_integracao=1 and rpc_integracao=3 and base_ok and trocas_ok then 'integracao_detectada'
    when tabelas_integracao>0 or rpc_integracao>0 then 'integracao_parcial_ou_divergente'
    when base_ok and trocas_ok then 'trocas_detectadas'
    when tabelas_trocas>0 or rpc_trocas>0 then 'trocas_parciais_ou_divergentes'
    when tabelas_etapa1=9 and esquema_etapa1 and not etapa1_divergente then 'etapa_1_detectada'
    when tabelas_etapa1>0 or esquema_etapa1 then 'etapa_1_parcial_ou_divergente'
    when arquivo_integracao and tabelas_legado=0 then 'integracao_arquivada'
    when tabelas_legado=0 then 'sem_tabelas_ccb'
    when tabelas_legado=7 and politica_perfis and politica_disponibilidades then 'legado_reconhecido'
    else 'legado_parcial_ou_divergente'
  end as cenario,
  auth_users, anon is not null and autenticado is not null as papeis_supabase,
  gatilho_auth_legado, esquema_etapa1, tabelas_legado, tabelas_etapa1,
  politica_perfis, politica_disponibilidades, sem_rls, politicas_divergentes,
  gatilhos_divergentes, colunas_faltando_etapa1, privilegios_anon, privilegios_autenticado,
  tabelas_dyad, nomes_dyad, tabelas_trocas, tabelas_integracao, privadas_divergentes,
  rpc_trocas, rpc_integracao, rpc_divergentes, arquivo_integracao
from estado;
