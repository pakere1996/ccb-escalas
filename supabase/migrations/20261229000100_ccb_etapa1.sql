-- Etapa 1. Aplicar à parte do schema.sql histórico, depois de conferir o projeto.
begin;
set local search_path = pg_catalog, public;
-- Preservar bases antigas ou mistas antes de criar objetos ou revogar acesso.
do $$
begin
  if exists (
    select from pg_catalog.pg_tables where schemaname='public' and tablename in (
      'voluntarios','funcoes','postos','comum_congregacao','comum_cargo','tipos_servico',
      'dias_servico','eventos','necessidades_evento','escalas','indisponibilidades','trocas',
      'regras_rodizio','notificacoes','avisos','datas_bloqueadas',
      'dias_fixos','escala_posto','necessidades_cargo_dia_servico','necessidades_dia_servico',
      'servico_pontual_necessidades','servicos_pontuais','voluntario_posto'
    )
  ) then
    raise exception 'Possível legado Dyad em public. Interromper a migração e revisar em homologação.';
  end if;
end;
$$;

create schema ccb_private;
revoke all on schema ccb_private from public, anon, authenticated;
alter default privileges in schema ccb_private revoke execute on functions from public;

-- O legado não tem congregação. Nunca considerar um papel legado como acesso
-- à nova aplicação. Se encontrado, preservar os dados e fechar a API antiga.
do $$
declare
  tabela text;
  legado text[] := array['profiles','events','event_assignments','scale_templates',
                          'scale_positions','notifications','availabilities'];
begin
  if exists (select from pg_tables where schemaname = 'public' and tablename = any(legado)) then
    if (select count(*) from pg_tables where schemaname = 'public' and tablename = any(legado)) <> 7
       or not exists (select from pg_policies where schemaname='public' and tablename='availabilities'
                      and policyname='Everyone can view availabilities')
       or not exists (select from pg_policies where schemaname='public' and tablename='profiles'
                      and policyname='Users can view all profiles') then
      raise exception 'Tabelas anteriores não reconhecidas. Revisar o esquema e os privilégios antes da migração.';
    end if;
    foreach tabela in array legado loop
      execute format('revoke all on table public.%I from public, anon, authenticated', tabela);
      if has_any_column_privilege('anon', format('public.%I', tabela), 'select,insert,update,references')
         or has_any_column_privilege('authenticated', format('public.%I', tabela), 'select,insert,update,references') then
        raise exception 'Concessão adicional no legado %. Conferir privilégios herdados e de colunas.', tabela;
      end if;
    end loop;
  end if;
end;
$$;

create table public.ccb_orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120)
);

-- O cadastro pode anteceder o convite. Uma conta por pessoa e congregação.
create table public.ccb_people (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.ccb_orgs,
  user_id uuid references auth.users on delete set null,
  name text not null check (length(trim(name)) between 1 and 120),
  admin boolean not null default false,
  active boolean not null default true,
  unique (org_id, id),
  unique (org_id, user_id)
);
create index ccb_people_account on public.ccb_people(user_id) where active;

create table public.ccb_memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  person_id uuid not null,
  team text not null check (team in ('som','porta','porteiros')),
  manager boolean not null default false,
  starts_on date not null default (now() at time zone 'America/Sao_Paulo')::date,
  ends_on date check (ends_on >= starts_on),
  foreign key (org_id, person_id) references public.ccb_people(org_id, id),
  unique (org_id, id),
  unique (org_id, person_id, team)
);
create index ccb_memberships_team on public.ccb_memberships(org_id, team);

create table public.ccb_grades (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  person_id uuid not null,
  grade text not null check (grade in ('ministerio','administracao')),
  active boolean not null default true,
  foreign key (org_id, person_id) references public.ccb_people(org_id, id),
  unique (org_id, id, person_id, grade),
  unique (org_id, person_id, grade)
);

