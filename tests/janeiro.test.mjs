import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { projetar } from '../tools/conciliacao/projecao.mjs'
import { referencias } from '../tools/conciliacao/janeiro.mjs'
import { collectiveInput, decodeConfig, teamLinks } from '../src/lib/collective.ts'

const org=randomUUID()
const month='2027-01'
const row=(day,service,time,slots)=>({id:'linha-'+day,date:month+'-'+day,service,time,
  slots:slots.map(([post,name])=>({post,name}))})
const roster=(team,people,rows)=>({team,month,people,rows,reserve:'RESERVA SEM DATA',blocks:[{name:'NÃO INCLUIR'}]})

function fixture() {
  const names=Array.from({length:6},(_,i)=>'Fictício '+(i+1))
  const [a,b,c,d,e,f]=names
  const base={
    som:roster('som',[a,b],[
      row('03','ENSAIO LOCAL + CULTO','17:00 / 19:30',[['Oficial',a],['R.J.M.',b]]),
      row('04','CULTO','19:30',[['Oficial',b]]),
      row('09','REUNIÃO ENCARREGADOS','14:00',[['Oficial',a]]),
    ]),
    porta:roster('porta',[a,b,c,d],[
      row('03','ENSAIO LOCAL + CULTO','17:00\n19:30',[['Principal',a],['Lateral',b],['Lateral (apoio)',c],['R.J.M.',d]]),
      row('04','CULTO','19:30',[['Principal',b],['Lateral',a]]),
    ]),
    porteiros:roster('porteiros',names,[
      row('03','ENSAIO LOCAL','17:00',[['Pátio','Ficticio  1'],['Pátio',d]]),
      row('03','Culto','19:30',[['Central',a],['Lateral/banheiro',b],['Pátio',c],['Pátio',d],['Pátio',e]]),
      row('09','REUNIÃO ENCARREGADOS','14:00',[['Pátio',a],['Pátio',f]]),
    ]),
  }
  const cycle=()=>({order:names.slice(0,4),last:2})
  const rotations={
    som:[a,b].map(name=>({name,weekdays:[0,1,4,6],rjm:name===b,skipEdges:false,meeting:1,rehearsal:2,extra:0})),
    porta:[a,b,c,d].map(name=>({name,weekdays:[0,1,4],principal:name!==c,lateral:true,solo:name!==c,
      rjm:name===d,rehearsal:name===a,limit:4})),
    porteiros:{month,cycles:{0:{...cycle(),fixed:e},1:cycle(),4:{...cycle(),fixed:f}},
      pairs:[[a,b],[c,d]],lastPair:1,pairForMeeting:true},
  }
  return {base,projection:projetar({base,rotations},org)}
}

test('somente o histórico de janeiro, sem anotações, reservas, publicações ou vinculação por nome entre equipes',()=>{
  const input=fixture()
  const before=structuredClone(input)
  const {base,projection}=input
  const result=referencias(base,projection,org)
  assert.deepEqual(input,before)
  assert.deepEqual(result.map(s=>s.team),['som','porta','porteiros'])
  assert.deepEqual(result.map(s=>s.assignments.length),[4,6,9])
  assert.doesNotMatch(JSON.stringify(result),/Fict[ií]cio|RESERVA SEM DATA|NÃO INCLUIR|publica|warnings|blocks/i)
  for(const snapshot of result){
    assert.deepEqual(Object.keys(snapshot).sort(),['assignments','month','org_id','team','version'])
    assert.equal(snapshot.month,'2027-01-01')
    assert.equal(snapshot.org_id,org)
    for(const a of snapshot.assignments){
      assert.deepEqual(Object.keys(a).sort(),['date','membership_id','post','service','shift'])
      assert.equal(projection.memberships.find(m=>m.id===a.membership_id).team,snapshot.team)
    }
  }
  const [sound,door,gate]=result.map(r=>r.assignments)
  assert.deepEqual(sound.map(a=>[a.service,a.shift]),[
    ['R.J.M.','morning'],['Ensaio local + culto','night'],['Culto','night'],['Reunião de encarregados','afternoon'],
  ])
  assert.deepEqual(door.slice(0,4).map(a=>[a.service,a.post,a.shift]),[
    ['R.J.M.','R.J.M.','morning'],['Culto','Principal','night'],['Culto','Lateral','night'],['Culto','Lateral (apoio)','night'],
  ])
  assert.equal(gate[0].membership_id,gate[2].membership_id)
  assert.equal(gate[0].shift,'afternoon')
  assert.equal(gate[2].shift,'night')
  assert.ok(gate.every(a=>a.service!=='R.J.M.'))
  assert.equal(new Set([sound[1],door[1],gate[2]].map(a=>a.membership_id)).size,3)
})

