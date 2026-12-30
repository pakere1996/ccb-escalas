-- Aceite do aplicativo coletivo. Somente na homologação vazia, após as três
-- migrações e antes de cadastrar contas. Executar o arquivo inteiro na mesma
-- sessão, em uma única requisição, como proprietário das tabelas do aplicativo.
-- A subtransação é desfeita antes do resultado, inclusive no caminho de êxito.
begin;
set local search_path = pg_catalog, public;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $aceite$
declare
  phase text := 'pré-requisitos';
  status text := 'REPROVADO';
  result_code text;
  table_name text;
  rel oid;
  proc oid;
  signature text;
  count_rows bigint;
  populated boolean;
  org_a uuid := gen_random_uuid();
  org_b uuid := gen_random_uuid();
  -- 1 administrador local, 2 e 3 participantes, 4 gestor, 5 e 6 graus,
  -- 7 administrador de outra comum, 8 inativo, 9 integrante de outra equipe.
  accounts uuid[] := array(select gen_random_uuid() from generate_series(1,9));
  persons uuid[] := array(select gen_random_uuid() from generate_series(1,9));
  links uuid[] := array(select gen_random_uuid() from generate_series(1,9));
  grade_m uuid := gen_random_uuid();
  grade_a uuid := gen_random_uuid();
  rest uuid := gen_random_uuid();
  month_start date := (date_trunc('month',now() at time zone 'America/Sao_Paulo') + interval '2 months')::date;
  profile jsonb;
  document jsonb;
  answer jsonb;
  source jsonb;
  agenda jsonb;
  proposal jsonb;
  attempt jsonb;
  success_marker boolean := false;
