-- Fase 4. Após ccb_etapa1 e ccb_trocas, somente em homologação.
-- A configuração pertence a uma equipe da comum. Nenhum cadastro aqui concede
-- login, grau, administração, vínculo nem acesso às respostas dos integrantes.
begin;
set local search_path = pg_catalog, public;

alter table public.ccb_memberships drop constraint ccb_memberships_team_check,
  add constraint ccb_memberships_team_check check (team in ('som','porta','porteiros','organistas'));
alter table public.ccb_snapshots drop constraint ccb_snapshots_team_check,
  add constraint ccb_snapshots_team_check check (team in ('som','porta','porteiros','organistas'));
alter table public.ccb_reports drop constraint ccb_reports_teams_check,
  add constraint ccb_reports_teams_check check (teams <@ array['som','porta','porteiros','organistas']);
alter table ccb_private.publications drop constraint publications_team_check,
  add constraint publications_team_check check (team in ('som','porta','porteiros','organistas'));

create table ccb_private.team_configs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.ccb_orgs,
  team text not null check (team in ('som','porta','porteiros','organistas')),
  revision uuid not null default gen_random_uuid(),
  setup jsonb not null,
  access jsonb not null,
  unique (org_id,team)
);
alter table ccb_private.team_configs enable row level security;
revoke all on ccb_private.team_configs from public, anon, authenticated;

-- Funções privadas. Os defaults da primeira migração removem EXECUTE público.
create function ccb_private.object_shape(doc jsonb, required text[], optional text[] default '{}')
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(doc)='object' and doc ?& required
    and (doc-required-optional)='{}'::jsonb,false)
$$;