test('dados fora do escopo ou associação incerta falham antes de produzir a lista',()=>{
  const trial=mutate=>{
    const {base,projection}=fixture()
    mutate(base,projection)
    assert.throws(()=>referencias(base,projection,org),e=>!/Fict[ií]cio|NÃO INCLUIR/.test(e.message))
  }
  trial(base=>{base.som.month='2027-02'})
  trial(base=>{base.porta.rows[0].date='2027-01-32'})
  trial(base=>{base.som.rows[0].service='NÃO INCLUIR'})
  trial(base=>{base.som.rows[1].slots[0].name='Ficticio 2'})
  trial(base=>{base.som.rows[0].slots[1].name=base.som.people[0]})
  trial(base=>{base.porta.rows[0].slots[2].name=''})
  trial(base=>{base.porteiros.rows[0].time='25:00'})
  trial(base=>{base.porteiros.rows[1].slots[0].post='Oficial'})
  trial(base=>{base.porteiros.rows[1].slots[0].name='Fictício 2'})
  trial((_,p)=>{p.people.at(-1).name='FICTICIO 1'})
  trial((_,p)=>{p.memberships[0].org_id=randomUUID()})
  trial((_,p)=>{p.memberships[0].ends_on='2027-01-02'})
  trial((_,p)=>{p.people[0].active=false})
  trial((_,p)=>{p.configs.porta.access.members[3].services=[]})
})

test('SQL local valida as referências com os perfis vigentes e o calendário coletivo as lê para fevereiro',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    create role authenticated;
    create role anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `)
  for(const file of ['20261229000100_ccb_etapa1','20261230000100_ccb_trocas','20261230000200_ccb_integracao']){
    await db.exec(readFileSync(new URL('../supabase/migrations/'+file+'.sql',import.meta.url),'utf8'))
  }
  const admin=randomUUID()
  await db.query('insert into auth.users values ($1)',[admin])
  await db.query("insert into ccb_orgs(id,name) values ($1,'Local de teste')",[org])
  await db.query("insert into ccb_people(org_id,user_id,name,admin,active) values ($1,$2,'Conta fictícia',true,true)",[org,admin])
  const {base,projection}=fixture()
  const snapshots=referencias(base,projection,org)
  const {people,memberships,configs}=projection
  await db.transaction(async tx=>{
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[admin])
    for(const p of people)await tx.query('insert into ccb_people(id,org_id,name,active,admin) values ($1,$2,$3,$4,$5)',
      [p.id,org,p.name,p.active,p.admin])
    for(const m of memberships)await tx.query('insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on) values ($1,$2,$3,$4,$5,$6)',
      [m.id,org,m.person_id,m.team,m.manager,m.starts_on])
    for(const s of snapshots){
      await tx.query("select ccb_team_config($1,$2,'save',$3)",[org,s.team,JSON.stringify(configs[s.team])])
      const {rows:[saved]}=await tx.query(`insert into ccb_snapshots(org_id,team,month,version,assignments)
        values ($1,$2,$3,$4,$5) returning month::text,org_id,team,version,assignments,warnings`,
        [org,s.team,s.month,s.version,JSON.stringify(s.assignments)])
      assert.deepEqual(saved,{...s,warnings:[]})
      const data={people,memberships:memberships.map(m=>({...m,ends_on:null})),blocks:[],reports:[],snapshots:[saved]}
      const config=decodeConfig(configs[s.team],s.team,teamLinks(data,org,s.team))
      const {previous}=collectiveInput(data,org,'2027-02-01',config)
      assert.equal(previous.rows.flatMap(r=>r.slots).length,s.assignments.length)
      assert.equal(previous.month,month)
    }
  })
  assert.equal((await db.query('select count(*) as n from ccb_private.publications')).rows[0].n,0)
})
