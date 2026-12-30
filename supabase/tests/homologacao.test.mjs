import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const acceptance=source('aceite_homologacao.sql')
const base=source('migrations/20261229000100_ccb_etapa1.sql')
const exchanges=source('migrations/20261230000100_ccb_trocas.sql')
const integration=source('migrations/20261230000200_ccb_integracao.sql')
const tables=['public.ccb_orgs','public.ccb_people','public.ccb_memberships','public.ccb_grades',
  'public.ccb_reports','public.ccb_snapshots','public.ccb_audit','public.ccb_blocks','public.ccb_confirmations',
  'ccb_private.publications','ccb_private.published_slots','ccb_private.exchange_requests','ccb_private.team_configs']

// Sem chaves ou requisições. A simulação de Auth falha até em uma tentativa
// temporária de inserir, atualizar, truncar ou apagar uma conta.
async function prepare(db){
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
        nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
    $$;
    grant usage on schema auth to authenticated,anon;
    create function auth.forbid_changes() returns trigger language plpgsql as $$
      begin raise exception 'O aceite não deve gravar contas.'; end;
    $$;
    create trigger no_writes before insert or update or delete or truncate on auth.users
      for each statement execute function auth.forbid_changes();
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
  `)
  await db.exec(base)
  await db.exec(exchanges)
}

async function state(db,relations=tables) {
  const {rows}=await db.query(`select current_user as actor,current_setting('role') as role,auth.uid() as uid,
    nullif(current_setting('ccb_aceite.resultado',true),'') as status,
    (select count(*) from auth.users) as contas,
    (select jsonb_build_array(condeferrable,condeferred,convalidated) from pg_constraint
      where conrelid='public.ccb_people'::regclass and conname='ccb_people_user_id_fkey') as fk,
    jsonb_build_array(${relations.map(r=>'(select count(*) from '+r+')').join(',')}) as counts`)
  return rows[0]
}

async function run(db,relations=tables,script=acceptance){
  const before=await state(db,relations)
  const results=await db.exec(script)
  assert.deepEqual(await state(db,relations),before)
  const all=results.flatMap(r=>r.rows)
  assert.equal(all.length,1)
  assert.deepEqual(Object.keys(all[0]).sort(),['codigo','etapa','resultado'])
  return all[0]
}

test('o aceite hospedado é descartável e denuncia divergências de instalação e acesso',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await prepare(db)
  assert.match(acceptance,/^begin;/m)
  assert.match(acceptance,/rollback;\s*$/)
  assert.doesNotMatch(acceptance,/^\s*(commit|end transaction|prepare transaction)\b/im)

  await t.test('a migração ausente é localizada antes da carga',async()=>{
    const r=await run(db,tables.slice(0,-1))
    assert.equal(r.resultado,'REPROVADO')
    assert.match(r.etapa,/team_configs/)
  })
  await db.exec(integration)

  await t.test('simula os papéis em memória e preserva todas as tabelas, identidades e a FK',async()=>{
    const r=await run(db)
    assert.deepEqual(r,{resultado:'APROVADO',etapa:'cenários concluídos',codigo:'00000'})
    assert.deepEqual(await run(db),r)
    const data=await state(db)
    assert.deepEqual(data.counts,Array(13).fill(0))
    assert.deepEqual(data.fk,[false,false,true])
    assert.equal(data.contas,0)
  })
  await t.test('RLS desativada ou exposição de RPC para visitante reprovam o ambiente',async()=>{
    await db.exec('alter table public.ccb_grades disable row level security')
    const r=await run(db)
    assert.equal(r.resultado,'REPROVADO')
    assert.match(r.etapa,/RLS de public.ccb_grades/)
    await db.exec('alter table public.ccb_grades enable row level security')
    await db.exec('grant execute on function public.ccb_service_catalog(uuid) to anon')
    const exposed=await run(db)
    assert.equal(exposed.resultado,'REPROVADO')
    assert.match(exposed.etapa,/ccb_service_catalog/)
    await db.exec('revoke execute on function public.ccb_service_catalog(uuid) from anon')
  })

  await t.test('a prova para antes do primeiro cadastro se a sessão, o proprietário ou os gatilhos divergirem',async()=>{
    await db.exec('revoke usage on schema auth from authenticated')
    const noSession=await run(db)
    assert.equal(noSession.resultado,'REPROVADO')
    assert.equal(noSession.etapa,'acesso às funções de sessão')
    await db.exec('grant usage on schema auth to authenticated')
    await db.exec('create role outra_funcao; alter table public.ccb_orgs owner to outra_funcao')
    const owner=await run(db)
    assert.equal(owner.resultado,'REPROVADO')
    assert.equal(owner.etapa,'estrutura e RLS de public.ccb_orgs')
    await db.exec('alter table public.ccb_orgs owner to current_user')
    await db.exec('create trigger externo before insert on public.ccb_people for each statement execute function auth.forbid_changes()')
    const external=await run(db)
    assert.equal(external.resultado,'REPROVADO')
    assert.equal(external.etapa,'gatilhos de public.ccb_people')
    await db.exec('drop trigger externo on public.ccb_people')
  })

  await t.test('uma política incorreta reprova o aceite depois de criar os dados fictícios e desfaz a carga',async()=>{
    await db.exec('create policy test_open on public.ccb_blocks for select to authenticated using (true)')
    const r=await run(db)
    assert.equal(r.resultado,'REPROVADO')
    assert.equal(r.etapa,'privacidade do outro integrante')
    await db.exec('drop policy test_open on public.ccb_blocks')
  })

  await t.test('o descarte interno já ocorreu antes do ROLLBACK final',async()=>{
    try{
      const result=await db.exec(acceptance.replace(/rollback;\s*$/,''))
      assert.equal(result.at(-1).rows[0].resultado,'APROVADO')
      const data=await state(db)
      assert.deepEqual(data.counts,Array(13).fill(0))
      assert.deepEqual(data.fk,[false,false,true])
      assert.equal(data.uid,null)
      assert.equal(data.role,'none')
    }finally{await db.exec('rollback')}
  })

  await t.test('qualquer cadastro anterior impede executar a prova',async()=>{
    await db.exec("insert into public.ccb_orgs(name) values('Instalação ocupada fictícia')")
    const r=await run(db)
    assert.equal(r.resultado,'REPROVADO')
    assert.match(r.etapa,/ambiente ocupado em public.ccb_orgs/)
    assert.doesNotMatch(JSON.stringify(r),/Instalação ocupada fictícia/)
  })
})
