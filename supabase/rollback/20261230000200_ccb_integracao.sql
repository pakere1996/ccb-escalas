-- Retorno compatível ao contrato anterior de três equipes. Interromper as
-- gravações. Nunca retirar a validação de uma configuração que já esteja em uso.
-- Se houver dados da integração, o caminho conservador é arquivar_integracao.sql.
begin;
set local search_path = pg_catalog, public;
lock table ccb_private.team_configs, public.ccb_memberships, public.ccb_reports,
  public.ccb_snapshots, ccb_private.publications in access exclusive mode;
do $$
begin
  if exists (select from ccb_private.team_configs)
    or exists (select from public.ccb_memberships where team='organistas')
    or exists (select from public.ccb_reports where 'organistas'=any(teams))
    or exists (select from public.ccb_snapshots where team='organistas')
    or exists (select from ccb_private.publications where team='organistas') then
    raise exception 'Integração em uso. Preserve a instalação e planeje o arquivamento integral.';
  end if;
end;
$$;

drop trigger ccb_check_block_type on public.ccb_blocks;
drop trigger ccb_check_report_type on public.ccb_reports;
drop trigger ccb_validate_snapshot_profiles on public.ccb_snapshots;
drop function public.ccb_common(uuid,text,jsonb);
drop function public.ccb_team_config(uuid,text,text,jsonb);
drop function public.ccb_service_catalog(uuid);

drop function ccb_private.check_request_service();
drop function ccb_private.check_snapshot_profiles();
drop function ccb_private.check_roster(uuid,text,jsonb,uuid[],date[]);
drop function ccb_private.check_team_config(uuid,text,jsonb,jsonb);
drop function ccb_private.active_types(jsonb);
drop function ccb_private.builtin_posts(text);
drop function ccb_private.builtin_types();
drop function ccb_private.config_set(jsonb,text[]);
drop function ccb_private.config_period(jsonb);
drop function ccb_private.config_date(jsonb);
drop function ccb_private.config_integer(jsonb,int,int);
drop function ccb_private.config_key(text);
drop function ccb_private.config_text(jsonb,int);
drop function ccb_private.object_shape(jsonb,text[],text[]);
-- A trava acima garantiu que não há linhas a remover.
drop table ccb_private.team_configs;

alter table public.ccb_memberships drop constraint ccb_memberships_team_check,
  add constraint ccb_memberships_team_check check (team in ('som','porta','porteiros'));
alter table public.ccb_snapshots drop constraint ccb_snapshots_team_check,
  add constraint ccb_snapshots_team_check check (team in ('som','porta','porteiros'));
alter table public.ccb_reports drop constraint ccb_reports_teams_check,
  add constraint ccb_reports_teams_check check (teams <@ array['som','porta','porteiros']);
alter table ccb_private.publications drop constraint publications_team_check,
  add constraint publications_team_check check (team in ('som','porta','porteiros'));

-- Cópia exata da RPC anterior (20261230000100), verificada pelo teste de reversão.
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
  if actor_id is null or p_team is null or p_team not in ('som','porta','porteiros')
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
        and case when offered.service = 'Ensaio local + culto' then
          ((b.service is null or b.service in (offered.service,'Ensaio local')) and b.shift in ('all','afternoon'))
          or ((b.service is null or b.service in (offered.service,'Culto')) and b.shift in ('all','night'))
        else
          (b.service is null or b.service = offered.service)
          and (b.shift = 'all' or offered.shift = 'all' or b.shift = offered.shift)
        end
    ) then
      raise exception 'Troca indisponível para essas designações.';
    end if;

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