begin
  begin
    -- Verificar a ausência de registros sem listar conteúdo. Esta prova não
    -- se destina a projetos já usados, mesmo quando os dados são de teste.
    if auth.uid() is not null then
      phase := 'sessão já vinculada a uma conta';
      raise exception 'Use uma sessão de manutenção sem identidade de aplicativo.';
    end if;
    if exists (select from auth.users) then
      phase := 'ambiente ocupado em Auth';
      raise exception 'Use um projeto vazio.';
    end if;
    if current_user in ('anon','authenticated')
      or (select count(*) from pg_roles where rolname in ('anon','authenticated')
        and not rolsuper and not rolbypassrls) <> 2
      or to_regprocedure('auth.uid()') is null then
      raise exception 'Papéis ou função de sessão ausentes.';
    end if;
    phase := 'acesso às funções de sessão';
    if not has_schema_privilege('authenticated','auth','usage')
       or not has_schema_privilege('authenticated','ccb_private','usage')
       or not has_function_privilege('authenticated','auth.uid()','execute') then
      raise exception 'A função de sessão está inacessível.';
    end if;
    if exists (select from pg_tables where schemaname='public' and tablename in (
      'voluntarios','funcoes','postos','comum_congregacao','comum_cargo','tipos_servico',
      'dias_servico','eventos','necessidades_evento','escalas','indisponibilidades','trocas',
      'regras_rodizio','notificacoes','avisos','datas_bloqueadas','dias_fixos','escala_posto',
      'necessidades_cargo_dia_servico','necessidades_dia_servico','servico_pontual_necessidades',
      'servicos_pontuais','voluntario_posto','profiles','events','event_assignments',
      'scale_templates','scale_positions','notifications','availabilities'
    )) then
      phase := 'estrutura anterior presente';
      raise exception 'Use somente a instalação nova.';
    end if;
    foreach table_name in array array[
      'public.ccb_orgs','public.ccb_people','public.ccb_memberships','public.ccb_grades',
      'public.ccb_blocks','public.ccb_confirmations','public.ccb_reports','public.ccb_snapshots',
      'public.ccb_audit','ccb_private.team_configs','ccb_private.publications',
      'ccb_private.published_slots','ccb_private.exchange_requests'
    ] loop
      phase := 'estrutura e RLS de ' || table_name;
      rel := to_regclass(table_name);
      if not exists (select from pg_class where oid=rel and relkind='r' and relrowsecurity
        and relowner=(select oid from pg_roles where rolname=current_user)) then
        raise exception 'Confira a tabela, proprietário e RLS.';
      end if;
      -- Não disparar automações externas nem aceitar gatilhos alheios
      -- às migrações durante as operações com os cadastros fictícios.
      phase := 'gatilhos de ' || table_name;
      if exists (
        select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
        where t.tgrelid=rel and not t.tgisinternal and t.tgenabled in ('O','A')
          and (p.pronamespace<>to_regnamespace('ccb_private') or t.tgname not in (
            'ccb_keep_admin','ccb_block_guard','ccb_confirmation_guard','ccb_report_guard',
            'ccb_snapshot_guard','ccb_log','ccb_check_affected_months','ccb_validate_snapshot',
            'ccb_check_block_type','ccb_check_report_type','ccb_validate_snapshot_profiles'))
      ) then raise exception 'Gatilho externo ou não reconhecido.'; end if;
      -- Impede gravações simultâneas durante a prova de vazio.
      execute format('lock table %s in share row exclusive mode',rel::regclass);
      execute format('select exists(select from %s)',rel::regclass) into populated;
      if populated then
        phase := 'ambiente ocupado em ' || table_name;
        raise exception 'Use um projeto vazio.';
      end if;
      phase := 'privilégios de ' || table_name;
      if has_any_column_privilege('anon',rel,'select,insert,update,references')
        or has_table_privilege('anon',rel,'delete,truncate,trigger')
        or has_table_privilege('authenticated',rel,'delete,truncate,trigger')
        or (table_name like 'ccb_private.%'
          and has_any_column_privilege('authenticated',rel,'select,insert,update,references'))
        or (table_name like 'public.%' and not has_table_privilege('authenticated',rel,'select'))
        or (table_name in ('public.ccb_audit','public.ccb_orgs')
          and has_any_column_privilege('authenticated',rel,'insert,update')) then
        raise exception 'Permissões divergentes.';
      end if;
    end loop;
    foreach signature in array array['public.ccb_exchange(uuid,text,date,text,jsonb)',
      'public.ccb_team_config(uuid,text,text,jsonb)','public.ccb_service_catalog(uuid)',
      'public.ccb_common(uuid,text,jsonb)'] loop
      phase := 'função ' || signature;
      proc := to_regprocedure(signature);
      if not exists(select from pg_proc where oid=proc and prosecdef and prorettype='jsonb'::regtype)
        or has_function_privilege('anon',proc,'execute')
        or not has_function_privilege('authenticated',proc,'execute') then
        raise exception 'Assinatura ou privilégio de execução divergente.';
      end if;
    end loop;

    phase := 'identidades fictícias';
    -- A FK e as contas não são removidas. Adia-se exclusivamente a checagem
    -- desta FK até um fim de transação que jamais confirma os dados da prova.
    if not exists (select from pg_constraint where conname='ccb_people_user_id_fkey'
      and conrelid='public.ccb_people'::regclass and confrelid='auth.users'::regclass
      and contype='f' and convalidated and not condeferrable) then
      raise exception 'Confira o vínculo com o Auth.';
    end if;
    alter table public.ccb_people alter constraint ccb_people_user_id_fkey deferrable initially deferred;
    set constraints public.ccb_people_user_id_fkey deferred;
    insert into public.ccb_orgs(id,name) values (org_a,'Comum fictícia A'),(org_b,'Comum fictícia B');
    insert into public.ccb_people(id,org_id,user_id,name,admin) values
      (persons[1],org_a,accounts[1],'Administrador fictício A',true),
      (persons[7],org_b,accounts[7],'Administrador fictício B',true);

    phase := 'visitante';
    set local role anon;
    if current_user <> 'anon' then raise exception 'Não assumiu o papel de visitante.'; end if;
    begin
      perform 1 from public.ccb_people;
      raise exception 'Visitante conseguiu ler a equipe.';
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.ccb_service_catalog(org_a);
      raise exception 'Visitante conseguiu executar a função.';
    exception when insufficient_privilege then null;
    end;

    phase := 'cadastros administrativos';
    set local role authenticated;
    if current_user <> 'authenticated' or not row_security_active('public.ccb_people') then
      raise exception 'A sessão não exerce as políticas de linha.';
    end if;
    perform set_config('request.jwt.claim.sub',accounts[1]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[1])::text,true);
    if auth.uid() is distinct from accounts[1] then raise exception 'Sessão simulada incorreta.'; end if;
    insert into public.ccb_people(id,org_id,user_id,name,active)
      select persons[i],org_a,accounts[i],'Participante fictício ' || i,i<>8 from generate_series(2,9) i where i<>7;
    insert into public.ccb_memberships(id,org_id,person_id,team,manager)
      select links[i],org_a,persons[i],case when i=9 then 'som' else 'organistas' end,i=4
      from unnest(array[2,3,4,9]) i;
    insert into public.ccb_grades(id,org_id,person_id,grade) values
      (grade_m,org_a,persons[5],'ministerio'),(grade_a,org_a,persons[6],'administracao');
    if (select count(*) from public.ccb_people)<>8 or (select count(*) from public.ccb_orgs)<>1 then
      raise exception 'O cadastro administrativo não está isolado.';
    end if;
    begin
      insert into public.ccb_people(org_id,name,admin) values(org_b,'Teste de recusa',true);
      raise exception 'Uma conta conseguiu operar em outra congregação.';
    exception when insufficient_privilege then null;
    end;
    answer := public.ccb_common(org_a,'rename',jsonb_build_object('before','Comum fictícia A','name','Nome fictício'));
    if answer->>'name' is distinct from 'Nome fictício' then raise exception 'Alteração não confirmada.'; end if;

    phase := 'configuração da equipe';
    profile := '{"active":true,"posts":["apoio"],"week":[[0,1,2],[0,1,2],[0,1,2],[0,1,2],[0,1,2],[0,1,2],[0,1,2]],
      "solo":true,"limit":1,"start":"","end":"","skipFirst":false,"skipLast":false}'::jsonb;
    document := jsonb_build_object('revision',null,'setup',jsonb_build_object('team','organistas',
      'roles','[{"id":"musica","name":"Música","active":true,"posts":[{"id":"apoio","name":"Apoio","active":true}]}]'::jsonb,
      'schedule',null,'profiles',jsonb_build_array(profile||jsonb_build_object('membership_id',links[2]),
        profile||jsonb_build_object('membership_id',links[3]))),
      'access',jsonb_build_object('team','organistas','custom',jsonb_build_array('Ensaio fictício'),
      'members',jsonb_build_array(
        jsonb_build_object('membership_id',links[2],'services',jsonb_build_array('Ensaio fictício')),
        jsonb_build_object('membership_id',links[3],'services',jsonb_build_array('Ensaio fictício')))));
    answer := public.ccb_team_config(org_a,'organistas','save',document);
    if answer->>'revision' is null or answer is distinct from public.ccb_team_config(org_a,'organistas','read','{}') then
      raise exception 'O cadastro da equipe não persistiu dentro da sessão.';
    end if;
    begin
      perform public.ccb_team_config(org_a,'organistas','save',document);
      raise exception using errcode='ZT001',message='Não recusou a revisão antiga.';
    exception when raise_exception then null;
    end;

    phase := 'grau do Ministério';
    perform set_config('request.jwt.claim.sub',accounts[5]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[5])::text,true);
    if auth.uid() is distinct from accounts[5] then raise exception 'Sessão simulada incorreta.'; end if;
    insert into public.ccb_reports(org_id,grade_id,grade,person_id,date,service,teams,teams_known,status)
      values (org_a,grade_m,'ministerio',persons[5],month_start+1,'Ensaio fictício',array['organistas'],true,'approved');
    update public.ccb_reports set date=month_start+2 where person_id=persons[5];
    if not found then raise exception 'Autor não conseguiu remarcar.'; end if;
    begin
      insert into public.ccb_reports(org_id,grade_id,grade,person_id,date,service,teams,teams_known,status)
        values (org_a,grade_a,'administracao',persons[6],month_start+3,'Culto extra',array['som'],true,'approved');
      raise exception 'A pessoa conseguiu atuar em grau alheio.';
    exception when insufficient_privilege then null;
    end;

    phase := 'grau da Administração';
    perform set_config('request.jwt.claim.sub',accounts[6]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[6])::text,true);
    if auth.uid() is distinct from accounts[6] then raise exception 'Sessão simulada incorreta.'; end if;
    if exists(select from public.ccb_reports) then raise exception 'Acesso ao comunicado de outra pessoa.'; end if;
    insert into public.ccb_reports(org_id,grade_id,grade,person_id,date,service,teams,teams_known,status)
      values (org_a,grade_a,'administracao',persons[6],month_start+3,'Culto extra',array['som'],true,'approved');
    update public.ccb_reports set date=month_start+4 where person_id=persons[6];
    if not found then raise exception 'Autor não conseguiu remarcar.'; end if;
    if ccb_private.is_admin(org_a) then raise exception 'Grau administrativo elevou privilégios.'; end if;
    update public.ccb_people set admin=true where id=persons[6];
    if found then raise exception 'Houve elevação de privilégios.'; end if;

    phase := 'indisponibilidade e confirmação';
    perform set_config('request.jwt.claim.sub',accounts[2]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[2])::text,true);
    if auth.uid() is distinct from accounts[2] then raise exception 'Sessão simulada incorreta.'; end if;
    insert into public.ccb_blocks(id,org_id,membership_id,starts_on,ends_on,shift,service)
      values (rest,org_a,links[2],month_start+1,month_start+2,'morning','Ensaio fictício');
    insert into public.ccb_confirmations(org_id,membership_id,month) values(org_a,links[2],month_start);
    update public.ccb_blocks set shift='afternoon' where id=rest;
    if (select needs_review from public.ccb_confirmations where membership_id=links[2]) is not true then
      raise exception 'A edição não reabriu a resposta.';
    end if;
    begin
      insert into public.ccb_blocks(org_id,membership_id,starts_on) values(org_a,links[3],month_start+1);
      raise exception 'A pessoa conseguiu gravar no cadastro de outro vínculo.';
    exception when insufficient_privilege then null;
    end;
    phase := 'privacidade do outro integrante';
    perform set_config('request.jwt.claim.sub',accounts[3]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[3])::text,true);
    if auth.uid() is distinct from accounts[3] then raise exception 'Sessão simulada incorreta.'; end if;
    if exists(select from public.ccb_blocks) or exists(select from public.ccb_confirmations)
      or exists(select from public.ccb_audit) then raise exception 'Resposta privada exposta.'; end if;

    phase := 'gestão limitada à equipe';
    perform set_config('request.jwt.claim.sub',accounts[4]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[4])::text,true);
    if auth.uid() is distinct from accounts[4] then raise exception 'Sessão simulada incorreta.'; end if;
    if (select count(*) from public.ccb_blocks)<>1 or (select count(*) from public.ccb_reports)<>1
      or (select count(*) from public.ccb_people)<>3 then raise exception 'Visibilidade divergente para o gestor.'; end if;
    update public.ccb_blocks set cancelled=true where id=rest;
    if found then raise exception 'O gestor conseguiu editar a resposta de outro integrante.'; end if;
    begin
      perform public.ccb_team_config(org_a,'organistas','read','{}');
      raise exception using errcode='ZT001',message='Gestor acessou as fichas administrativas.';
    exception when raise_exception then null;
    end;

    phase := 'isolamento por congregação';
    perform set_config('request.jwt.claim.sub',accounts[7]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[7])::text,true);
    if auth.uid() is distinct from accounts[7] then raise exception 'Sessão simulada incorreta.'; end if;
    if (select count(*) from public.ccb_people)<>1 or exists(select from public.ccb_blocks)
      or exists(select from public.ccb_reports) or exists(select from public.ccb_audit where org_id=org_a)
      then raise exception 'Outra congregação visualizou registros.'; end if;
    begin
      perform public.ccb_team_config(org_a,'organistas','read','{}');
      raise exception using errcode='ZT001',message='Acesso à configuração de outra congregação.';
    exception when raise_exception then null;
    end;
    phase := 'conta inativa';
    perform set_config('request.jwt.claim.sub',accounts[8]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[8])::text,true);
    if auth.uid() is distinct from accounts[8] then raise exception 'Sessão simulada incorreta.'; end if;
    if exists(select from public.ccb_orgs) or exists(select from public.ccb_people) then
      raise exception 'Uma conta inativa conseguiu consultar dados.';
    end if;

    phase := 'referência de publicação';
    perform set_config('request.jwt.claim.sub',accounts[1]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[1])::text,true);
    if auth.uid() is distinct from accounts[1] then raise exception 'Sessão simulada incorreta.'; end if;
    insert into public.ccb_snapshots(org_id,team,month,version,assignments) values
      (org_a,'organistas',month_start,'Aceite fictício',jsonb_build_array(
        jsonb_build_object('membership_id',links[2],'date',month_start+5,'service','Ensaio fictício','shift','night','post','Apoio'),
        jsonb_build_object('membership_id',links[3],'date',month_start+12,'service','Ensaio fictício','shift','night','post','Apoio')))
      returning jsonb_build_object('snapshot_id',id,'updated_at',updated_at) into source;

    phase := 'privacidade da prévia';
    perform set_config('request.jwt.claim.sub',accounts[2]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[2])::text,true);
    if auth.uid() is distinct from accounts[2] then raise exception 'Sessão simulada incorreta.'; end if;
    if exists(select from public.ccb_snapshots) then raise exception 'Referência privada exposta.'; end if;
    begin
      perform public.ccb_exchange(org_a,'organistas',month_start,'publish',source);
      raise exception using errcode='ZT001',message='Participante publicou a escala.';
    exception when raise_exception then null;
    end;
    phase := 'publicação pelo administrador';
    perform set_config('request.jwt.claim.sub',accounts[1]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[1])::text,true);
    if auth.uid() is distinct from accounts[1] then raise exception 'Sessão simulada incorreta.'; end if;
    agenda := public.ccb_exchange(org_a,'organistas',month_start,'publish',source);
    if jsonb_array_length(agenda->'slots') is distinct from 2 or agenda->>'revision' is null then
      raise exception 'Publicação incompleta.';
    end if;
    phase := 'isolamento por equipe';
    perform set_config('request.jwt.claim.sub',accounts[9]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[9])::text,true);
    if auth.uid() is distinct from accounts[9] then raise exception 'Sessão simulada incorreta.'; end if;
    if public.ccb_service_catalog(org_a)->'organistas' is distinct from '[]'::jsonb then
      raise exception 'Catálogo de outra equipe exposto.';
    end if;
    begin
      perform public.ccb_exchange(org_a,'organistas',month_start,'read','{}');
      raise exception using errcode='ZT001',message='Participante acessou escala de outra equipe.';
    exception when raise_exception then null;
    end;

    phase := 'proposta de troca';
    perform set_config('request.jwt.claim.sub',accounts[2]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[2])::text,true);
    if auth.uid() is distinct from accounts[2] then raise exception 'Sessão simulada incorreta.'; end if;
    answer := public.ccb_exchange(org_a,'organistas',month_start,'read','{}');
    if answer#>>'{slots,0,mine}' is distinct from 'true'
      or answer#>>'{slots,1,mine}' is distinct from 'false'
      or jsonb_array_length(answer->'extras') is distinct from 1
      or (answer#>'{extras,0}') ?| array['details','grade','person_id']
      or (answer#>'{slots,1}') ?| array['membership_id','user_id','profile'] then
      raise exception 'Escala ou visibilidade dos dados divergente.';
    end if;
    proposal := public.ccb_exchange(org_a,'organistas',month_start,'offer',
      jsonb_build_object('revision',agenda->>'revision','from_slot',agenda#>>'{slots,0,id}',
        'to_slot',agenda#>>'{slots,1,id}'));
    attempt := jsonb_build_object('revision',agenda->>'revision','id',proposal#>>'{requests,0,id}');
    if proposal#>>'{requests,0,status}' is distinct from 'pending' then
      raise exception 'A proposta não ficou pendente.';
    end if;
    begin
      perform public.ccb_exchange(org_a,'organistas',month_start,'accept',attempt);
      raise exception using errcode='ZT001',message='O remetente aceitou a própria proposta.';
    exception when raise_exception then null;
    end;

    phase := 'bloqueio posterior à proposta';
    perform set_config('request.jwt.claim.sub',accounts[3]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[3])::text,true);
    if auth.uid() is distinct from accounts[3] then raise exception 'Sessão simulada incorreta.'; end if;
    insert into public.ccb_blocks(org_id,membership_id,starts_on,ends_on,shift)
      values (org_a,links[3],month_start+5,month_start+5,'night');
    begin
      perform public.ccb_exchange(org_a,'organistas',month_start,'accept',attempt);
      raise exception using errcode='ZT001',message='Troca indevida apesar do bloqueio.';
    exception when raise_exception then null;
    end;
    answer := public.ccb_exchange(org_a,'organistas',month_start,'read','{}');
    if answer->>'revision' is distinct from agenda->>'revision'
      or answer#>>'{requests,0,status}' is distinct from 'pending' then
      raise exception 'Mudança parcial na troca recusada.';
    end if;
    phase := 'aceite do destinatário';
    update public.ccb_blocks set cancelled=true where membership_id=links[3];
    answer := public.ccb_exchange(org_a,'organistas',month_start,'accept',attempt);
    if answer#>>'{requests,0,status}' is distinct from 'accepted'
      or answer#>>'{slots,0,mine}' is distinct from 'true'
      or answer#>>'{slots,1,mine}' is distinct from 'false'
      or answer->>'revision' is not distinct from agenda->>'revision' then
      raise exception 'Troca não efetuada.';
    end if;
    phase := 'auditoria da troca';
    perform set_config('request.jwt.claim.sub',accounts[1]::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',accounts[1])::text,true);
    if auth.uid() is distinct from accounts[1] then raise exception 'Sessão simulada incorreta.'; end if;
    select count(*) into count_rows from public.ccb_audit where entity='ccb_exchange' and action='accept'
      and actor_id=persons[3] and org_id=org_a;
    if count_rows<>1 then raise exception 'Autoria da troca divergente.'; end if;

    -- A exceção controlada desfaz inclusive o adiamento da FK, as identidades
    -- e os papéis, sem depender do suporte do cliente a múltiplos resultados.
    phase := 'cenários concluídos';
    success_marker := true;
    raise exception using errcode='ZT999',message='Descartar subtransação de aceite.';
  exception
    when sqlstate 'ZT999' then
      if success_marker then status := 'APROVADO'; result_code := '00000';
      else result_code := sqlstate; end if;
    when others then result_code := sqlstate;
  end;
  if success_marker then
    if exists(select from public.ccb_orgs)
      or not exists(select from pg_constraint where conrelid='public.ccb_people'::regclass
        and conname='ccb_people_user_id_fkey' and not condeferrable and convalidated) then
      status := 'REPROVADO'; result_code := 'ZT002'; phase := 'descarte da subtransação';
    end if;
  end if;
  perform set_config('ccb_aceite.resultado',status,true);
  perform set_config('ccb_aceite.etapa',phase,true);
  perform set_config('ccb_aceite.codigo',result_code,true);
  raise notice 'Aceite % | % | SQLSTATE %',status,phase,result_code;
end;
$aceite$;

select current_setting('ccb_aceite.resultado') as resultado,
  current_setting('ccb_aceite.etapa') as etapa,
  current_setting('ccb_aceite.codigo') as codigo;
rollback;
