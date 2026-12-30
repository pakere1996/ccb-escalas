import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { projetar } from '../tools/conciliacao/projecao.mjs'
import { collectiveInput, decodeConfig, teamLinks } from '../src/lib/collective.ts'
import { serviceSuggestions } from '../src/lib/dyadSuggestions.ts'
import { allowsService, serviceCatalog } from '../src/lib/serviceAccess.ts'
import { propose } from '../src/lib/autoRoster.ts'
import { teams } from '../src/types/model.ts'

const org=randomUUID()
const month='2027-01'
const common='Fictício A'
const patio='Fictício Pátio'
const sample=()=>{
  const roster=(team,people)=>({team,month,people,rows:[{slots:[{name:'NÃO COPIAR'}]}],
    blocks:[{name:'NÃO COPIAR'}],reserve:'NÃO COPIAR'})
  const som=[common,'Fictício B']
  const porta=[common,'Fictício C']
  const porteiros=[common,'Fictício D','Fictício E','Fictício F',patio,'Fictício G']
  const cycle=()=>({order:porteiros.slice(0,4),last:2})
  const pair=[common,'Fictício D']
  return {
    base:{som:roster('som',som),porta:roster('porta',porta),porteiros:roster('porteiros',porteiros)},
    rotations:{
      som:som.map((name,i)=>({name,weekdays:i?[1,4]:[0,1,2,3,4,5,6],rjm:i===1,skipEdges:i===1,
        rehearsal:2,meeting:1,extra:3})),
      porta:porta.map((name,i)=>({name,weekdays:[0,1,4],principal:!i,lateral:true,solo:!i,rjm:!i,rehearsal:!i,limit:i?2:4})),
      porteiros:{month,cycles:{
        0:{...cycle(),fixed:'FICTICIO PATIO'},1:cycle(),4:{...cycle(),fixed:'Fictício G'},
      },pairs:[pair,['Ficticio  Patio','Fictício E'],pair.slice()],lastPair:1,pairForMeeting:true},
    },
  }
}
const read=(data,team)=>decodeConfig(data.configs[team],team,teamLinks(data,org,team))

test('a projeção cria identidades distintas por equipe sem contas, privilégios, designações ou nome nos vínculos',()=>{
  const input=sample()
  const before=structuredClone(input)
  const output=projetar(input,org)
  assert.deepEqual(input,before)
  const {people,memberships,configs}=output
  assert.deepEqual(Object.keys(output).sort(),['configs','memberships','people'])
  assert.equal(people.length,10)
  assert.equal(memberships.length,people.length)
  assert.equal(people.filter(p=>p.name===common).length,3)
  const all=new Set([...people,...memberships].map(item=>item.id))
  assert.equal(all.size,20)
  for(const id of all)assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  const later=projetar(input,org)
  assert.ok([...later.people,...later.memberships].every(p=>!all.has(p.id)))
  for(const p of people){
    assert.deepEqual(p,{id:p.id,org_id:org,name:p.name,active:true,admin:false})
    const link=memberships.find(m=>m.person_id===p.id)
    assert.ok(link&&link.team!=='organistas')
    assert.deepEqual(link,{id:link.id,org_id:org,person_id:p.id,team:link.team,manager:false,starts_on:'2027-01-01'})
  }
  assert.doesNotMatch(JSON.stringify({configs,memberships}),/Fict[ií]cio|NÃO COPIAR|user_id|assignments/i)
  assert.deepEqual(Object.keys(configs),teams)
  assert.deepEqual(configs.organistas.setup.profiles,[])
  assert.deepEqual(configs.organistas.access.members,[])
})

test('as quatro equipes têm 21 tipos distintos e nenhuma habilitação automática nos 15 avulsos do Dyad',()=>{
  const data=projetar(sample(),org)
  for(const team of teams){
    const {setup,access,revision}=read(data,team)
    assert.equal(revision,null)
    assert.equal(setup.schedule,null)
    const suggestions=serviceSuggestions({team,custom:[],members:[]})
    assert.equal(access.custom.length,15)
    assert.deepEqual(access.custom,suggestions.map(s=>s.name))
    const catalog=serviceCatalog(access)
    assert.equal(catalog.length,21)
    assert.equal(new Set(catalog).size,21)
    for(const {name,similar} of suggestions.filter(s=>s.similar)){
      assert.ok(catalog.includes(name)&&catalog.includes(similar))
    }
    for(const person of access.members)for(const service of access.custom){
      assert.ok(!person.services.includes(service))
      assert.ok(!allowsService(access,person.name,service))
    }
  }
})

test('a ficha de origem distingue a R.J.M. de cada equipe, a lateral de apoio, os limites e os extremos de semana',()=>{
  const input=sample()
  const output=projetar(input,org)
  const sound=read(output,'som'),doors=read(output,'porta')
  assert.equal(allowsService(sound.access,common,'R.J.M.'),false)
  assert.equal(allowsService(sound.access,common,'Culto'),true)
  assert.equal(allowsService(sound.access,common,'Ensaio local'),true)
  assert.equal(allowsService(sound.access,common,'Reunião de encarregados'),true)
  assert.equal(allowsService(sound.access,common,'Culto extra'),true)
  assert.ok(sound.setup.profiles[0].week.every(d=>d.length===3))
  assert.equal(allowsService(sound.access,'Fictício B','R.J.M.'),true)
  assert.deepEqual(sound.setup.profiles[1].week[0],[0])
  assert.ok(sound.setup.profiles[1].skipFirst&&sound.setup.profiles[1].skipLast)
  assert.equal(allowsService(doors.access,common,'R.J.M.'),true)
  assert.equal(allowsService(doors.access,'Fictício C','R.J.M.'),false)
  assert.equal(allowsService(doors.access,'Fictício C','Ensaio local'),false)
  const support=doors.setup.profiles[1]
  assert.equal(support.solo,false)
  assert.equal(support.limit,2)
  const usable=doors.setup.roles[0].posts.filter(p=>support.posts.includes(p.id)).map(p=>p.name)
  assert.ok(usable.includes('Lateral (apoio)')&&!usable.includes('Principal')&&!usable.includes('Lateral'))
  input.rotations.som[0].rjm=true
  assert.ok(allowsService(read(projetar(input,org),'som').access,common,'R.J.M.'))
})