create table public.ccb_blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  membership_id uuid not null,
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  pattern text not null default 'period' check (pattern in ('period','weekly','firstWeekend','lastWeekend')),
  weekdays integer[] not null default '{}' check (weekdays <@ array[0,1,2,3,4,5,6]),
  excluded date[] not null default '{}' check (array_position(excluded, null) is null),
  shift text not null default 'all' check (shift in ('all','morning','afternoon','night')),
  service text check (length(trim(service)) between 1 and 100),
  uncertain boolean not null default false,
  cancelled boolean not null default false,
  updated_at timestamptz not null default now(),
  check (pattern <> 'weekly' or cardinality(weekdays) > 0),
  foreign key (org_id, membership_id) references public.ccb_memberships(org_id, id)
);
create index ccb_blocks_by_member on public.ccb_blocks(org_id, membership_id, starts_on);

create table public.ccb_confirmations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  membership_id uuid not null,
  month date not null check (extract(day from month) = 1),
  confirmed_at timestamptz not null default now(),
  needs_review boolean not null default false,
  foreign key (org_id, membership_id) references public.ccb_memberships(org_id, id),
  unique (membership_id, month)
);

-- Um comunicado aprovado é a ocorrência. O grau e a autoria ficam congelados
-- pela chave composta e pelo gatilho de identidade abaixo.
create table public.ccb_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  grade_id uuid not null,
  grade text not null,
  person_id uuid not null,
  date date not null,
  time text check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  service text not null check (length(trim(service)) between 1 and 100),
  location text not null default '' check (length(location) <= 160),
  teams text[] not null default '{}' check (teams <@ array['som','porta','porteiros']),
  teams_known boolean not null default false,
  details text not null default '' check (length(details) <= 500),
  status text not null default 'pending' check (status in ('pending','adjust','approved','cancelled','duplicate')),
  updated_at timestamptz not null default now(),
  check (teams_known or cardinality(teams) = 0),
  check (status <> 'approved' or teams_known),
  foreign key (org_id, grade_id, person_id, grade)
    references public.ccb_grades(org_id, id, person_id, grade)
);
create index ccb_reports_by_org on public.ccb_reports(org_id, date);
create index ccb_reports_by_person on public.ccb_reports(org_id, person_id);
create unique index ccb_reports_occurrence on public.ccb_reports
  (org_id, date, coalesce(time, ''), lower(trim(service)), lower(trim(location)))
  where status = 'approved';

create table public.ccb_snapshots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.ccb_orgs,
  team text not null check (team in ('som','porta','porteiros')),
  month date not null check (extract(day from month) = 1),
  version text not null check (length(trim(version)) between 1 and 150),
  warnings text[] not null default '{}' check (array_position(warnings, null) is null),
  assignments jsonb not null check (jsonb_typeof(assignments) = 'array'),
  updated_at timestamptz not null default now(),
  unique (org_id, team, month)
);

create table public.ccb_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.ccb_orgs,
  actor_id uuid,
  entity text not null,
  record_id uuid not null,
  action text not null,
  created_at timestamptz not null default clock_timestamp(),
  changes jsonb not null,
  foreign key (org_id, actor_id) references public.ccb_people(org_id, id)
);
create index ccb_audit_recent on public.ccb_audit(org_id, created_at desc);

-- As funções de autorização consultam o cadastro com uma identidade derivada
-- da sessão. Nenhum papel ou pessoa é aceito como identidade do chamador.
create function ccb_private.today() returns date
  language sql stable set search_path = ''
  as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

create function ccb_private.actor(org uuid) returns uuid
  language sql stable security definer set search_path = '' as $$
    select id from public.ccb_people
    where org_id = org and active and user_id = (select auth.uid())
  $$;

