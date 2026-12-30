import test from 'node:test'
import assert from 'node:assert/strict'
import {configuredCalendar, fixedRule, organistPostPlan} from '../src/lib/fixedSchedule.ts'
import {propose} from '../src/lib/autoRoster.ts'
import {defaultSetup, profileFor} from '../src/lib/teamSetup.ts'

const team='organistas'
const names=['Exemplo A','Exemplo B','Exemplo C']
const options=['Culto','R.J.M.','Ensaio local','Reunião de encarregados']
const roster=()=>({team,month:'2027-02',people:names.slice(),rows:[],blocks:[],reserve:'',organServices:options.slice()})
const posts=['Meia Hora','Culto']
const setupFor=(input,skills)=>{
  const original=defaultSetup(team)
  original.schedule=[fixedRule('mon','Culto',1,'19:30',1)]
  const {next}=organistPostPlan(input,original,true)
  next.profiles=skills.map((skills,i)=>({...profileFor(next,names[i]),
    posts:skills.map(name=>next.roles[0].posts.find(p=>p.name===name).id)}))
  return next
}

test('o atalho cadastra apenas os dois postos personalizados, sem conceder aptidões ou tocar no rascunho',()=>{
  const input=roster()
  input.rows=[{id:'saved',date:'2027-02-01',time:'19:30',service:'Culto',slots:[{post:'Organista',name:names[0]}]}]
  const setup=defaultSetup(team)
  setup.profiles=[profileFor(setup,names[0])]
  const before=structuredClone({input,setup})
  const {next,added,changed}=organistPostPlan(input,setup)
  assert.deepEqual(added,posts)
  assert.deepEqual(changed,[])
  assert.equal(next.schedule,null)
  assert.deepEqual(next.profiles,setup.profiles)
  assert.deepEqual(profileFor(next,names[1]).posts,['base-organistas-0'])
  assert.deepEqual(next.roles[0].posts.slice(1).map(p=>p.id),['organistas-meia-hora','organistas-culto'])
  assert.deepEqual({input,setup},before)
  const second=organistPostPlan(input,next)
  assert.deepEqual(second.next,next)
  assert.deepEqual(second.added,[])
  assert.throws(()=>organistPostPlan({...input,team:'som'},setup),/Organistas/)
  assert.throws(()=>organistPostPlan(input,defaultSetup('porta')),/Organistas/)
})

test('a aplicação opcional preserva as datas e altera só os postos dos cultos habituais',()=>{
  const input=roster()
  const setup=defaultSetup(team)
  const before=configuredCalendar(input,setup)
  const {next,changed}=organistPostPlan(input,setup,true)
  assert.equal(changed.length,3)
  assert.equal(setup.schedule,null)
  const after=configuredCalendar(input,next)
  const agenda=rows=>rows.map(r=>[r.date,r.time,r.service])
  assert.deepEqual(agenda(after),agenda(before))
  for(const row of after)assert.deepEqual(row.slots.map(s=>s.post),row.service==='Culto'?posts:['Organista'])
  assert.deepEqual(organistPostPlan(input,next,true).changed,[])
  const plan=propose(input,undefined,undefined,true,undefined,next)
  const worship=plan.roster.rows.filter(r=>r.service==='Culto')
  assert.ok(worship.length>0&&worship.every(r=>r.slots.every(s=>!s.name)))
  assert.equal(plan.vacancies,worship.length*2)
  assert.equal(organistPostPlan({...input,organServices:['R.J.M.']},setup,true).next.schedule,null)
})

test('regras personalizadas exigem confirmação adicional e preservam horários, vigência e exceções',()=>{
  const input=roster()
  const setup=defaultSetup(team)
  setup.schedule=[
    {...fixedRule('custom','Culto',0,'18:30'),excluded:['2027-02-07'],start:'2027-02-01',posts:[{postId:'base-organistas-0',count:2}]},
    {...fixedRule('inactive','Culto',1,'19:30'),active:false},
    fixedRule('extra','Culto extra',2,'19:30'),
    fixedRule('rjm','R.J.M.',0,'10:00'),
    fixedRule('practice','Ensaio local',0,'17:00',1),
  ]
  const first=organistPostPlan(input,setup,true)
  assert.equal(first.customized.length,1)
  assert.deepEqual(first.next.schedule,setup.schedule)
  const {next}=organistPostPlan(input,first.next,true,true)
  assert.deepEqual(next.schedule.slice(1),setup.schedule.slice(1))
  assert.deepEqual({...next.schedule[0],posts:[]},{...setup.schedule[0],posts:[]})
  const cults=configuredCalendar(input,next).filter(r=>r.service==='Culto')
  assert.deepEqual(cults.map(r=>r.date),['2027-02-14','2027-02-21','2027-02-28'])
  assert.ok(cults.every(r=>r.slots.length===2))
})