test('a grafia única do pátio segue o cadastro e os índices e as posições das duplas permanecem na geração',()=>{
  const input=sample()
  const data=projetar(input,org)
  const {setup}=read(data,'porteiros')
  const {gate}=setup
  assert.equal(gate.cycles[0].fixed,patio)
  assert.equal(gate.cycles[0].last,2)
  assert.deepEqual(gate.pairs[0],gate.pairs[2])
  assert.deepEqual(gate.pairs[1],[patio,'Fictício E'])
  const fixed=setup.profiles.find(p=>p.name===patio)
  assert.deepEqual(fixed.posts,[setup.roles[0].posts.find(p=>p.name==='Pátio').id])
  // A leitura da tabela devolve null para o término omitido na inclusão.
  const current={...data,memberships:data.memberships.map(m=>({...m,ends_on:null})),blocks:[],snapshots:[],reports:[]}
  const ctx=collectiveInput(current,org,'2027-02-01',read(data,'porteiros'))
  const {roster,vacancies}=propose(ctx.generation,ctx.previous,ctx.rules,true,ctx.access,ctx.setup)
  assert.equal(vacancies,0)
  assert.equal(roster.reserve,gate.pairs[1].join(' e '))
  const sundays=roster.rows.filter(r=>['07','14','21','28'].includes(r.date.slice(-2))&&r.service!=='R.J.M.')
  assert.equal(sundays.length,4)
  assert.ok(sundays.every(r=>r.slots.at(-1).name===patio))
})

test('ambiguidades e cadastros incompletos interrompem a projeção sem detalhar as fichas',()=>{
  for(const mutate of [
    x=>x.base.som.people.push('  Ficticio A '),
    x=>x.rotations.porta.push({...x.rotations.porta[0]}),
    x=>x.base.porteiros.people.push('Ficticio Patio'),
    x=>x.rotations.porteiros.cycles[0].order[0]='Fictício D',
    x=>x.rotations.porteiros.cycles[0].fixed='Inexistente',
    x=>x.rotations.porteiros.pairs[0][0]='Ficticio D',
    x=>x.rotations.som[0].weekdays.push(0),
    x=>x.rotations.som.pop(),
    x=>x.rotations.porta[0].name='Ficticio A',
    x=>x.base.porta.month='2026-12',
  ]){
    const input=sample()
    mutate(input)
    assert.throws(()=>projetar(input,org),error=>!/Fict[ií]cio|Inexistente|NÃO COPIAR/i.test(error.message))
  }
  assert.throws(()=>projetar(sample(),'inválido'),/congregação/)
})

test('o RPC coletivo aceita os quatro documentos no PGlite em memória, sem contas dos integrantes ou publicação',async t=>{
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
  for(const migration of ['20261229000100_ccb_etapa1','20261230000100_ccb_trocas','20261230000200_ccb_integracao']){
    await db.exec(readFileSync(new URL('../supabase/migrations/'+migration+'.sql',import.meta.url),'utf8'))
  }
  const admin=randomUUID()
  await db.query('insert into auth.users values ($1)',[admin])
  await db.query("insert into ccb_orgs(id,name) values ($1,'Local fictício')",[org])
  await db.query("insert into ccb_people(org_id,user_id,name,admin,active) values ($1,$2,'Conta para teste',true,true)",[org,admin])
  const {people,memberships,configs}=projetar(sample(),org)
  await db.transaction(async tx=>{
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[admin])
    for(const p of people)await tx.query('insert into ccb_people(id,org_id,name,active,admin) values ($1,$2,$3,$4,$5)',
      [p.id,p.org_id,p.name,p.active,p.admin])
    for(const m of memberships)await tx.query('insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on) values ($1,$2,$3,$4,$5,$6)',
      [m.id,m.org_id,m.person_id,m.team,m.manager,m.starts_on])
    for(const team of teams){
      const rpc=async(action,doc)=>(await tx.query('select ccb_team_config($1,$2,$3,$4) as result',
        [org,team,action,JSON.stringify(doc)])).rows[0].result
      const saved=await rpc('save',configs[team])
      assert.ok(saved.revision)
      const stored=await rpc('read',{})
      assert.deepEqual(stored,{...configs[team],revision:saved.revision})
      assert.equal(serviceCatalog(stored.access).length,21)
      assert.equal(stored.access.custom.length,15)
    }
  })
  const {rows:[state]}=await db.query(`select
    (select count(*) from ccb_people where user_id is null and not admin and active) as people,
    (select count(*) from ccb_memberships where not manager) as links,
    (select count(*) from ccb_snapshots) as snapshots,
    (select count(*) from ccb_private.publications) as publications,
    (select count(*) from auth.users) as accounts`)
  assert.deepEqual(state,{people:10,links:10,snapshots:0,publications:0,accounts:1})
})