create function ccb_private.is_admin(org uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (select from public.ccb_people
      where org_id = org and active and admin and user_id = (select auth.uid()))
  $$;

create function ccb_private.manages(org uuid, teams text[]) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (select from public.ccb_memberships
      where org_id = org and team = any(teams) and manager
        and person_id = ccb_private.actor(org)
        and starts_on <= ccb_private.today() and (ends_on is null or ends_on >= ccb_private.today()))
  $$;

create function ccb_private.owns(org uuid, membership uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (select from public.ccb_memberships
      where org_id = org and id = membership and person_id = ccb_private.actor(org)
        and starts_on <= ccb_private.today() and (ends_on is null or ends_on >= ccb_private.today()))
  $$;

create function ccb_private.may_report(org uuid, who uuid, source_id uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
    select exists (select from public.ccb_grades where org_id = org and id = source_id
      and active and person_id = who and who = ccb_private.actor(org))
  $$;

revoke execute on all functions in schema ccb_private from public, anon;
grant usage on schema ccb_private to authenticated;
grant execute on all functions in schema ccb_private to authenticated;

do $$
declare
  tabela text;
begin
  foreach tabela in array array['ccb_orgs','ccb_people','ccb_memberships','ccb_grades','ccb_blocks',
                               'ccb_confirmations','ccb_reports','ccb_snapshots','ccb_audit'] loop
    execute format('alter table public.%I enable row level security', tabela);
    execute format('revoke all on public.%I from public, anon, authenticated', tabela);
    execute format('grant select on public.%I to authenticated', tabela);
  end loop;
end;
$$;

-- Leitura e escrita no escopo da sessão. Inativação e cancelamento preservam
-- o histórico. A API não concede DELETE nem escrita em ccb_audit.
grant insert on public.ccb_people, public.ccb_memberships, public.ccb_grades to authenticated;
grant update (name, user_id, active, admin) on public.ccb_people to authenticated;
grant update (starts_on, ends_on, manager) on public.ccb_memberships to authenticated;
grant update (active) on public.ccb_grades to authenticated;

create policy read_org on public.ccb_orgs for select to authenticated
  using (ccb_private.actor(id) is not null);
create policy read_person on public.ccb_people for select to authenticated
  using (id = ccb_private.actor(org_id) or exists (
    select from public.ccb_memberships m
    where m.org_id = ccb_people.org_id and m.person_id = ccb_people.id
      and ccb_private.manages(m.org_id, array[m.team])
  ));
create policy manage_people on public.ccb_people for all to authenticated
  using (ccb_private.is_admin(org_id)) with check (ccb_private.is_admin(org_id));

create policy read_membership on public.ccb_memberships for select to authenticated
  using (ccb_private.owns(org_id,id) or ccb_private.manages(org_id,array[team]));
create policy manage_memberships on public.ccb_memberships for all to authenticated
  using (ccb_private.is_admin(org_id)) with check (ccb_private.is_admin(org_id));
create policy read_grade on public.ccb_grades for select to authenticated
  using (active and person_id = ccb_private.actor(org_id));
create policy manage_grades on public.ccb_grades for all to authenticated
  using (ccb_private.is_admin(org_id)) with check (ccb_private.is_admin(org_id));

-- O cliente pode mandar a representação inteira da indisponibilidade. A
-- identidade do vínculo fica imutável e a hora é gerada no servidor.
grant insert, update on public.ccb_blocks, public.ccb_reports, public.ccb_snapshots to authenticated;
grant insert, update on public.ccb_confirmations to authenticated;
create policy read_team_blocks on public.ccb_blocks for select to authenticated
  using (exists (select from public.ccb_memberships m
    where m.id = ccb_blocks.membership_id and m.org_id = ccb_blocks.org_id
      and ccb_private.manages(m.org_id, array[m.team])));
create policy write_blocks on public.ccb_blocks for all to authenticated
  using (ccb_private.owns(org_id,membership_id) or ccb_private.is_admin(org_id))
  with check (ccb_private.owns(org_id,membership_id) or ccb_private.is_admin(org_id));

create policy read_team_confirmations on public.ccb_confirmations for select to authenticated
  using (exists (select from public.ccb_memberships m
    where m.id = ccb_confirmations.membership_id and m.org_id = ccb_confirmations.org_id
      and ccb_private.manages(m.org_id, array[m.team])));
create policy write_confirmations on public.ccb_confirmations for all to authenticated
  using (ccb_private.owns(org_id,membership_id) or ccb_private.is_admin(org_id))
  with check (ccb_private.owns(org_id,membership_id) or ccb_private.is_admin(org_id));

create policy read_reports on public.ccb_reports for select to authenticated
  using (ccb_private.may_report(org_id,person_id,grade_id) or ccb_private.is_admin(org_id)
    or (status = 'approved' and ccb_private.manages(org_id,teams)));
-- Equipes definidas, inclusive nenhuma, permitem agendar diretamente.
-- O autor pode completar registros antigos e remarcar os próprios serviços.
create policy create_report on public.ccb_reports for insert to authenticated
  with check (ccb_private.may_report(org_id,person_id,grade_id)
    and status = case when teams_known then 'approved' else 'pending' end);
create policy revise_report on public.ccb_reports for update to authenticated
  using (status in ('pending','adjust','approved') and ccb_private.may_report(org_id,person_id,grade_id))
  with check (ccb_private.may_report(org_id,person_id,grade_id)
    and status = case when teams_known then 'approved' else 'pending' end);
create policy review_report on public.ccb_reports for update to authenticated
  using (ccb_private.is_admin(org_id)) with check (ccb_private.is_admin(org_id));

create policy read_team_snapshot on public.ccb_snapshots for select to authenticated
  using (ccb_private.manages(org_id,array[team]));
create policy manage_snapshots on public.ccb_snapshots for all to authenticated
  using (ccb_private.is_admin(org_id)) with check (ccb_private.is_admin(org_id));
create policy read_audit on public.ccb_audit for select to authenticated
  using (ccb_private.is_admin(org_id));

-- Datas são locais. A confirmação só é invalidada quando se altera o conjunto
-- efetivo de dias, turnos, serviços ou incertezas da própria competência.
create function ccb_private.month_effect(b public.ccb_blocks, m date) returns jsonb
language sql immutable set search_path = '' as $$
  with dates as (
    select m + i as d, (m + interval '1 month')::date as next_month
    from generate_series(0,30) i
    where not b.cancelled and m + i >= b.starts_on
      and (b.ends_on is null or m + i <= b.ends_on)
      and not (m + i = any(b.excluded))
  ), days as (
    select *, extract(dow from d)::int as wd from dates where d < next_month
  )
  select jsonb_build_array(b.shift, b.service, b.uncertain, jsonb_agg(d order by d))
  from days
  where case b.pattern
    when 'period' then true
    when 'weekly' then wd = any(b.weekdays)
    -- Também contam o domingo isolado no dia 1 e o sábado isolado no fim.
    when 'firstWeekend' then (wd=0 and d-m < 7) or (wd=6 and d-m < 6)
    when 'lastWeekend' then (wd=0 and next_month-d <= 6) or (wd=6 and next_month-d <= 7)
  end
  having count(*) > 0
$$;

create function ccb_private.flag_reviews() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.ccb_confirmations c
     set needs_review = true
   where c.org_id = new.org_id and c.membership_id = new.membership_id
     and not c.needs_review
     and ccb_private.month_effect(new,c.month) is distinct from
         (case when tg_op='UPDATE' then ccb_private.month_effect(old,c.month) end);
  return new;
end;
$$;
create trigger ccb_check_affected_months after insert or update on public.ccb_blocks
  for each row execute function ccb_private.flag_reviews();

-- As linhas da referência podem ser lidas por gestores. Recusar campos extra
-- do Excel e identificadores que pertençam a outra equipe ou congregação.
create function ccb_private.check_snapshot() returns trigger
language plpgsql set search_path = '' as $$
declare
  a jsonb;
  d date;
  fields text[] := array['membership_id','date','shift','service','post'];
begin
  for a in select value from jsonb_array_elements(new.assignments) loop
    if jsonb_typeof(a) <> 'object' or not (a ?& fields) or (a - fields) <> '{}'::jsonb
       or exists (select from jsonb_each(a) where jsonb_typeof(value) <> 'string')
       or not (a->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       or a->>'shift' not in ('all','morning','afternoon','night')
       or length(trim(a->>'service')) not between 1 and 100
       or length(trim(a->>'post')) not between 1 and 100 then
      raise exception 'Formato de designação inválido.';
    end if;
    d := (a->>'date')::date;
    if d < new.month or d >= new.month + interval '1 month' or not exists (
      select from public.ccb_memberships m
      where m.org_id = new.org_id and m.team = new.team and m.id = (a->>'membership_id')::uuid
        and m.starts_on <= d and (m.ends_on is null or m.ends_on >= d)
    ) then
      raise exception 'Designação fora da competência, equipe ou vigência do vínculo.';
    end if;
  end loop;
  return new;
end;
$$;
create trigger ccb_validate_snapshot before insert or update on public.ccb_snapshots
  for each row execute function ccb_private.check_snapshot();

create function ccb_private.guard_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  field text;
  previous jsonb;
  incoming jsonb;
begin
  if tg_op = 'UPDATE' then
    previous := to_jsonb(old);
    incoming := to_jsonb(new);
    foreach field in array (array['id','org_id'] || tg_argv) loop
      if (previous->field) is distinct from (incoming->field) then
        raise exception 'A identidade deste registro não pode ser alterada.';
      end if;
    end loop;
    -- WITH CHECK só vê a nova linha. Voltar a pendente retiraria o serviço da agenda.
    if tg_table_name = 'ccb_reports' and previous->>'status' = 'approved'
       and incoming->>'status' <> 'approved' and not ccb_private.is_admin(new.org_id) then
      raise exception 'A remarcação deve manter o serviço na agenda.';
    end if;
  end if;
  if tg_table_name = 'ccb_people' then
    if old.user_id = auth.uid() and (
      old.user_id is distinct from new.user_id or old.active <> new.active or old.admin <> new.admin
    ) then
      raise exception 'Outra conta autorizada deve alterar seu acesso.';
    end if;
    return new;
  end if;
  if tg_table_name in ('ccb_blocks','ccb_confirmations') then
    -- Serializa a confirmação mensal e as edições simultâneas do mesmo vínculo.
    perform 1 from public.ccb_memberships
      where id = new.membership_id and org_id = new.org_id
        and (ccb_private.is_admin(new.org_id) or ccb_private.owns(new.org_id,new.membership_id))
      for update;
  end if;
  if tg_table_name = 'ccb_confirmations' then
    -- Somente o gatilho de indisponibilidades marca uma revisão pendente.
    if pg_trigger_depth() = 1 then
      new.confirmed_at := clock_timestamp();
      new.needs_review := false;
    end if;
  elsif tg_op = 'UPDATE' and previous - 'updated_at' = incoming - 'updated_at' then
    new.updated_at := old.updated_at;
  else
    new.updated_at := clock_timestamp();
  end if;
  return new;
end;
$$;
create trigger ccb_keep_admin before update on public.ccb_people
  for each row execute function ccb_private.guard_row();
create trigger ccb_block_guard before insert or update on public.ccb_blocks
  for each row execute function ccb_private.guard_row('membership_id');
create trigger ccb_confirmation_guard before insert or update on public.ccb_confirmations
  for each row execute function ccb_private.guard_row('membership_id','month');
create trigger ccb_report_guard before insert or update on public.ccb_reports
  for each row execute function ccb_private.guard_row('person_id','grade','grade_id');
create trigger ccb_snapshot_guard before insert or update on public.ccb_snapshots
  for each row execute function ccb_private.guard_row('team','month');

-- Não copiar UUIDs de login, campos livres ou o conteúdo da escala para o histórico.
create function ccb_private.record_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  omit text[] := array['user_id','details','assignments','warnings','id','org_id'];
  prior jsonb;
  current_row jsonb;
begin
  if tg_op = 'UPDATE' and old is not distinct from new then
    return new;
  end if;
  prior := case when tg_op='UPDATE' then to_jsonb(old) - omit end;
  current_row := to_jsonb(new) - omit;
  if tg_table_name = 'ccb_people' then
    current_row := current_row || jsonb_build_object('linked', new.user_id is not null);
    if tg_op='UPDATE' then
      prior := prior || jsonb_build_object('linked', old.user_id is not null);
    end if;
  end if;
  insert into public.ccb_audit (org_id, actor_id, entity, record_id, action, changes)
    values (new.org_id, ccb_private.actor(new.org_id), tg_table_name, new.id, lower(tg_op),
      jsonb_build_object('before', prior, 'after', current_row));
  return new;
end;
$$;

do $$
declare
  tabela text;
begin
  foreach tabela in array array['ccb_people','ccb_memberships','ccb_grades','ccb_blocks',
                               'ccb_confirmations','ccb_reports','ccb_snapshots'] loop
    execute format('create trigger ccb_log after insert or update on public.%I
      for each row execute function ccb_private.record_change()', tabela);
  end loop;
end;
$$;
revoke execute on function ccb_private.month_effect(public.ccb_blocks,date),
  ccb_private.flag_reviews(), ccb_private.check_snapshot(), ccb_private.guard_row(),
  ccb_private.record_change() from public, anon, authenticated;
commit;
