import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtemp,readFile,rm,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {captureLocal,isolatedDatabase,rehearse,saveNew,seal,snapshotSql} from '../tools/backup/ccb.mjs'

const pass=()=>Buffer.from(randomBytes(30).toString('base64url'))
const key=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')

async function seed(db,account){
  await db.query('insert into auth.users values ($1)',[account])
  await db.query('insert into ccb_orgs values ($1,$2)',[key(1),'Congregação fictícia'])
  await db.query("insert into ccb_people(id,org_id,user_id,name,admin) values ($1,$2,$3,'Voluntária fictícia',true)",[key(2),key(1),account])
  await db.exec(`
    insert into ccb_people(id,org_id,name) values ('${key(3)}','${key(1)}','Pessoa de teste');
    insert into ccb_memberships(id,org_id,person_id,team,starts_on) values
      ('${key(4)}','${key(1)}','${key(2)}','som','2020-01-01'),
      ('${key(5)}','${key(1)}','${key(3)}','som','2020-01-01');
    insert into ccb_grades(id,org_id,person_id,grade) values ('${key(6)}','${key(1)}','${key(2)}','ministerio');
    insert into ccb_blocks(org_id,membership_id,starts_on,shift) values ('${key(1)}','${key(4)}','2099-02-11','morning');
    insert into ccb_confirmations(org_id,membership_id,month) values ('${key(1)}','${key(4)}','2099-02-01');
    insert into ccb_reports(org_id,grade_id,person_id,grade,date,service,teams,teams_known,status)
      values ('${key(1)}','${key(6)}','${key(2)}','ministerio','2099-02-18','Culto extra','{som}',true,'approved');
    insert into ccb_snapshots(id,org_id,team,month,version,assignments) values
      ('${key(7)}','${key(1)}','som','2099-02-01','v1',
      '[{"membership_id":"${key(4)}","service":"Culto","post":"Oficial","date":"2099-02-04","shift":"night"}]');
    insert into ccb_private.team_configs(org_id,team,setup,access) values
      ('${key(1)}','som','{"team":"som","roles":[],"profiles":[],"schedule":null}','{"team":"som","custom":[],"members":[]}');
    insert into ccb_private.publications(id,org_id,team,month,snapshot_id,snapshot_updated_at,version,published_by)
      select '${key(8)}',org_id,team,month,id,updated_at,version,'${key(2)}' from ccb_snapshots;
    insert into ccb_private.published_slots(id,org_id,publication_id,membership_id,date,shift,service,post) values
      ('${key(9)}','${key(1)}','${key(8)}','${key(4)}','2099-02-04','night','Culto','Oficial'),
      ('${key(10)}','${key(1)}','${key(8)}','${key(5)}','2099-02-11','night','Culto','Oficial');
    insert into ccb_private.exchange_requests(org_id,publication_id,from_slot,to_slot,sender,recipient)
      values ('${key(1)}','${key(8)}','${key(9)}','${key(10)}','${key(4)}','${key(5)}');
  `)
}

test('cópia cifrada do coletivo e recuperação isolada das 13 tabelas',async t=>{
  const db=await isolatedDatabase()
  const authId=randomUUID()
  let payload
  try{
    await seed(db,authId)
    await db.exec(`update ccb_private.team_configs set setup=setup||'{"large":9007199254740993}'::jsonb`)
    assert.match(snapshotSql,/repeatable read read only/)
    payload=await captureLocal(db)
    assert.equal(payload.includes(authId),false)
    assert.deepEqual(await captureLocal(db),payload)
    assert.equal((await db.query('select user_id from ccb_people where user_id is not null')).rows[0].user_id,authId)
    await db.exec('set role authenticated')
    await assert.rejects(captureLocal(db))
    await db.exec('rollback; reset role')
    await db.exec('alter table ccb_people add column nova_coluna text')
    await assert.rejects(captureLocal(db))
    await db.exec('rollback')
  }finally{await db.close()}

  const {tables}=JSON.parse(payload)
  assert.equal(Object.keys(tables).length,13)
  assert.ok(Object.values(tables).every(rows=>rows.length))
  assert.ok(tables['public.ccb_people'].every(row=>row.user_id===null))
  const secret=pass()
  const bytes=await seal(payload,secret)
  assert.ok(!bytes.includes('Voluntária fictícia'))
  assert.ok(!bytes.includes(secret))
  const records=Object.values(tables).reduce((n,rows)=>n+rows.length,0)
  assert.deepEqual(await rehearse(bytes,secret),{tables:13,records})

  await t.test('segredo incorreto, arquivo alterado, formato incompatível e dados de Auth são recusados',async()=>{
    await assert.rejects(rehearse(bytes,pass()),/Autenticação/)
    const modified=Buffer.from(bytes)
    modified[modified.length-1]^=1
    await assert.rejects(rehearse(modified,secret),/Autenticação/)
    await assert.rejects(rehearse(bytes.subarray(0,20),secret),/incompleto/)
    await assert.rejects(seal(payload,Buffer.alloc(0)),/frase/)
    const inconsistent=JSON.parse(payload)
    inconsistent.tables['public.ccb_people'][0].user_id=authId
    await assert.rejects(seal(Buffer.from(JSON.stringify(inconsistent)),secret),/registro/)
    delete inconsistent.tables['public.ccb_memberships']
    await assert.rejects(seal(Buffer.from(JSON.stringify(inconsistent)),secret),/Formato/)
  })

  await t.test('a cópia existente não é sobrescrita e a CLI não devolve segredos ou nomes ao falhar',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'ccb-backup-'))
    const file=join(folder,'teste.ccb')
    try{
      await saveNew(file,bytes)
      await assert.rejects(saveNew(file,Buffer.from('outro')),{code:'EEXIST'})
      assert.deepEqual(await readFile(file),bytes)
      const wrong=pass()
      const r=spawnSync(process.execPath,['tools/backup/ccb.mjs','ensaiar',file],{input:wrong,windowsHide:true})
      assert.equal(r.status,1)
      const output=Buffer.concat([r.stdout,r.stderr])
      for(const v of [secret,wrong,authId,'Voluntária fictícia',file])assert.ok(!output.includes(v))
    }finally{await rm(file,{force:true});await rmdir(folder)}
  })
})