test('um posto já cadastrado conserva seu ID e conflitos de cargo, inatividade ou renomeação bloqueiam a inclusão',()=>{
  const input=roster()
  const setup=defaultSetup(team)
  const existing={id:'existing',name:'MEIA HORA',active:true}
  setup.roles[0].posts.push(existing)
  const {next,added}=organistPostPlan(input,setup,true)
  assert.deepEqual(added,['Culto'])
  assert.equal(next.schedule.find(r=>r.service==='Culto').posts[0].postId,'existing')
  existing.active=false
  assert.throws(()=>organistPostPlan(input,setup),/Reative/)
  setup.roles[0].posts.pop()
  setup.roles.push({id:'other',name:'Outro',active:true,posts:[existing]})
  assert.throws(()=>organistPostPlan(input,setup),/conflito/)
  next.roles[0].posts.at(-1).name='Outro'
  assert.throws(()=>organistPostPlan(input,next),/conflito/)
})

test('a prévia reserva a aptidão exclusiva, mantém escolhas salvas e não escala a mesma pessoa nos dois postos',()=>{
  const input=roster()
  const setup=setupFor(input,[posts,['Meia Hora']])
  const plan=propose(input,undefined,undefined,true,undefined,setup)
  const [row]=plan.roster.rows
  assert.deepEqual(row.slots.map(s=>s.name),[names[1],names[0]])
  assert.equal(plan.vacancies,0)
  row.slots[0].name=names[0]
  row.slots[1].name=''
  const saved=propose(plan.roster,undefined,undefined,true,undefined,setup)
  assert.deepEqual(saved.roster.rows[0].slots.map(s=>s.name),[names[0],''])
  assert.equal(saved.vacancies,1)
  assert.match(saved.warnings.join(' '),/para Culto/)
})

test('a rotação de cada posto continua entre competências e respeita bloqueios e habilitação por serviço',()=>{
  const input=roster()
  const setup=setupFor(input,[posts,posts,posts])
  const first=propose(input,undefined,undefined,true,undefined,setup).roster
  assert.deepEqual(first.rows[0].slots.map(s=>s.name),names.slice(0,2))
  const march={...input,month:'2027-03'}
  const second=propose(march,first,undefined,true,undefined,setup)
  assert.deepEqual(second.roster.rows[0].slots.map(s=>s.name),names.slice(1))
  input.blocks.push({id:'x',name:names[1],start:'2027-02-01',end:'2027-02-01',service:'Culto',shift:'night'})
  const access={team,custom:[],members:[{name:names[2],services:['R.J.M.']}]}
  const restricted=propose(input,undefined,undefined,true,access,setup)
  assert.deepEqual(restricted.roster.rows[0].slots.map(s=>s.name),[names[0],''])
  assert.equal(restricted.vacancies,1)
})

test('horários sobrepostos e limites de cada integrante impedem novas designações',()=>{
  const input=roster()
  const setup=setupFor(input,[posts,posts,posts])
  setup.profiles[1].limit=1
  input.rows=[
    {id:'other',date:'2027-02-01',service:'Ensaio local',time:'17:00 / 19:30',slots:[{post:'Meia Hora',name:names[0]}]},
    {id:'earlier',date:'2027-02-01',service:'R.J.M.',time:'10:00',slots:[{post:'Culto',name:names[1]}]},
  ]
  const plan=propose(input,undefined,undefined,true,undefined,setup)
  const row=plan.roster.rows.find(r=>r.service==='Culto')
  assert.deepEqual(row.slots.map(s=>s.name),[names[2],''])
  assert.equal(plan.vacancies,1)
})

test('uma organista que exige acompanhamento recebe uma companheira apta, sem substituir nomes salvos',()=>{
  const input=roster()
  const setup=setupFor(input,[posts,posts,['Culto']])
  setup.profiles[0].solo=false
  setup.profiles[1].solo=false
  const plan=propose(input,undefined,undefined,true,undefined,setup)
  assert.deepEqual(plan.roster.rows[0].slots.map(s=>s.name),[names[0],names[2]])
  assert.equal(plan.vacancies,0)
  setup.profiles[2].active=false
  const blocked=propose(input,undefined,undefined,true,undefined,setup)
  assert.equal(blocked.vacancies,2)
  assert.match(blocked.warnings.join(' '),/acompanhante/)
})
