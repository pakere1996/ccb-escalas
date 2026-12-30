import test from 'node:test'
import assert from 'node:assert/strict'
import { initialMonth } from '../src/lib/planning.ts'
import { defaultSetup,profileFor } from '../src/lib/teamSetup.ts'
import { previewServices,propose } from '../src/lib/autoRoster.ts'
import { collectiveInput } from '../src/lib/collective.ts'
import { effectiveServices } from '../src/lib/serviceAccess.ts'
import { defaultFixedRules,fixedRule,onSingleDate } from '../src/lib/fixedSchedule.ts'

test('o administrador começa no próximo mês aberto quando janeiro já está salvo nas três equipes',()=>{
  const saved=['som','porta','porteiros'].map(team=>({org_id:'a',team,month:'2027-01-01',assignments:[{}]}))
  const start=(rows,admin=true)=>initialMonth(rows,'a',admin,'2026-12-30')
  assert.equal(start(saved),'2027-02-01')
  assert.equal(start(saved,false),'2027-01-01')
  assert.equal(start(saved.slice(1)),'2027-01-01')
  assert.equal(start([{...saved[0],org_id:'b'},...saved.slice(1)]),'2027-01-01')
  assert.equal(start([{...saved[0],assignments:[]},...saved.slice(1)]),'2027-01-01')
})

function fixture(){
  const org='a',team='som'
  const people=Array.from({length:8},(_,i)=>({id:'person-'+i,name:'Exemplo '+i,org_id:org,active:true}))
  const memberships=people.map((p,i)=>({id:'member-'+i,person_id:p.id,org_id:org,starts_on:'2027-01-01',ends_on:null,team}))
  const rules={som:people.map(({name},i)=>({name,weekdays:[0,1,4,6],rjm:i<5,skipEdges:false,meeting:0,extra:0,rehearsal:0})),porta:[],porteiros:{month:'2027-01'}}
  const setup=defaultSetup(team)
  setup.profiles=people.map(p=>profileFor(setup,p.name,rules))
  const access=effectiveServices({team,custom:[],members:[]},people.map(p=>p.name),rules)
  return {data:{people,memberships,blocks:[],reports:[],snapshots:[],confirmations:[]},doc:{setup,access,revision:null}}
}

test('a confirmação opcional não altera o rodízio e um impedimento registrado já vale na prévia',()=>{
  const {data,doc}=fixture()
  const generate=()=>{
    const c=collectiveInput(data,'a','2027-02-01',doc)
    return propose(c.generation,c.previous,c.rules,true,c.access,c.setup)
  }
  const plan=generate()
  assert.equal(plan.assigned,17)
  const names=p=>p.roster.rows.map(r=>r.slots.map(s=>s.name))
  data.confirmations=data.memberships.map(m=>({membership_id:m.id,month:'2027-02-01',needs_review:false}))
  assert.deepEqual(names(generate()),names(plan))
  data.confirmations=[]
  const person=data.people.find(p=>p.name===names(plan)[0][0])
  data.blocks.push({id:'one',org_id:'a',membership_id:data.memberships.find(m=>m.person_id===person.id).id,
    starts_on:'2027-02-01',ends_on:'2027-02-01',shift:'all',cancelled:false,service:null,pattern:'period',excluded:[],weekdays:[],uncertain:false})
  assert.notEqual(names(generate())[0][0],person.name)
})

test('a tela inicial conta pessoas, sem duplicar dias nem contar o início do vínculo como ausência',()=>{
  const {data,doc}=fixture()
  const count=()=>collectiveInput(data,'a','2027-02-01',doc).blocked
  data.memberships[0].starts_on='2027-02-10'
  assert.equal(count(),0)
  const block={id:'one',org_id:'a',membership_id:data.memberships[0].id,starts_on:'2027-02-01',ends_on:'2027-02-09',
    shift:'all',cancelled:false,service:null,pattern:'period',excluded:[],weekdays:[],uncertain:false}
  data.blocks.push(block)
  assert.equal(count(),0)
  block.ends_on='2027-02-18'
  assert.equal(count(),1)
  data.blocks.push({...block,id:'two',membership_id:data.memberships[1].id})
  assert.equal(count(),2)
  block.cancelled=true
  assert.equal(count(),1)
})

test('a agenda da tela inicial é a mesma da prévia com serviço avulso, aviso repetido e ensaio local',()=>{
  const {data,doc}=fixture()
  const roster={month:'2027-02',team:'som'}
  doc.setup.schedule=[...defaultFixedRules(roster),onSingleDate(fixedRule('avulso','Culto extra',0,'17:00'),'2027-02-16')]
  data.reports.push({id:'aviso',org_id:'a',teams:['som'],date:'2027-02-16',time:'17:00',service:'Culto extra',status:'approved'})
  const c=collectiveInput(data,'a','2027-02-01',doc)
  const before=structuredClone(c.generation)
  const rows=previewServices(c.generation,c.setup,c.access)
  const plan=propose(c.generation,c.previous,c.rules,true,c.access,c.setup)
  const times=events=>events.map(r=>[r.date,r.time,r.service,r.slots.map(s=>s.post)])
  assert.deepEqual(times(rows),times(plan.roster.rows))
  assert.equal(rows.filter(r=>r.service==='Culto extra').length,1)
  assert.equal(rows.filter(r=>r.service==='R.J.M.').length,4)
  assert.ok(rows.some(r=>r.date==='2027-02-07'&&r.time==='17:00 / 19:30'))
  assert.deepEqual(c.generation,before)
})