create function ccb_private.config_text(val jsonb, maximum int)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(val)='string' and length(val#>>'{}') between 1 and maximum
    and trim(val#>>'{}')=val#>>'{}' and val#>>'{}' !~ '[[:cntrl:]]',false)
$$;

create function ccb_private.config_key(val text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(translate(val,
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
    'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc')), '[^a-z0-9]', '', 'g')
$$;

create function ccb_private.config_integer(val jsonb, lo int, hi int)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(val)='number' and val::text ~ '^-?[0-9]+$'
    and val between to_jsonb(lo) and to_jsonb(hi),false)
$$;

create function ccb_private.config_date(val jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(val)='string' and (val#>>'{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    and (val#>>'{}')::date is not null,false)
$$;

create function ccb_private.config_period(doc jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select (doc->>'start'='' or ccb_private.config_date(doc->'start'))
     and (doc->>'end'='' or ccb_private.config_date(doc->'end'))
     and (doc->>'end'='' or doc->>'start' <= doc->>'end')
$$;

create function ccb_private.config_set(items jsonb, allowed text[])
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(items)='array' and (select count(*)=count(distinct value)
    and count(*)=count(*) filter(where jsonb_typeof(value)='string' and value#>>'{}'=any(allowed))
    from jsonb_array_elements(items)),false)
$$;

create function ccb_private.builtin_types()
returns text[] language sql immutable set search_path = '' as $$
  select array['Culto','R.J.M.','Ensaio local','Reunião de encarregados','Mocidade','Culto extra']
$$;

create function ccb_private.builtin_posts(team text)
returns text[] language sql immutable set search_path = '' as $$
  select case team when 'som' then array['Oficial','R.J.M.']
    when 'porta' then array['Principal','Lateral','Lateral (apoio)','R.J.M.']
    when 'porteiros' then array['Central','Lateral/banheiro','Pátio']
    when 'organistas' then array['Organista'] else '{}'::text[] end
$$;

create function ccb_private.check_team_config(org uuid, team_id text, cfg jsonb, perms jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  r jsonb;
  p jsonb;
  v jsonb;
  k text;
  qty integer;
  role_ids text[] := '{}';
  role_keys text[] := '{}';
  post_ids text[] := '{}';
  post_keys text[] := '{}';
  rule_ids text[] := '{}';
  members text[];
  used_members text[] := '{}';
  profile_ids uuid[] := '{}';
  types text[] := '{}';
  type_keys text[];
begin
  if not ccb_private.object_shape(cfg,array['team','roles','profiles','schedule'],array['gate'])
    or not ccb_private.object_shape(perms,array['team','custom','members'],array['inactive'])
    or cfg->>'team' is distinct from team_id or perms->>'team' is distinct from team_id
    or jsonb_typeof(cfg->'roles') <> 'array' or jsonb_array_length(cfg->'roles') > 32
    or jsonb_typeof(cfg->'profiles') <> 'array' or jsonb_array_length(cfg->'profiles') > 512
    or jsonb_typeof(perms->'members') <> 'array' or jsonb_array_length(perms->'members') > 512
    or jsonb_typeof(perms->'custom') <> 'array' or jsonb_array_length(perms->'custom') > 48
    or length(cfg::text)+length(perms::text)>1048576 then
    raise exception 'Configuração de equipe inválida.';
  end if;
  select coalesce(array_agg(m.id::text),'{}') into members
    from public.ccb_memberships m where m.org_id=org and m.team=team_id;

  if cfg ? 'gate' then
    r := cfg->'gate';
    if team_id<>'porteiros' or not ccb_private.object_shape(r,array['month','cycles','pairs','lastPair','pairForMeeting'])
       or (r->>'month' ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$') is not true
       or not ccb_private.object_shape(r->'cycles',array['0','1','4'])
       or jsonb_typeof(r->'pairs')<>'array' or jsonb_array_length(r->'pairs') not between 1 and 128
       or not ccb_private.config_integer(r->'lastPair',1,jsonb_array_length(r->'pairs'))
       or jsonb_typeof(r->'pairForMeeting')<>'boolean' then
      raise exception 'Configuração de porteiros inválida.';
    end if;
    for k,v in select key,value from jsonb_each(r->'cycles') loop
      if not ccb_private.object_shape(v,case when k='1' then array['order','last'] else array['order','last','fixed'] end)
        or not ccb_private.config_set(v->'order',members) or jsonb_array_length(v->'order') not between 4 and 128
        or not ccb_private.config_integer(v->'last',1,jsonb_array_length(v->'order'))
        or (k<>'1' and ((v->>'fixed'=any(members)) is not true or (v->'order') ? (v->>'fixed'))) then
        raise exception 'Confira as ordens e os reforços dos porteiros.';
      end if;
    end loop;
    for v in select value from jsonb_array_elements(r->'pairs') loop
      if not ccb_private.config_set(v,members) or jsonb_array_length(v)<>2 then
        raise exception 'Dupla mensal inválida.';
      end if;
    end loop;
  end if;

  -- Nomes próprios só aparecem na interface. Não há cópia do cadastro.
  select array_agg(ccb_private.config_key(s)) into type_keys
    from unnest(ccb_private.builtin_types() || array[
      'Outro','Culto oficial','Ensaio','Encarregados','Reunião encarregados','Reunião dos encarregados',
      'Reunião de mocidade','Reunião mocidade','Reunião de Jovens e Menores',
      'RJM Reunião de Jovens e Menores','Reunião de Jovens e Menores RJM']) s;
  for v in select value from jsonb_array_elements(perms->'custom') loop
    k := ccb_private.config_key(v#>>'{}');
    if not ccb_private.config_text(v,80) or k='' or k=any(type_keys)
      or k ~ '^ensaio(local)?e?culto(oficial)?$' or v#>>'{}' like '%+%' then
      raise exception 'Tipo de serviço inválido ou duplicado.';
    end if;
    types := array_append(types,v#>>'{}');
    type_keys := array_append(type_keys,k);
  end loop;
  if not ccb_private.config_set(coalesce(perms->'inactive','[]'),types) then
    raise exception 'Confira os tipos de serviço inativos.';
  end if;
  types := types || ccb_private.builtin_types();
  for v in select value from jsonb_array_elements(perms->'members') loop
    if not ccb_private.object_shape(v,array['membership_id','services'])
       or (v->>'membership_id'=any(members)) is not true or v->>'membership_id'=any(used_members)
       or not ccb_private.config_set(v->'services',types) then
      raise exception 'Confira os vínculos e serviços da equipe.';
    end if;
    used_members := array_append(used_members,v->>'membership_id');
  end loop;
  for r in select value from jsonb_array_elements(cfg->'roles') loop
    k := ccb_private.config_key(r->>'name');
    if not ccb_private.object_shape(r,array['id','name','active','posts'])
       or not ccb_private.config_text(r->'id',80) or r->>'id' !~ '^[a-zA-Z0-9_-]+$'
       or not ccb_private.config_text(r->'name',64) or k='' or k=any(role_keys) or r->>'id'=any(role_ids)
       or jsonb_typeof(r->'active')<>'boolean'
       or jsonb_typeof(r->'posts')<>'array' or jsonb_array_length(r->'posts')>32 then
      raise exception 'Cargo inválido ou duplicado.';
    end if;
    role_keys := array_append(role_keys,k);
    role_ids := array_append(role_ids,r->>'id');
    for p in select value from jsonb_array_elements(r->'posts') loop
      k := ccb_private.config_key(p->>'name');
      if not ccb_private.object_shape(p,array['id','name','active'])
         or not ccb_private.config_text(p->'id',80) or p->>'id' !~ '^[a-zA-Z0-9_-]+$'
         or not ccb_private.config_text(p->'name',64) or k='' or k=any(post_keys) or p->>'id'=any(post_ids)
         or jsonb_typeof(p->'active')<>'boolean' then
        raise exception 'Posto inválido ou duplicado.';
      end if;
      post_keys := array_append(post_keys,k);
      post_ids := array_append(post_ids,p->>'id');
    end loop;
  end loop;

  used_members := '{}';
  for p in select value from jsonb_array_elements(cfg->'profiles') loop
    if not ccb_private.object_shape(p,array['membership_id','active','posts','week','solo','limit','start','end','skipFirst','skipLast'],
      array['id','mainRole','joined'])
      or (p->>'membership_id'=any(members)) is not true or p->>'membership_id'=any(used_members)
      or (p ? 'id' and (not ccb_private.config_text(p->'id',36) or (p->>'id')::uuid=any(profile_ids)))
      or (p ? 'mainRole' and (jsonb_typeof(p->'mainRole')<>'string' or
        (p->>'mainRole'<>'' and not (p->>'mainRole'=any(role_ids)))))
      or (p ? 'joined' and p->'joined'<>'""' and not ccb_private.config_date(p->'joined'))
      or exists(select from unnest(array['active','solo','skipFirst','skipLast']) a where jsonb_typeof(p->a)<>'boolean')
      or not ccb_private.config_set(p->'posts',post_ids)
      or jsonb_typeof(p->'week')<>'array' or jsonb_array_length(p->'week')<>7
      or not ccb_private.config_integer(p->'limit',0,62) or ccb_private.config_period(p) is not true then
      raise exception 'Confira o perfil e o vínculo com a equipe.';
    end if;
    for v in select value from jsonb_array_elements(p->'week') loop
      if jsonb_typeof(v)<>'array' or not ('[0,1,2]'::jsonb @> v)
        or jsonb_array_length(v)<>(select count(distinct value) from jsonb_array_elements(v)) then
        raise exception 'Turnos inválidos para o dia da semana.';
      end if;
    end loop;
    used_members := array_append(used_members,p->>'membership_id');
    if p ? 'id' then profile_ids := array_append(profile_ids,(p->>'id')::uuid); end if;
  end loop;
  if cfg->'schedule'='null' then return; end if;
  if jsonb_typeof(cfg->'schedule')<>'array' or jsonb_array_length(cfg->'schedule')>100 then
    raise exception 'Lista de recorrências inválida.';
  end if;
  for r in select value from jsonb_array_elements(cfg->'schedule') loop
    if not ccb_private.object_shape(r,array['id','service','weekday','ordinal','time','active','start','end','interval','excluded','posts'])
      or not ccb_private.config_text(r->'id',80) or r->>'id' !~ '^[a-zA-Z0-9_-]+$' or r->>'id'=any(rule_ids)
      or (r->>'service'=any(types)) is not true
      or not ccb_private.config_integer(r->'weekday',0,6)
      or not ccb_private.config_integer(r->'ordinal',-1,5)
      or not ccb_private.config_integer(r->'interval',1,12)
      or (r->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') is not true
      or jsonb_typeof(r->'active')<>'boolean' or ccb_private.config_period(r) is not true
      or (r->>'interval'<>'1' and (r->>'ordinal'<>'0' or r->>'start'=''))
      or jsonb_typeof(r->'excluded')<>'array' or jsonb_array_length(r->'excluded')>100
      or exists(select from jsonb_array_elements(r->'excluded') where not ccb_private.config_date(value))
      or jsonb_array_length(r->'excluded')<>(select count(distinct value) from jsonb_array_elements(r->'excluded'))
      or jsonb_typeof(r->'posts')<>'array' or jsonb_array_length(r->'posts')>32
      or jsonb_array_length(r->'posts')<>(select count(distinct value->>'postId') from jsonb_array_elements(r->'posts')) then
      raise exception 'Confira o calendário da equipe.';
    end if;
    qty := 0;
    for p in select value from jsonb_array_elements(r->'posts') loop
      if not ccb_private.object_shape(p,array['postId','count']) or jsonb_typeof(p->'postId')<>'string'
        or (p->>'postId'=any(post_ids)) is not true or not ccb_private.config_integer(p->'count',1,12) then
        raise exception 'Posto ou quantidade inválida.';
      end if;
      qty := qty+(p->>'count')::integer;
    end loop;
    if qty>32 then raise exception 'Excesso de postos na recorrência.'; end if;
    rule_ids := array_append(rule_ids,r->>'id');
  end loop;
end;
$$;

-- O administrador pode corrigir apenas o nome. Não há cadastro, troca de
-- congregação nem transferência de vínculo ou de acesso nesta operação.
create function public.ccb_common(p_org uuid,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid;
  previous text;
  proposed text := p_input->>'name';
begin
  if p_action is distinct from 'rename' or not ccb_private.is_admin(p_org)
    or not ccb_private.object_shape(p_input,array['before','name'])
    or jsonb_typeof(p_input->'before')<>'string'
    or not ccb_private.config_text(p_input->'name',120) then
    raise exception 'Confira o nome e a permissão para alterar a congregação.';
  end if;
  select name into previous from public.ccb_orgs where id=p_org for no key update;
  select id into actor from public.ccb_people
    where org_id=p_org and user_id=auth.uid() and active and admin for share;
  if not found or previous is distinct from p_input->>'before' then
    raise exception 'O cadastro da congregação mudou. Atualize antes de salvar.';
  end if;
  if proposed<>previous then
    update public.ccb_orgs set name=proposed where id=p_org;
    insert into public.ccb_audit(org_id,actor_id,entity,record_id,action,changes)
      values(p_org,actor,'ccb_orgs',p_org,'update',jsonb_build_object(
        'before',jsonb_build_object('name',previous),'after',jsonb_build_object('name',proposed)));
  end if;
  return jsonb_build_object('id',p_org,'name',proposed);
end;
$$;
revoke all on function public.ccb_common(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ccb_common(uuid,text,jsonb) to authenticated;

-- Ler e salvar são operações administrativas. A revisão nula só cria a
-- configuração inicial. A mesma trava da publicação protege alterações.
create function public.ccb_team_config(p_org uuid,p_team text,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_cfg ccb_private.team_configs%rowtype;
  actor uuid;
begin
  if not ccb_private.is_admin(p_org) or p_team is null or p_team not in ('som','porta','porteiros','organistas')
     or p_action is null or p_action not in ('read','save') then
    raise exception 'Configuração restrita à administração da congregação.';
  end if;
  if p_action='save' then
    perform 1 from public.ccb_orgs where id=p_org for no key update;
  end if;
  select id into actor from public.ccb_people
    where org_id=p_org and user_id=auth.uid() and active and admin for share;
  if not found then raise exception 'Administrador indisponível.'; end if;
  select * into current_cfg from ccb_private.team_configs where org_id=p_org and team=p_team;
  if p_action='save' then
    if not ccb_private.object_shape(p_input,array['revision','setup','access'])
       or p_input->>'revision' is distinct from current_cfg.revision::text then
      raise exception 'Revisão divergente. Reabra a configuração antes de salvar.';
    end if;
    perform ccb_private.check_team_config(p_org,p_team,p_input->'setup',p_input->'access');
    -- Uma alteração no nome equivale a retirar o tipo anterior. Os registros
    -- antigos não devem perder a referência, mesmo em outro mês.
    if exists (
      select from jsonb_array_elements_text(current_cfg.access->'custom') old_type
      where not (p_input->'access'->'custom' ? old_type) and (
        exists (select from public.ccb_blocks b join public.ccb_memberships m
          on m.org_id=b.org_id and m.id=b.membership_id
          where b.org_id=p_org and m.team=p_team and b.service=old_type)
        or exists (select from public.ccb_reports r where r.org_id=p_org and r.service=old_type
          and (p_team=any(r.teams) or cardinality(r.teams)=0))
        or exists (select from public.ccb_snapshots s where s.org_id=p_org and s.team=p_team
          and s.assignments @> jsonb_build_array(jsonb_build_object('service',old_type)))
        or exists (select from ccb_private.published_slots s join ccb_private.publications p
          on s.publication_id=p.id and s.org_id=p.org_id where p.org_id=p_org and p.team=p_team and s.service=old_type)
      )
    ) then
      raise exception 'Tipo em uso. Arquive-o para preservar o histórico.';
    end if;
    insert into ccb_private.team_configs(org_id,team,setup,access) values
      (p_org,p_team,p_input->'setup',p_input->'access')
    on conflict(org_id,team) do update
      set setup=excluded.setup,access=excluded.access,revision=excluded.revision
    returning * into current_cfg;
    insert into public.ccb_audit(org_id,actor_id,entity,record_id,action,changes)
    values (p_org,actor,'ccb_team_configs',current_cfg.id,
      case when p_input->>'revision' is null then 'insert' else 'update' end,
      jsonb_build_object('after',jsonb_build_object('team',p_team,'revision',current_cfg.revision)));
  elsif p_input is distinct from '{}'::jsonb then
    raise exception 'Leitura de configuração inválida.';
  end if;
  return jsonb_build_object('revision',current_cfg.revision,'setup',current_cfg.setup,'access',current_cfg.access);
end;
$$;

create function ccb_private.active_types(perms jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(value order by ord),'{}') from jsonb_array_elements_text(perms->'custom')
    with ordinality as types(value,ord) where not (coalesce(perms->'inactive','[]') ? value)
$$;

-- Projeção mínima: participantes veem os tipos das suas equipes. Quem marca
-- serviços precisa das opções de todas as equipes, nunca das fichas.
create function public.ccb_service_catalog(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := ccb_private.actor(p_org);
  can_report boolean;
begin
  if actor is null then raise exception 'Acesso indisponível.'; end if;
  can_report := ccb_private.is_admin(p_org) or exists (
    select from public.ccb_grades where org_id=p_org and person_id=actor and active);
  return (
    select jsonb_object_agg(t.team, case when can_report or exists (
      select from public.ccb_memberships m where m.org_id=p_org and m.person_id=actor and m.team=t.team
        and m.starts_on<=ccb_private.today() and (m.ends_on is null or m.ends_on>=ccb_private.today())
    ) then ccb_private.active_types(c.access) else '{}'::text[] end)
    from unnest(array['som','porta','porteiros','organistas']) as t(team)
    left join ccb_private.team_configs c on c.org_id=p_org and c.team=t.team
  );
end;
$$;

-- O bloqueio é do vínculo. Um extra dirigido a várias equipes precisa
-- existir no catálogo de cada uma. Permitir cancelar um tipo desativado.
create function ccb_private.check_request_service()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipients text[];
begin
  if new.service is null or new.service=any(ccb_private.builtin_types())
    or new.service in ('Outro','Ensaio local + culto') then return new; end if;
  if tg_table_name='ccb_blocks' then
    if new.cancelled then return new; end if;
    if not ccb_private.is_admin(new.org_id) and not ccb_private.owns(new.org_id,new.membership_id) then
      raise exception 'Vínculo indisponível.';
    end if;
    select array[m.team] into recipients from public.ccb_memberships m
      where m.org_id=new.org_id and m.id=new.membership_id;
  else
    if new.status in ('cancelled','duplicate') then return new; end if;
    if not ccb_private.is_admin(new.org_id) and not ccb_private.may_report(new.org_id,new.person_id,new.grade_id) then
      raise exception 'Grau indisponível.';
    end if;
    recipients := new.teams;
  end if;
  if recipients is null or (cardinality(recipients)=0 and not exists (
      select from ccb_private.team_configs c where c.org_id=new.org_id
      and new.service=any(ccb_private.active_types(c.access))))
    or exists (select from unnest(recipients) t where not exists (
      select from ccb_private.team_configs c where c.org_id=new.org_id and c.team=t
      and new.service=any(ccb_private.active_types(c.access)))) then
    raise exception 'Serviço indisponível para as equipes selecionadas.';
  end if;
  return new;
end;
$$;
create trigger ccb_check_block_type before insert or update on public.ccb_blocks
  for each row execute function ccb_private.check_request_service();
create trigger ccb_check_report_type before insert or update on public.ccb_reports
  for each row execute function ccb_private.check_request_service();

revoke all on function public.ccb_team_config(uuid,text,text,jsonb),public.ccb_service_catalog(uuid)
  from public, anon, authenticated;
grant execute on function public.ccb_team_config(uuid,text,text,jsonb),public.ccb_service_catalog(uuid)
  to authenticated;

-- Mesma regra para referência, publicação e as duas direções de uma troca.
-- Sem configuração, os postos e serviços originais continuam disponíveis.
-- Um tipo ou posto novo sempre exige habilitação expressa do vínculo.
create function ccb_private.check_roster(org uuid, team_id text, assignments jsonb,
  changed uuid[] default null, changed_days date[] default null)
returns void language plpgsql set search_path = '' as $$
declare
  cfg jsonb;
  perms jsonb;
  standard_posts text[] := ccb_private.builtin_posts(team_id);
  standard_types text[] := ccb_private.builtin_types();
  active_custom text[];
  invalid boolean;
begin
  select c.setup,c.access into cfg,perms from ccb_private.team_configs c
    where c.org_id=org and c.team=team_id;
  active_custom := ccb_private.active_types(perms);
  if jsonb_array_length(assignments)>2000 then raise exception 'Excesso de designações.'; end if;
  with profiles as (
    select value->>'membership_id' as member, value as profile
    from jsonb_array_elements(cfg->'profiles')
  ), enabled as (
    select value->>'membership_id' as member, value->'services' as services
    from jsonb_array_elements(perms->'members')
  ), posts as (
    select p->>'name' as name,p->>'id' as id
    from jsonb_array_elements(cfg->'roles') r
    cross join lateral jsonb_array_elements(r->'posts') p
    where (r->>'active')::boolean and (p->>'active')::boolean
  ), slots as (
    select a.*,p.profile,h.services,posts.id as post_id,
      p.profile->'week'->(extract(dow from a.date)::int) as availability,
      count(*) over(partition by a.membership_id) as total,
      extract(day from a.date)::int-(extract(dow from a.date)=0)::int as saturday,
      extract(day from (date_trunc('month',a.date)+interval '1 month - 1 day'))::int as last_day
    from jsonb_to_recordset(assignments) as a(membership_id uuid,date date,shift text,service text,post text)
    left join profiles p on p.member=a.membership_id::text
    left join enabled h on h.member=a.membership_id::text
    left join posts on posts.name=a.post
  )
  select exists (
    select from slots s
    where (changed is null or (s.membership_id=any(changed) and s.date=any(changed_days))
      or (s.date=any(changed_days) and s.profile->>'solo'='false'))
      and (
        (team_id<>'porta' or s.total<=4)
        and (cfg is null or s.post_id is not null)
        and ((s.profile is null and s.post=any(standard_posts)) or
          (s.profile is not null and s.profile->'posts' ? s.post_id))
        and (s.post<>'R.J.M.' or s.service='R.J.M.')
        and case
          when s.service='Ensaio local + culto' then s.services is null or
            (s.services ? 'Culto' and (team_id='porta' or s.services ? 'Ensaio local'))
          when s.service=any(standard_types) or s.service='Outro' then s.services is null or s.services ? s.service
          else s.service=any(active_custom) and s.services ? s.service
        end
        and (s.profile is null or (
          s.profile->>'active'='true'
          and (nullif(s.profile->>'joined','') is null or (s.profile->>'joined')::date<=s.date)
          and (s.profile->>'start'='' or nullif(s.profile->>'start','')::date<=s.date)
          and (s.profile->>'end'='' or nullif(s.profile->>'end','')::date>=s.date)
          and (s.profile->>'limit'='0' or s.total<=(s.profile->>'limit')::int)
          and (extract(dow from s.date) not in (0,6) or (
            (s.profile->>'skipFirst'='false' or s.saturday>=7)
            and (s.profile->>'skipLast'='false' or s.saturday+7<=s.last_day)))
          and s.availability @> case
            when s.shift='all' then '[0,1,2]'::jsonb
            when s.service='Ensaio local + culto' then '[1,2]'::jsonb
            when s.shift='morning' then '[0]'::jsonb
            when s.shift='afternoon' then '[1]'::jsonb
            when s.shift='night' then '[2]'::jsonb end
          and (s.profile->>'solo'='true' or exists (
            select from slots x where x.membership_id<>s.membership_id
              and (x.date,x.service,x.shift)=(s.date,s.service,s.shift)
              and (x.profile is null or x.profile->>'solo'='true')
              and (team_id<>'porta' or s.post<>'Lateral (apoio)' or x.post='Lateral')
          ))
        ))
      ) is not true
  ) into invalid;
  if invalid then
    raise exception 'Confira as habilitações e a disponibilidade para a equipe, o posto e o serviço.';
  end if;
end;
$$;

-- Preservar a validação prévia de competência, campos e vínculos. Esta
-- verificação adicional lê somente os cadastros da própria congregação.
create function ccb_private.check_snapshot_profiles()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (auth.uid() is not null or current_setting('role') in ('authenticated','anon'))
     and not ccb_private.is_admin(new.org_id) then
    raise exception 'Referência indisponível.';
  end if;
  perform ccb_private.check_roster(new.org_id,new.team,new.assignments);
  return new;
end;
$$;
create trigger ccb_validate_snapshot_profiles before insert or update on public.ccb_snapshots
  for each row execute function ccb_private.check_snapshot_profiles();

revoke all on function ccb_private.object_shape(jsonb,text[],text[]),ccb_private.config_text(jsonb,int),
  ccb_private.config_key(text),ccb_private.config_integer(jsonb,int,int),ccb_private.config_date(jsonb),
  ccb_private.config_period(jsonb),ccb_private.config_set(jsonb,text[]),ccb_private.builtin_types(),
  ccb_private.builtin_posts(text),ccb_private.check_team_config(uuid,text,jsonb,jsonb),
  ccb_private.active_types(jsonb),ccb_private.check_request_service(),
  ccb_private.check_roster(uuid,text,jsonb,uuid[],date[]),ccb_private.check_snapshot_profiles()
  from public,anon,authenticated;

-- Manter a API de trocas, suas travas, revisões e projeções de leitura.
-- A lista de equipes e as validações novas são aplicadas nesta versão.
create or replace function public.ccb_exchange(p_org uuid,p_team text,p_month date,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := ccb_private.actor(p_org);
  is_admin boolean;
  member_id uuid;
  pub ccb_private.publications%rowtype;
  source public.ccb_snapshots%rowtype;
  req ccb_private.exchange_requests%rowtype;
  offered ccb_private.published_slots%rowtype;
  wanted ccb_private.published_slots%rowtype;
  expected text[];
  today date := ccb_private.today();
  audit_id uuid;
  matched bigint;
begin
  if actor_id is null or p_team is null or p_team not in ('som','porta','porteiros','organistas')
     or p_month is null or extract(day from p_month) is distinct from 1 then
    raise exception 'Acesso ou competência inválida.';
  end if;

  expected := case p_action
    when 'read' then array[]::text[]
    when 'publish' then array['snapshot_id','updated_at']
    when 'offer' then array['revision','from_slot','to_slot']
    when 'accept' then array['revision','id']
    when 'decline' then array['revision','id']
    when 'cancel' then array['revision','id']
  end;
  if expected is null or jsonb_typeof(p_input) is distinct from 'object'
     or not (p_input ?& expected) or p_input - expected <> '{}'::jsonb
     or exists (select from jsonb_each(p_input) where jsonb_typeof(value) <> 'string') then
    raise exception 'Confira a ação e os dados da troca.';
  end if;

  -- Todas as escritas passam por esta função. Serializar por congregação
  -- inclui o caso de duas equipes que compartilham um integrante.
  if p_action = 'read' then
    perform 1 from public.ccb_orgs where id = p_org for share;
  else
    perform 1 from public.ccb_orgs where id = p_org for no key update;
  end if;
  select p.admin into is_admin from public.ccb_people p
    where p.id = actor_id and p.org_id = p_org and p.active and p.user_id = auth.uid() for share;
  select m.id into member_id from public.ccb_memberships m
    where m.org_id = p_org and m.person_id = actor_id and m.team = p_team
      and m.starts_on <= today and (m.ends_on is null or m.ends_on >= today) for share;
  if is_admin is null or (member_id is null and not is_admin)
     or (p_action = 'publish' and not is_admin)
     or (p_action not in ('read','publish') and member_id is null) then
    raise exception 'Acesso negado para esta equipe ou ação.';
  end if;

  select * into pub from ccb_private.publications
    where org_id = p_org and team = p_team and month = p_month;
  if p_action = 'publish' then
    if pub.id is not null then
      raise exception 'Já há uma escala publicada neste mês. A publicação existente foi preservada.';
    end if;
    select * into source from public.ccb_snapshots s
      where s.org_id = p_org and s.team = p_team and s.month = p_month
        and s.id = (p_input->>'snapshot_id')::uuid
        and s.updated_at = (p_input->>'updated_at')::timestamptz for share;
    if source.id is null or jsonb_array_length(source.assignments) = 0 then
      raise exception 'Referência ausente, vazia ou alterada. Confira a versão atual.';
    end if;
    perform ccb_private.check_roster(p_org,p_team,source.assignments);
    insert into ccb_private.publications
      (org_id,team,month,snapshot_id,snapshot_updated_at,version,published_by)
      values (p_org,p_team,p_month,source.id,source.updated_at,source.version,actor_id)
      returning * into pub;
    -- O vínculo pode ter mudado desde a leitura da planilha.
    insert into ccb_private.published_slots
      (org_id,publication_id,membership_id,date,shift,service,post)
      select p_org,pub.id,m.id,a.date,a.shift,a.service,a.post
      from jsonb_to_recordset(source.assignments)
        as a(membership_id uuid,date date,shift text,service text,post text)
      join public.ccb_memberships m on m.id = a.membership_id and m.org_id = p_org and m.team = p_team
      join public.ccb_people p on p.id = m.person_id and p.org_id = p_org and p.active
      where a.date >= p_month and a.date < p_month + interval '1 month'
        and m.starts_on <= a.date and (m.ends_on is null or m.ends_on >= a.date)
      for share of m,p;
    get diagnostics matched = row_count;
    if matched <> jsonb_array_length(source.assignments) then
      raise exception 'Confira os vínculos e as datas antes de publicar.';
    end if;
    audit_id := pub.id;
  elsif p_action <> 'read' then
    if pub.id is null or pub.revision is distinct from (p_input->>'revision')::uuid then
      raise exception 'Escala ausente ou alterada. Atualize a tela antes de continuar.';
    end if;
    if p_action = 'offer' then
      req.from_slot := (p_input->>'from_slot')::uuid;
      req.to_slot := (p_input->>'to_slot')::uuid;
      req.sender := member_id;
    else
      select * into req from ccb_private.exchange_requests r
        where r.publication_id = pub.id and r.id = (p_input->>'id')::uuid and r.status = 'pending'
          and case when p_action = 'cancel' then r.sender else r.recipient end = member_id
        for update;
      if req.id is null then
        raise exception 'Pedido indisponível para esta ação.';
      end if;
    end if;
  end if;

  if p_action in ('offer','accept') then
    select * into offered from ccb_private.published_slots
      where publication_id = pub.id and id = req.from_slot for update;
    select * into wanted from ccb_private.published_slots
      where publication_id = pub.id and id = req.to_slot for update;
    if offered.id is null or wanted.id is null or offered.membership_id <> req.sender
       or (p_action = 'accept' and wanted.membership_id <> req.recipient)
       or offered.membership_id = wanted.membership_id
       or offered.date = wanted.date or least(offered.date,wanted.date) <= today
       or (offered.shift,offered.service,offered.post) <> (wanted.shift,wanted.service,wanted.post) then
      raise exception 'Confira os responsáveis, as datas futuras, o turno, o serviço e o posto.';
    end if;
    req.recipient := wanted.membership_id;
    if exists (
      select from ccb_private.exchange_requests r
      join ccb_private.published_slots a on a.id = r.from_slot
      join ccb_private.published_slots b on b.id = r.to_slot
      where r.publication_id = pub.id and r.status = 'pending' and r.id is distinct from req.id
        and least(a.date,b.date) > today
        and (r.from_slot in (offered.id,wanted.id) or r.to_slot in (offered.id,wanted.id))
    ) then
      raise exception 'Uma dessas designações já está em um pedido pendente.';
    end if;

    -- O gatilho de ccb_blocks também bloqueia o vínculo para escrever.
    -- A consulta seguinte vê as alterações concluídas antes desse bloqueio.
    perform 1 from public.ccb_memberships m
      join public.ccb_people p on p.org_id = m.org_id and p.id = m.person_id
      where m.org_id = p_org and m.team = p_team and m.id in (req.sender,req.recipient)
        and p.active and p.user_id is not null and m.starts_on <= today
        and (m.ends_on is null or m.ends_on >= greatest(offered.date,wanted.date))
      order by m.id for share of m,p;
    get diagnostics matched = row_count;
    if matched <> 2 then
      raise exception 'Troca indisponível para essas designações.';
    end if;

    if exists (
      select from public.ccb_memberships m
      join public.ccb_memberships other on other.org_id = p_org and other.person_id = m.person_id
      join ccb_private.published_slots s on s.org_id = p_org and s.membership_id = other.id
      where m.id in (req.sender,req.recipient) and m.org_id = p_org
        and s.date in (offered.date,wanted.date) and s.id not in (offered.id,wanted.id)
    ) or exists (
      -- month_effect inclui períodos, repetição, exceções e cancelamentos.
      -- Uma incerteza ou um turno indefinido também impede a troca.
      select from (values (req.sender,wanted.date),(req.recipient,offered.date)) as dest(member_id,d)
      join public.ccb_blocks b on b.membership_id = dest.member_id and b.org_id = p_org
      where (ccb_private.month_effect(b,p_month)->3) @> jsonb_build_array(dest.d)
        and case
        when offered.shift='all' then b.service is null or b.service=offered.service or
          (offered.service='Ensaio local + culto' and b.service in ('Ensaio local','Culto'))
        when offered.service = 'Ensaio local + culto' then
          ((b.service is null or b.service in (offered.service,'Ensaio local')) and b.shift in ('all','afternoon'))
          or ((b.service is null or b.service in (offered.service,'Culto')) and b.shift in ('all','night'))
        else
          (b.service is null or b.service = offered.service)
          and (b.shift = 'all' or offered.shift = 'all' or b.shift = offered.shift)
        end
    ) then
      raise exception 'Troca indisponível para essas designações.';
    end if;

    -- Simular a composição final. Alterações posteriores à proposta
    -- também impedem o aceite antes de gravar qualquer troca.
    perform ccb_private.check_roster(p_org,p_team,(
      select jsonb_agg(jsonb_build_object(
        'membership_id',case s.id when offered.id then req.recipient
          when wanted.id then req.sender else s.membership_id end,
        'date',s.date,'shift',s.shift,'post',s.post,'service',s.service))
      from ccb_private.published_slots s where s.publication_id=pub.id
    ),array[req.sender,req.recipient],array[offered.date,wanted.date]);

    if p_action = 'offer' then
      insert into ccb_private.exchange_requests(org_id,publication_id,from_slot,to_slot,sender,recipient)
        values (p_org,pub.id,offered.id,wanted.id,req.sender,req.recipient) returning * into req;
    else
      update ccb_private.published_slots
        set membership_id = case when id = offered.id then req.recipient else req.sender end
        where publication_id = pub.id and id in (offered.id,wanted.id);
      update ccb_private.publications set revision = gen_random_uuid()
        where id = pub.id returning * into pub;
    end if;
  end if;

  if p_action in ('accept','decline','cancel') then
    update ccb_private.exchange_requests
      set status = case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'cancelled' end,
          resolved_by = actor_id, resolved_at = clock_timestamp()
      where id = req.id;
  end if;
  if p_action <> 'read' then
    insert into public.ccb_audit(org_id,actor_id,entity,record_id,action,changes)
      values (p_org,actor_id,'ccb_exchange',coalesce(audit_id,req.id),p_action,
        jsonb_build_object('after',jsonb_build_object('team',p_team,'month',p_month,
          'publication_id',pub.id,'revision',pub.revision)));
  end if;

  return jsonb_build_object(
    'revision',pub.revision,'version',pub.version,'published_at',pub.published_at,
    -- O mês selecionado para responder não limita a próxima designação pessoal.
    -- O vínculo precisa valer hoje e no dia do serviço, mesmo após uma troca.
    'next',(
      select jsonb_build_object(
        'id',s.id,'date',s.date,'team',p.team,'post',s.post,'shift',s.shift,'service',s.service
      )
      from public.ccb_memberships m
      join ccb_private.published_slots s on s.org_id = m.org_id and s.membership_id = m.id
      join ccb_private.publications p on p.org_id = s.org_id and p.id = s.publication_id and p.team = m.team
      where m.org_id = p_org and m.person_id = actor_id and m.starts_on <= today
        and s.date >= today and (m.ends_on is null or m.ends_on >= s.date)
      order by s.date,
        case s.shift when 'morning' then 1 when 'afternoon' then 2 when 'night' then 3 else 4 end,
        p.team,s.service,s.post,s.id
      limit 1
    ),
    -- O painel abre no mês seguinte. Avisar o destinatário sobre os outros
    -- meses e equipes sem trazer nomes nem designações de fora da tela.
    'inbox',coalesce((
      select jsonb_agg(jsonb_build_object('team',x.team,'month',x.month,'count',x.n)
        order by x.month,x.team) from (
        select p.team,p.month,count(*) n
        from ccb_private.exchange_requests r
        join ccb_private.publications p on p.id = r.publication_id
        join public.ccb_memberships m on m.id = r.recipient
        join ccb_private.published_slots a on a.id = r.from_slot
        join ccb_private.published_slots b on b.id = r.to_slot
        where r.org_id = p_org and m.person_id = actor_id and m.team = p.team
          and m.starts_on <= today and (m.ends_on is null or m.ends_on >= today)
          and r.status = 'pending' and least(a.date,b.date) > today
          and (p.team,p.month) <> (p_team,p_month)
        group by p.team,p.month
      ) x
    ),'[]'::jsonb),
    -- A agenda da equipe não expõe autoria, observações ou vínculos de outros usuários.
    'extras',coalesce((
      select jsonb_agg(jsonb_build_object(
        'date',r.date,'service',r.service,'time',r.time,'location',r.location
      ) order by r.date,r.time,r.id)
      from public.ccb_reports r
      where r.org_id = p_org and r.status='approved' and p_team=any(r.teams)
        and r.date>=p_month and r.date<p_month + interval '1 month'
    ),'[]'::jsonb),
    'slots',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',s.id,'date',s.date,'shift',s.shift,'service',s.service,'post',s.post,
        'name',p.name,'mine',coalesce(s.membership_id = member_id,false)
      ) order by s.date,s.shift,s.service,s.post,s.id)
      from ccb_private.published_slots s
      join public.ccb_memberships m on m.org_id = s.org_id and m.id = s.membership_id
      join public.ccb_people p on p.org_id = m.org_id and p.id = m.person_id
      where s.publication_id = pub.id
    ),'[]'::jsonb),
    'requests',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'from_slot',r.from_slot,'to_slot',r.to_slot,
        'incoming',r.recipient = member_id,'status',
        case when r.status = 'pending' and least(a.date,b.date) <= today then 'expired' else r.status end
      ) order by r.requested_at desc,r.id)
      from ccb_private.exchange_requests r
      join ccb_private.published_slots a on a.id = r.from_slot
      join ccb_private.published_slots b on b.id = r.to_slot
      where r.publication_id = pub.id and member_id in (r.sender,r.recipient)
    ),'[]'::jsonb)
  );
end;
$$;

revoke all on function public.ccb_exchange(uuid,text,date,text,jsonb) from public, anon, authenticated;
grant execute on function public.ccb_exchange(uuid,text,date,text,jsonb) to authenticated;
commit;
