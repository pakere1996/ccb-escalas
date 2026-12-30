import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { tableKeys } from '../../src/types/database.ts'

const sql = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const org = uuid(1), other = uuid(2)
const admin = 1, member = 2, manager = 3, ministry = 4, administration = 5, outside = 6
const login = n => uuid(10 + n), person = n => uuid(20 + n)
const sound = uuid(31), door = uuid(32), external = uuid(33)

async function seed(db) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `)
  await db.exec(sql('migrations/20261229000100_ccb_etapa1.sql'))
  await db.query("insert into ccb_orgs values ($1, 'Unidade A'), ($2, 'Unidade B')", [org, other])
  for (const n of [admin, member, manager, ministry, administration, outside]) {
    await db.query('insert into auth.users values ($1)', [login(n)])
    await db.query('insert into ccb_people(id,org_id,user_id,name,admin) values ($1,$2,$3,$4,$5)',
      [person(n), n === outside ? other : org, login(n), 'Conta ' + n, n === admin || n === outside])
  }
  await db.exec(`
    insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on) values
      ('${sound}','${org}','${person(member)}','som',false,'2020-01-01'),
      ('${door}','${org}','${person(admin)}','porta',false,'2020-01-01'),
      (gen_random_uuid(),'${org}','${person(manager)}','som',true,'2020-01-01'),
      ('${external}','${other}','${person(outside)}','som',false,'2020-01-01');
    insert into ccb_blocks(org_id,membership_id,starts_on,shift) values
      ('${org}','${sound}','2027-01-02','night'),
      ('${org}','${door}','2027-01-03','morning'),
      ('${other}','${external}','2027-01-04','afternoon');
    insert into ccb_confirmations(org_id,membership_id,month) values ('${org}','${sound}','2027-01-01');
    insert into ccb_snapshots(org_id,team,month,version,assignments)
      values ('${org}','som','2027-01-01','Teste',
        '[{"membership_id":"${sound}","service":"Teste","post":"Oficial","date":"2027-01-05","shift":"night"}]');
    insert into ccb_grades(org_id,person_id,grade) values
      ('${org}','${person(ministry)}','ministerio'),
      ('${org}','${person(administration)}','administracao');
  `)
  for (const n of [ministry, administration]) {
    await asUser(db, n)
    await db.query(`insert into ccb_reports(org_id,grade_id,person_id,grade,date,service,teams,teams_known)
      select org_id,id,person_id,grade,'2027-01-08','Extra','{}',false from ccb_grades`)
  }
  await db.exec('reset role')
}

async function asUser(db, n) {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [login(n)])
  await db.exec('set role authenticated')
}

async function contents(db) {
  const data = {}
  for (const table of ['auth.users', 'ccb_orgs', ...tableKeys.map(key => 'ccb_' + key)]) {
    const { rows } = await db.query(`select to_jsonb(t) as item from ${table} t order by id`)
    assert.ok(rows.length > 0, table)
    data[table] = rows
  }
  return data
}

test('Recuperação local preserva dados, permissões por linha e gatilhos', async t => {
  const source = new PGlite()
  let expected, archive
  try {
    await seed(source)
    expected = await contents(source)
    archive = await source.dumpDataDir('none')
  } finally {
    await source.close()
  }

  // Reabrir só o arquivo em memória, sem repetir a migração ou a carga de dados.
  const db = new PGlite({ loadDataDir: archive })
  t.after(() => db.close())
  const rows = async query => (await db.query(query)).rows
  const visible = async () => (await rows('select membership_id from ccb_blocks order by membership_id'))
    .map(row => row.membership_id)

  await t.test('Todas as linhas e o histórico coincidem com a origem', async () => {
    assert.deepEqual(await contents(db), expected)
    const [metadata] = await rows(sql('diagnostico.sql'))
    assert.equal(metadata.cenario, 'etapa_1_detectada')
    assert.equal(metadata.privilegios_anon, null)
  })

  await t.test('Visitante, administradores e gestor têm acessos distintos', async () => {
    await db.exec('set role anon')
    await assert.rejects(visible(), { code: '42501' })
    await asUser(db, outside)
    assert.deepEqual(await visible(), [external])
    assert.deepEqual(await rows('select id from ccb_reports'), [])
    await asUser(db, admin)
    assert.deepEqual(await visible(), [sound, door])
    assert.equal((await rows('select id from ccb_reports')).length, 2)
    await asUser(db, manager)
    assert.deepEqual(await visible(), [sound])
    assert.deepEqual(await rows('update ccb_blocks set cancelled=true returning id'), [])
  })

  await t.test('Cada grau completa o próprio serviço sem acessar os demais após recuperar o banco', async () => {
    for (const [n, grade] of [[ministry, 'ministerio'], [administration, 'administracao']]) {
      await asUser(db, n)
      assert.deepEqual(await rows('select grade,person_id from ccb_reports'), [{ grade, person_id: person(n) }])
      assert.deepEqual(await visible(), [])
      await assert.rejects(rows("update ccb_reports set status='approved'"), { code: '42501' })
      const scheduled = await rows(`update ccb_reports set teams='{som}', teams_known=true,
        date='2027-01-${n === ministry ? '08' : '09'}', status='approved' returning grade, status`)
      assert.deepEqual(scheduled, [{ grade, status: 'approved' }])
      await assert.rejects(rows("update ccb_reports set status='cancelled'"))
    }
  })

  await t.test('A edição do integrante reabre a confirmação e registra a autoria', async () => {
    await asUser(db, member)
    assert.deepEqual(await visible(), [sound])
    assert.deepEqual(await rows('update ccb_people set admin=true returning id'), [])
    assert.deepEqual(await rows('select id from ccb_audit'), [])
    const review = () => rows('select needs_review from ccb_confirmations')
    assert.deepEqual(await review(), [{ needs_review: false }])
    const [block] = await rows("update ccb_blocks set shift='morning' returning id")
    assert.deepEqual(await review(), [{ needs_review: true }])
    await asUser(db, admin)
    assert.deepEqual(await rows("select record_id,actor_id from ccb_audit where entity='ccb_blocks' and action='update'"),
      [{ record_id: block.id, actor_id: person(member) }])
  })
})

const privateTables=['team_configs','publications','published_slots','exchange_requests']
const integratedTables=['ccb_orgs',...tableKeys.map(k=>'ccb_'+k),...privateTables]
const archiveSchema='ccb_archive_20261230000200'
async function integratedContents(db,archive=false) {
  const state={}
  for(const name of integratedTables){
    const schema=archive?archiveSchema:privateTables.includes(name)?'ccb_private':'public'
    const {rows}=await db.query(`select to_jsonb(t) as item from ${schema}.${name} t order by id`)
    assert.ok(rows.length>0,name)
    state[name]=rows
  }
  state.users=(await db.query('select id from auth.users order by id')).rows
  return state
}

test('Recuperação da integração preserva as quatro tabelas privadas e a separação dos acessos',async t=>{
  const source=new PGlite()
  let expected,archive,config,offer
  const month='2099-01-01'
  const profile=id=>({
    membership_id:id,active:true,posts:['posto'],week:Array.from({length:7},()=>[0,1,2]),
    start:'',end:'',solo:true,limit:0,skipFirst:false,skipLast:false,
  })
  const types=['Serviço de teste']
  const settings={
    revision:null,
    setup:{
      team:'organistas',profiles:[profile(uuid(50)),profile(uuid(51))],schedule:null,
      roles:[{id:'cargo',name:'Música',active:true,posts:[{id:'posto',name:'Apoio',active:true}]}],
    },
    access:{team:'organistas',custom:types,members:[50,51].map(i=>({membership_id:uuid(i),services:types}))},
  }
  const exchange=async(db,action='read',data={})=>(await db.query(
    "select public.ccb_exchange($1,'organistas',$2,$3,$4) as agenda",[org,month,action,JSON.stringify(data)]
  )).rows[0].agenda
  const read=async db=>(await db.query("select public.ccb_team_config($1,'organistas','read','{}') as doc",[org])).rows[0].doc
  try{
    await seed(source)
    await source.exec(sql('migrations/20261230000100_ccb_trocas.sql'))
    await source.exec(sql('migrations/20261230000200_ccb_integracao.sql'))
    await asUser(source,admin)
    await source.query(`insert into ccb_memberships(id,org_id,person_id,team,starts_on)
      values ($1,$2,$3,'organistas','2020-01-01'),($4,$2,$5,'organistas','2020-01-01')`,
    [uuid(50),org,person(member),uuid(51),person(manager)])
    config=(await source.query("select public.ccb_team_config($1,'organistas','save',$2) as doc",
      [org,JSON.stringify(settings)])).rows[0].doc
    const assignments=[50,51].map((i,n)=>({
      membership_id:uuid(i),service:types[0],post:'Apoio',date:'2099-01-'+(14+7*n),shift:'night',
    }))
    const {rows}=await source.query(`
      insert into ccb_snapshots(org_id,team,month,version,assignments) values ($1,'organistas',$2,'v1',$3)
      returning jsonb_build_object('snapshot_id',id,'updated_at',updated_at) as doc`,
    [org,month,JSON.stringify(assignments)])
    const {revision,slots}=await exchange(source,'publish',rows[0].doc)
    await asUser(source,member)
    const result=await exchange(source,'offer',{revision,from_slot:slots[0].id,to_slot:slots[1].id})
    offer={revision,id:result.requests[0].id}
    await source.exec('reset role')
    expected=await integratedContents(source)
    archive=await source.dumpDataDir('none')
  }finally{await source.close()}

  const db=new PGlite({loadDataDir:archive})
  t.after(()=>db.close())
  assert.equal((await db.query(sql('diagnostico.sql'))).rows[0].cenario,'integracao_detectada')
  assert.deepEqual(await integratedContents(db),expected)
  await asUser(db,outside)
  await assert.rejects(read(db))
  await assert.rejects(exchange(db))
  await asUser(db,admin)
  assert.deepEqual(await read(db),config)
  await asUser(db,manager)
  await assert.rejects(read(db))
  await assert.rejects(db.exec('select * from ccb_private.team_configs'),{code:'42501'})
  assert.equal((await exchange(db)).requests[0].incoming,true)
  await db.exec('reset role')
  await assert.rejects(db.exec(sql('rollback/20261230000200_ccb_integracao.sql')),/Integração em uso/)
  await db.exec('rollback')
  assert.deepEqual(await integratedContents(db),expected)
  await asUser(db,manager)
  const accepted=await exchange(db,'accept',offer)
  assert.equal(accepted.requests[0].status,'accepted')
  assert.equal(accepted.slots[0].mine,true)
  await db.exec('reset role')

  // A saída conservadora desativa a API inteira preservando todas as linhas.
  const before=await integratedContents(db)
  const close=sql('rollback/arquivar_integracao.sql')
  await db.exec(close)
  assert.deepEqual(await integratedContents(db,true),before)
  const status=(await db.query(sql('diagnostico.sql'))).rows[0]
  assert.equal(status.cenario,'integracao_arquivada')
  assert.equal(status.arquivo_integracao,true)
  await assert.rejects(db.exec(close),/arquivo de integração já existe/)
  await db.exec('rollback')
  assert.deepEqual(await integratedContents(db,true),before)
  for(const role of ['anon','authenticated']) {
    await db.exec('set role '+role)
    await assert.rejects(db.exec('select * from '+archiveSchema+'.team_configs'),{code:'42501'})
    await assert.rejects(read(db),{code:'42883'})
    await assert.rejects(exchange(db),{code:'42883'})
    await db.exec('reset role')
  }
})
