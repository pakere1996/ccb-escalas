import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const up = source('migrations/20261229000100_ccb_etapa1.sql')
const down = source('rollback/20261229000100_ccb_etapa1.sql')

// PostgreSQL em memória, sem projeto Supabase nem tráfego de rede. Simular
// só as superfícies de Auth utilizadas pelas políticas do aplicativo.
async function setup() {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create role authenticated;
    create role anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `)
  return db
}

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const org = uuid(1), otherOrg = uuid(2)
const admin = 1, member = 2, manager = 3, ministry = 4, administration = 5, outside = 6
const login = n => uuid(10 + n), person = n => uuid(20 + n)
const sound = uuid(31), door = uuid(32), external = uuid(33)
const gradeMin = uuid(41), gradeAdm = uuid(42)
const r1 = uuid(51), r2 = uuid(52), block = uuid(61)

async function as(db, account) {
  await db.exec('reset role')
  if (account === 'anon') return db.exec('set role anon')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [login(account)])
  await db.exec('set role authenticated')
}
async function seed(db) {
  for (let i = 1; i <= outside; i++) {
    await db.query('insert into auth.users(id) values ($1)', [login(i)])
  }
  await db.query("insert into ccb_orgs(id,name) values ($1,'Unidade A'), ($2,'Unidade B')", [org,otherOrg])
  for (let i = 1; i <= outside; i++) {
    await db.query('insert into ccb_people(id, org_id, user_id, name, admin) values ($1,$2,$3,$4,$5)',
      [person(i), i === outside ? otherOrg : org, login(i), 'Pessoa ' + i, i===admin || i===outside])
  }
  await db.exec(`
    insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on)
    values
      ('${sound}','${org}','${person(member)}','som',false,'2020-01-01'),
      ('${door}','${org}','${person(member)}','porta',false,'2020-01-01'),
      (gen_random_uuid(),'${org}','${person(manager)}','som',true,'2020-01-01'),
      ('${external}','${otherOrg}','${person(outside)}','som',true,'2020-01-01');
    insert into ccb_grades(id,org_id,person_id,grade) values
      ('${gradeMin}','${org}','${person(ministry)}','ministerio'),
      ('${gradeAdm}','${org}','${person(administration)}','administracao');`)
}

test('Etapa 1 em banco novo, com dois escopos fictícios', async t => {
  const db = await setup()
  t.after(() => db.close())
  const rows = async (query, args = []) => (await db.query(query, args)).rows
  const count = async table => (await rows('select count(*)::int as n from ccb_' + table))[0].n
  const confirm = month => rows(`
    insert into ccb_confirmations(org_id,membership_id,month) values ($1,$2,$3)
    on conflict (membership_id,month) do update set org_id=excluded.org_id,
    membership_id=excluded.membership_id,month=excluded.month returning *`, [org,sound,month])
  const marked = async () => (await rows('select month::text as m from ccb_confirmations where needs_review order by month')).map(x=>x.m)
  await db.exec(up)
  await seed(db)

  await t.test('Visitante, integrante e administrador de outra congregação', async () => {
    await as(db, 'anon')
    await assert.rejects(count('people'), /permission denied/)
    await as(db, member)
    assert.equal(await count('orgs'), 1)
    assert.equal(await count('people'), 1)
    assert.equal(await count('memberships'), 2)
    assert.equal(await count('grades'), 0)
    await assert.rejects(rows("insert into ccb_grades(org_id,person_id,grade) values ($1,$2,'ministerio')", [org,person(member)]), /row-level security/)
    assert.deepEqual(await rows('update ccb_people set admin=true returning id'), [])
    await assert.rejects(rows("insert into ccb_blocks(org_id,membership_id,starts_on) values ($1,$2,'2026-12-30')", [org,external]), /row-level security/)
    await as(db, outside)
    assert.equal(await count('people'), 1)
    assert.deepEqual(await rows('select * from ccb_orgs where id=$1', [org]), [])
    await as(db, admin)
    await assert.rejects(rows('update ccb_people set admin=false where id=$1', [person(admin)]), /Outra conta/)
    await assert.rejects(rows("insert into ccb_blocks(org_id,membership_id,starts_on) values ($1,$2,'2026-12-30')", [org,external]), /foreign key/)
    await assert.rejects(rows("insert into ccb_people(org_id,name) values ($1,'Teste')", [otherOrg]), /row-level security/)
  })

  await t.test('Período inclusivo na virada do ano, exceção, cancelamento e reconfirmação', async () => {
    await as(db, member)
    await confirm('2026-12-01')
    const [january] = await confirm('2027-01-01')
    await confirm('2027-02-01')
    await rows(`insert into ccb_blocks(id,org_id,membership_id,starts_on,ends_on,shift)
      values ($1,$2,$3,'2026-12-30','2027-01-02','night')`, [block,org,sound])
    assert.deepEqual(await marked(), ['2026-12-01','2027-01-01'])
    await confirm('2026-12-01')
    const [updated] = await confirm('2027-01-01')
    assert.equal(updated.id, january.id)
    assert.deepEqual(await marked(), [])
    await rows("update ccb_blocks set excluded='{2027-01-02}' where id=$1", [block])
    assert.deepEqual(await marked(), ['2027-01-01'])
    await rows('update ccb_blocks set cancelled=true where id=$1', [block])
    assert.deepEqual(await marked(), ['2026-12-01','2027-01-01'])
    await assert.rejects(rows('update ccb_blocks set membership_id=$1 where id=$2', [door,block]), /identidade/)
    await assert.rejects(rows('delete from ccb_blocks'), /permission denied/)
    await assert.rejects(rows("insert into ccb_blocks(org_id,membership_id,starts_on,pattern) values ($1,$2,'2027-01-01','weekly')", [org,sound]), /check constraint/)
  })

  await t.test('Recorrência semanal, primeiro domingo isolado e último sábado isolado', async () => {
    await as(db, member)
    await confirm('2026-12-01')
    await confirm('2027-01-01')
    await rows(`insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,pattern,weekdays)
      values ($1,$2,'2027-01-30','2027-02-02','weekly','{1}')`, [org,sound])
    assert.deepEqual(await marked(), ['2027-02-01'])
    await confirm('2027-02-01')
    await confirm('2027-08-01')
    await confirm('2027-07-01')
    await rows(`insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,pattern)
      values ($1,$2,'2027-07-31','2027-08-01','firstWeekend')`, [org,sound])
    assert.deepEqual(await marked(), ['2027-08-01'])
    await rows(`insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,pattern)
      values ($1,$2,'2027-07-31','2027-08-01','lastWeekend')`, [org,sound])
    assert.deepEqual(await marked(), ['2027-07-01','2027-08-01'])
  })

  await t.test('Gestor só lê respostas da equipe sob sua gestão', async () => {
    await as(db, member)
    await rows("insert into ccb_blocks(org_id,membership_id,starts_on) values ($1,$2,'2027-02-01')",[org,door])
    await as(db, manager)
    assert.equal(await count('people'), 2)
    assert.equal(await count('memberships'), 2)
    assert.equal(await count('blocks'), 4)
    assert.equal(await count('audit'), 0)
    assert.deepEqual(await rows('update ccb_blocks set cancelled=true returning id'), [])
    assert.deepEqual(await rows('select * from ccb_blocks where membership_id=$1',[door]), [])
  })

  await t.test('Cada grau marca e remarca os próprios serviços sem cancelar ou substituir os de outro autor', async () => {
    const submit = (id,who,gradeId,grade,date='2027-01-11',teams='{som}',status='approved') => rows(`
      insert into ccb_reports(id,org_id,grade_id,grade,person_id,date,service,teams,teams_known,status)
      values ($1,$2,$3,$4,$5,$6,'Culto extra',$7,true,$8) returning updated_at::text`,[id,org,gradeId,grade,person(who),date,teams,status])
    const reschedule = (id,date) => rows('update ccb_reports set date=$2 where id=$1 returning id,grade,person_id,status,updated_at::text',[id,date])
    await as(db, ministry)
    assert.equal(await count('blocks'), 0)
    assert.equal(await count('memberships'), 0)
    assert.equal(await count('grades'), 1)
    await assert.rejects(submit(r2,administration,gradeAdm,'administracao'), /row-level security/)
    await assert.rejects(submit(r1,ministry,gradeMin,'administracao'), /foreign key/)
    await assert.rejects(submit(r1,ministry,gradeMin,'ministerio','2027-01-11','{}','pending'), /row-level security/)
    const [created] = await submit(r1,ministry,gradeMin,'ministerio')
    await assert.rejects(submit(r1,ministry,gradeMin,'ministerio'),/duplicate key/)
    const [moved] = await reschedule(r1,'2027-01-12')
    assert.equal(moved.id,r1)
    assert.equal(moved.status,'approved')
    assert.equal(moved.grade,'ministerio')
    assert.equal(moved.person_id,person(ministry))
    assert.notEqual(moved.updated_at,created.updated_at)
    await assert.rejects(rows("update ccb_reports set status='cancelled'"),/manter o serviço/)
    await assert.rejects(rows("update ccb_reports set status='pending',teams='{}',teams_known=false"),/manter o serviço/)
    await assert.rejects(rows("update ccb_reports set grade_id=$1,grade='administracao',person_id=$2",[gradeAdm,person(administration)]),/identidade/)
    await as(db, administration)
    assert.equal(await count('reports'), 0)
    assert.equal(await count('blocks'), 0)
    assert.equal(await count('memberships'), 0)
    assert.deepEqual(await reschedule(r1,'2027-01-14'),[])
    await assert.rejects(submit(r2,administration,gradeAdm,'administracao','2027-01-12'),/duplicate key/)
    await submit(r2,administration,gradeAdm,'administracao','2027-01-11','{}')
    await assert.rejects(reschedule(r2,'2027-01-12'),/duplicate key/)
    assert.equal((await reschedule(r2,'2027-01-13'))[0].status,'approved')
    await as(db, manager)
    assert.equal(await count('reports'), 1)
    assert.deepEqual(await reschedule(r1,'2027-01-14'),[])
    await as(db, admin)
    assert.equal(await count('reports'), 2)
    const [history] = await rows("select actor_id,changes from ccb_audit where record_id=$1 and action='update'",[r1])
    assert.equal(history.actor_id,person(ministry))
    assert.equal(history.changes.before.date,'2027-01-11')
    assert.equal(history.changes.after.date,'2027-01-12')
    assert.equal(history.changes.after.grade,'ministerio')
    await assert.rejects(rows("update ccb_reports set grade='administracao' where id=$1",[r1]),/identidade/)
    await rows("update ccb_reports set status='adjust' where id=$1",[r2])
    await as(db, ministry)
    assert.deepEqual(await rows("update ccb_reports set status='approved' where id=$1 returning id",[r2]),[])
    await as(db, administration)
    await rows("update ccb_reports set status='pending',teams_known=false where id=$1",[r2])
    await assert.rejects(rows("update ccb_reports set status='approved' where id=$1",[r2]),/row-level security/)
    await rows("update ccb_reports set status='approved',teams_known=true where id=$1",[r2])
    await as(db, admin)
    await rows("update ccb_reports set status='duplicate' where id=$1",[r2])
    await as(db, administration)
    assert.deepEqual(await reschedule(r2,'2027-01-14'),[])
    await as(db, admin)
    await rows("update ccb_reports set teams='{porteiros,porta}' where id=$1",[r1])
    await rows('update ccb_grades set active=false where id=$1',[gradeMin])
    await as(db, manager)
    assert.equal(await count('reports'), 0)
    await as(db, ministry)
    assert.equal(await count('reports'), 0)
    assert.deepEqual(await reschedule(r1,'2027-01-15'),[])
    await assert.rejects(submit(uuid(59),ministry,gradeMin,'ministerio'),/row-level security/)
    await as(db, admin)
    await rows("update ccb_reports set status='cancelled' where id=$1",[r1])
    const [change] = await rows("select actor_id,changes from ccb_audit where record_id=$1 order by created_at desc limit 1",[r1])
    assert.equal(change.actor_id,person(admin))
    assert.equal(change.changes.after.grade,'ministerio')
    assert.equal(change.changes.before.status,'approved')
    assert.equal(change.changes.after.status,'cancelled')
    assert.equal('details' in change.changes.after,false)
    await assert.rejects(rows('update ccb_audit set actor_id=null'),/permission denied/)
  })

  await t.test('Referências por equipe, mês e vínculo, com reimportação sem duplicidade', async () => {
    const save = obj => rows(`
      insert into ccb_snapshots(org_id,team,month,version,assignments)
      values ($1,'som','2027-01-01','simulação',$2)
      on conflict (org_id,team,month) do update set assignments=excluded.assignments
      returning id, updated_at`,[org,JSON.stringify([obj])])
    const line = {membership_id:sound,date:'2027-01-04',shift:'night',service:'Culto',post:'Oficial'}
    await as(db, admin)
    const first = await save(line)
    assert.deepEqual(await save(line),first)
    await assert.rejects(save({...line,membership_id:door}),/fora da competência/)
    await assert.rejects(save({...line,membership_id:external}),/fora da competência/)
    await assert.rejects(save({...line,date:'2026-12-01'}),/fora da competência/)
    await assert.rejects(save({...line,comentario:'campo inesperado'}),/Formato/)
    await as(db, manager)
    assert.equal(await count('snapshots'),1)
    await as(db, member)
    assert.equal(await count('snapshots'),0)
    await as(db, outside)
    assert.equal(await count('snapshots'),0)
    assert.equal(await count('reports'),0)
    assert.equal(await count('blocks'),0)
  })

  await t.test('Fim de vigência e inativação da pessoa revogam o acesso', async () => {
    await as(db, admin)
    await rows("update ccb_memberships set ends_on='2020-01-02' where person_id=$1",[person(manager)])
    await as(db, manager)
    assert.equal(await count('blocks'),0)
    assert.equal(await count('snapshots'),0)
    await as(db, admin)
    await rows('update ccb_people set active=false where id=$1',[person(member)])
    await as(db, member)
    for (const table of ['orgs','people','memberships','blocks','confirmations','audit']) assert.equal(await count(table),0)
  })

  await t.test('Reversão arquiva os dados, fecha a API e permite recriar a estrutura', async () => {
    await db.exec('reset role')
    await db.exec(down)
    assert.equal((await rows("select to_regclass('public.ccb_orgs') as id"))[0].id,null)
    assert.equal((await rows('select count(*)::int as n from ccb_archive_20261229000100.ccb_reports'))[0].n,2)
    await as(db, admin)
    await assert.rejects(rows('select * from ccb_archive_20261229000100.ccb_reports'),/permission denied/)
    await db.exec('reset role')
    await db.exec(up)
    assert.equal(await count('reports'),0)
  })
})

test('Migração fecha a API antiga e preserva dados anteriores e contas', async t => {
  const db = await setup()
  t.after(() => db.close())
  // PGlite não precisa da extensão uuid-ossp para criar UUIDs.
  await db.exec(source('schema.sql')
    .replace('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";','')
    .replaceAll('uuid_generate_v4()', 'gen_random_uuid()'))
  await db.exec('grant all on all tables in schema public to anon, authenticated')
  await db.query(`insert into auth.users(id,email,raw_user_meta_data)
    values ($1,'teste@example.invalid','{"full_name":"Pessoa teste"}')`, [login(admin)])
  await db.exec(up)
  const persisted = await db.query('select full_name from profiles')
  assert.equal(persisted.rows[0].full_name,'Pessoa teste')
  await as(db,admin)
  await assert.rejects(db.query('select * from profiles'),/permission denied/)
  await as(db,'anon')
  await assert.rejects(db.query('select * from availabilities'),/permission denied/)
  await db.exec('reset role')
  await db.exec(down)
  assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n,1)
  assert.equal((await db.query('select count(*)::int as n from profiles')).rows[0].n,1)
})

test('Demonstração usa a mesma migração, a mesma API de gravação e o isolamento por conta', async () => {
  // Resolver apenas os três recursos do Vite que não existem no Node direto.
  const { registerHooks } = await import('node:module')
  const src = new URL('../../src/', import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.startsWith(src.href)) {
        if (specifier.startsWith('@/')) return nextResolve(new URL(specifier.slice(2) + '.ts', src).href, context)
        if (/^\.\/[a-z]+$/i.test(specifier)) return nextResolve(specifier + '.ts', context)
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.endsWith('.sql?raw')) {
        const sql = readFileSync(new URL(url), 'utf8')
        return { format: 'module', source: 'export default ' + JSON.stringify(sql), shortCircuit: true }
      }
      return nextLoad(url, context)
    },
  })

  try {
    const { readDemo, writeDemo, accounts } = await import('../../src/lib/demo.ts')
    const { mutation } = await import('../../src/lib/mutation.ts')
    const [admin, ministry, administration, manager, member] = accounts.map(a => a.id)
    const save = (actor, table, row, create = false) => writeDemo(actor, mutation({table, row, create}))

    const initial = await readDemo(admin)
    assert.equal(initial.data.people.length, accounts.length)
    assert.equal(initial.data.reports.length, 2)
    for (const report of initial.data.reports) {
      const entry = initial.data.audit.find(a => a.record_id === report.id)
      assert.equal(entry.actor_id, report.person_id)
      assert.equal(entry.changes.after.grade, report.grade)
    }
    for (const actor of [ministry, administration]) {
      const { data } = await readDemo(actor)
      assert.equal(data.memberships.length, 0)
      assert.equal(data.reports.length, 1)
      assert.equal(data.reports[0].grade, data.grades[0].grade)
      assert.equal(data.audit.length, 0)
    }
    const current = await readDemo(member)
    const [b] = current.data.blocks
    const [c] = current.data.confirmations
    assert.ok(!c.needs_review)
    await save(member,'blocks',{...b,shift:'morning'})
    await assert.rejects(save(member,'blocks',{...b,shift:'night'}),/indisponível/)
    assert.ok((await readDemo(member)).data.confirmations[0].needs_review)
    await save(member,'confirmations',c)
    assert.ok(!(await readDemo(member)).data.confirmations[0].needs_review)
    const [report] = (await readDemo(ministry)).data.reports
    const moved = {...report,time:'15:30',status:'approved'}
    await save(ministry,'reports',moved)
    await assert.rejects(save(ministry,'reports',{...moved,time:'17:00'}), /indisponível/)
    const visible = (await readDemo(manager)).data.reports.find(r => r.id === report.id)
    assert.equal(visible.time,'15:30')
    assert.equal(visible.grade,'ministerio')
    const pending = {...report,id:crypto.randomUUID(),status:'pending',teams_known:false,teams:[]}
    await save(ministry,'reports',pending,true)
    assert.ok(!(await readDemo(manager)).data.reports.some(r => r.id === pending.id))
    const saved = (await readDemo(ministry)).data.reports.find(r => r.id === pending.id)
    await save(ministry,'reports',{...saved,status:'approved',teams_known:true,teams:['som']})
    assert.ok((await readDemo(manager)).data.reports.some(r => r.id === pending.id))
    const [ref] = initial.data.snapshots
    await save(admin,'snapshots',ref)
    assert.equal((await readDemo(manager)).data.snapshots.length,1)
    const [grade] = initial.data.grades
    await save(admin,'grades',{...grade,active:false})
    assert.equal((await readDemo(admin)).data.grades.find(g=>g.id===grade.id).active,false)
    assert.equal((await readDemo(administration)).data.blocks.length,0)
  } finally {
    hooks.deregister()
  }
})
