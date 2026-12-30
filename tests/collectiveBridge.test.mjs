import test from 'node:test'
import assert from 'node:assert/strict'
import { collectiveInput, decodeConfig, encodeConfig, fromSnapshot, teamLinks, toSnapshot } from '../src/lib/collective.ts'
import { parseReference } from '../src/lib/reference.ts'
import { defaultSetup, profileFor } from '../src/lib/teamSetup.ts'
import { fixedRule } from '../src/lib/fixedSchedule.ts'
import { regularServices, sundayMeeting } from '../src/lib/draft.ts'
import { propose } from '../src/lib/autoRoster.ts'
import { teams } from '../src/types/model.ts'

const org='local'
const month='2027-02-01'
const date='2027-02-02'
const service='Serviço de Apoio CCB'
const post='Recepção Externa'
const member=(id,team)=>({id:'link-'+id,person_id:'p-'+id,org_id:org,team,starts_on:'2027-01-01',ends_on:null,manager:false})
const person=id=>({id:'p-'+id,name:'Exemplo '+id,org_id:org,user_id:null,active:true,admin:false})
const block=(id,change={})=>({
  id:'b-'+id,org_id:org,membership_id:'link-'+id,starts_on:date,ends_on:date,
  pattern:'period',weekdays:[],excluded:[],shift:'afternoon',service,uncertain:false,cancelled:false,...change,
})
const report=(team,change={})=>({
  id:'report',org_id:org,date,time:'14:30',service,teams:[team],status:'approved',...change,
})
function source(team){
  return {
    people:[person('A'),person('B'),person('C'),{...person('D'),active:false}],
    memberships:['A','B','C','D'].map(id=>member(id,team)),
    blocks:[block('A'),block('B',{cancelled:true}),block('B',{org_id:'other'}),block('B',{shift:'night'})],
    reports:[],snapshots:[],audit:[],grades:[],confirmations:[],
  }
}
function setupFor(team){
  const setup=defaultSetup(team)
  setup.roles.push({id:'role',name:'Apoio',active:true,posts:[{id:'custom',name:post,active:true}]})
  const names=['Exemplo A','Exemplo B','Exemplo D']
  setup.profiles=names.map(name=>({...profileFor(setup,name),posts:['custom']}))
  setup.schedule=[{...fixedRule('first',service,2,'14:30',1),posts:[{postId:'custom',count:1}]}]
  const access={team,custom:[service],members:names.map(name=>({name,services:[service]}))}
  return {setup,access,revision:'123'}
}
function preview(data,config){
  const c=collectiveInput(data,org,month,config)
  const plan=propose(c.generation,c.previous,c.rules,true,c.access,c.setup)
  return {c,plan}
}

function usualSetup(team) {
  const setup=defaultSetup(team)
  const names=['Exemplo A','Exemplo B','Exemplo C']
  setup.profiles=names.map(name=>profileFor(setup,name))
  const services=['Culto','Ensaio local','R.J.M.','Reunião de encarregados','Culto extra']
  return {setup,access:{team,custom:[],members:names.map(name=>({name,services}))},revision:null}
}

test('comunicados já cobertos pelo calendário habitual preservam todos os postos nas quatro equipes',()=>{
  for(const team of teams){
    const data=source(team)
    const config=usualSetup(team)
    const sunday='2027-02-07'
    const reports=[
      [sunday,'RJM','10:00'],[sunday,'Reunião de Jovens e Menores','10:00:00'],
      [sunday,'Ensaio local','17:00'],[sunday,'Culto oficial','19:30'],
      [sunday,'Ensaio local + culto','17:00'],['2027-02-01','Culto','19:30:00'],
    ]
    if(team!=='porta')reports.push(['2027-02-06','Encarregados','14:00'])
    data.reports=reports.map(([date,service,time],i)=>report(team,{date,service,time,id:'r'+i}))
    const {c,plan}=preview(data,config)
    assert.deepEqual(c.generation.rows,[],team)
    const list=rows=>rows.map(row=>[row.date,row.service,row.time,row.slots.map(s=>s.post)])
    assert.deepEqual(list(plan.roster.rows),list(regularServices(team,'2027-02',c.roster.organServices)),team)
  }
})

test('uma R.J.M. extra usa os postos próprios, preserva o horário habitual e respeita o calendário vazio',()=>{
  for(const team of teams){
    const data=source(team)
    const config=usualSetup(team)
    const date='2027-02-14'
    data.reports=[report(team,{date,service:'RJM',time:'15:00'}),report(team,{date,service:'R.J.M.',time:'15:00:00',id:'r2'})]
    const meetings=()=>preview(data,config).plan.roster.rows.filter(r=>r.date===date&&r.service==='R.J.M.')
    const rows=meetings()
    assert.deepEqual(rows.map(r=>r.time),['10:00','15:00'],team)
    for(const row of rows)assert.deepEqual(row.slots.map(s=>s.post),sundayMeeting(team,date).slots.map(s=>s.post),team)
    config.setup.schedule=[]
    assert.deepEqual(meetings().map(r=>r.time),['15:00'],team)
  }
})

test('a geração coletiva independe de uma competência fixa e preserva o mês base dos ciclos configurados',()=>{
  for(const team of ['som','porta','organistas']){
    const data=source(team)
    data.memberships.forEach(m=>{m.starts_on='2026-01-01'})
    const c=collectiveInput(data,org,'2026-12-01',usualSetup(team))
    assert.equal(c.rules.porteiros.month,'2026-11')
    c.rules.porteiros.month='2027-03'
    const plan=propose(c.generation,c.previous,c.rules,true,c.access,c.setup)
    assert.ok(plan.roster.rows.length>0,team)
  }
  const data=source('porteiros')
  const config=usualSetup('porteiros')
  const {rules}=collectiveInput(data,org,month,config)
  config.setup.gate={...rules.porteiros,month:'2027-03'}
  assert.throws(()=>preview(data,config),/03\/2027/)
})

test('vínculos respeitam equipe e comum, distinguem homônimos e não gravam nomes nas configurações',()=>{
  const data=source('porteiros')
  data.people[0].name='Modelo'
  data.people[1].name='  MÓDELO '
  data.people[3].active=true
  data.memberships.push({...member('C','som'),id:'som-C'},{...member('A','porteiros'),id:'other-A',org_id:'other'})
  data.people.push(person('E'),{...person('F'),org_id:'other'})
  data.memberships.push(member('E','porteiros'),member('F','porteiros'))
  const links=teamLinks(data,org,'porteiros')
  assert.equal(links.length,5)
  const [a,b,c,d,e]=links.map(link=>link.name)
  assert.notEqual(a,b)
  assert.ok(a.includes('link-A') && b.includes('link-B'))
  const config=decodeConfig({revision:null,setup:null,access:null},'porteiros',links)
  config.setup.profiles.push(profileFor(config.setup,a))
  config.access.members.push({name:b,services:['Culto']})
  const cycle=()=>({order:[a,b,c,d],last:1})
  config.setup.gate={month:'2027-01',cycles:{0:{...cycle(),fixed:e},1:cycle(),4:{...cycle(),fixed:e}},
    pairs:[[a,b]],lastPair:1,pairForMeeting:true}
  const wire=encodeConfig(config,links)
  assert.equal(wire.setup.profiles[0].membership_id,'link-A')
  assert.equal(wire.access.members[0].membership_id,'link-B')
  assert.deepEqual(wire.setup.gate.cycles[0].order,['link-A','link-B','link-C','link-D'])
  assert.equal(wire.setup.gate.cycles[0].fixed,'link-E')
  assert.deepEqual(wire.setup.gate.pairs,[['link-A','link-B']])
  assert.doesNotMatch(JSON.stringify(wire),/Modelo|MÓDELO|Exemplo/)
  assert.deepEqual(decodeConfig(wire,'porteiros',links),config)
  assert.throws(()=>decodeConfig(wire,'porta',links),/equipe/)
  assert.throws(()=>decodeConfig(wire,'porteiros',links.slice(1)),/Vínculo/)
  assert.throws(()=>encodeConfig(config,[...links,links[0]]),/ambíguo/)
})

test('referência opcional aceita somente serviço e posto reconhecidos, com vínculo local e a grafia do catálogo',()=>{
  for(const team of teams){
    const {people,memberships}=source(team)
    const entry={name:'EXEMPLO A',date,shift:'afternoon',service:service.toUpperCase(),post}
    const raw=JSON.stringify({format:'ccb-escala/v1',team,month,version:'V1',warnings:[],assignments:[entry]})
    const parse=catalog=>parseReference(raw,team,month,people,memberships,catalog)
    assert.throws(()=>parse(),/Serviço inválido/)
    assert.throws(()=>parse({services:[service],posts:[]}),/Posto inválido/)
    assert.throws(()=>parse({services:[],posts:[post]}),/Serviço inválido/)
    const catalog={services:[service],posts:[post]}
    const result=parse(catalog)
    assert.deepEqual(result.assignments,[{membership_id:'link-A',date,shift:'afternoon',service,post}])
    assert.doesNotMatch(JSON.stringify(result),/EXEMPLO A/)
    assert.throws(()=>parseReference(raw,team,month,[...people,{...person('E'),org_id:'other'}],memberships,catalog),/congregação/)
    people[1].name=people[0].name
    assert.throws(()=>parse(catalog),/ambíguo/)
  }
})

test('as quatro equipes geram e convertem um tipo e posto próprios sem incluir inativos, bloqueados ou pessoas sem perfil',()=>{
  for(const team of teams){
    const data=source(team)
    const before=structuredClone(data)
    const config=setupFor(team)
    const links=teamLinks(data,org,team)
    const restored=decodeConfig(encodeConfig(config,links),team,links)
    assert.deepEqual(restored,config)
    const {c,plan}=preview(data,restored)
    assert.deepEqual(c.roster.people,['Exemplo A','Exemplo B','Exemplo C'])
    assert.deepEqual(c.generation.people,['Exemplo A','Exemplo B'])
    assert.equal(c.roster.blocks.length,2)
    assert.equal(plan.vacancies,0,team)
    assert.equal(plan.roster.rows.length,1)
    assert.deepEqual(plan.roster.rows[0].slots,[{post,name:'Exemplo B'}])
    const snapshot=toSnapshot(plan.roster,month,data,org,restored)
    assert.deepEqual(snapshot.assignments,[{membership_id:'link-B',service,post,date,shift:'afternoon'}])
    assert.deepEqual(snapshot.warnings,[])
    assert.equal(snapshot.org_id,org)
    assert.equal(snapshot.team,team)
    assert.doesNotMatch(JSON.stringify(snapshot),/Exemplo [ABCD]/)
    const historical=fromSnapshot(team,month,links,snapshot)
    assert.deepEqual(historical.rows[0].slots,plan.roster.rows[0].slots)
    assert.deepEqual(data,before)
  }
})

test('restrições recorrentes, exceções e vigências são expandidas somente no mês e equipe escolhidos',()=>{
  const data=source('som')
  data.memberships[1].starts_on='2027-02-02'
  data.memberships[1].ends_on='2027-02-27'
  data.memberships.push({...member('B','porta'),id:'another'})
  data.blocks=[block('A',{pattern:'weekly',weekdays:[2],ends_on:null,excluded:['2027-02-09']}),
    block('B',{membership_id:'another',shift:'all'})]
  const {roster}=collectiveInput(data,org,month,setupFor('som'))
  const dates=name=>roster.blocks.filter(b=>b.name===name).map(b=>b.start)
  assert.deepEqual(dates('Exemplo A'),['2027-02-02','2027-02-16','2027-02-23'])
  assert.deepEqual(dates('Exemplo B'),['2027-02-01','2027-02-28'])
  assert.ok(roster.blocks.filter(b=>b.name==='Exemplo B').every(b=>b.shift==='all'))
})

test('aviso aprovado coincidente respeita o posto da recorrência e não cria um segundo serviço',()=>{
  const data=source('som')
  data.reports=[report('som'),report('som',{id:'pending',time:null,date:'2027-02-17'}),
    report('som',{id:'cancelled',date:'2027-02-19',status:'cancelled'}),
    report('porta',{id:'other-team',date:'2027-02-21'}),report('som',{id:'other-org',org_id:'other',date:'2027-02-28'})]
  const config=setupFor('som')
  const {c,plan}=preview(data,config)
  assert.equal(c.pending.length,1)
  assert.match(c.pending[0],/17/)
  assert.equal(plan.roster.rows.length,1)
  assert.deepEqual(plan.roster.rows[0].slots,[{post,name:'Exemplo B'}])
  assert.equal(toSnapshot(plan.roster,month,data,org,config).assignments.length,1)
})

test('comunicados avulsos de mesmo horário só geram uma linha e o arquivamento suspende a sugestão',()=>{
  const data=source('som')
  data.reports=[report('som'),report('som',{id:'second',service:service.toUpperCase()})]
  const config=setupFor('som')
  config.setup.schedule=[]
  config.setup.profiles.forEach(profile=>{profile.posts=[config.setup.roles[0].posts[0].id]})
  const {plan}=preview(data,config)
  assert.equal(plan.roster.rows.length,1)
  const result=toSnapshot(plan.roster,month,data,org,config)
  assert.deepEqual(result.assignments,[{membership_id:'link-B',date,shift:'afternoon',service,post:'Oficial'}])
  config.access.inactive=[service]
  const {roster,pending}=collectiveInput(data,org,month,config)
  assert.equal(roster.rows.length,0)
  assert.match(pending.join(' '),/arquivado/)
})

test('o registro final confere de novo o mês, vigência, bloqueios, arquivamento e acumulação da prévia',()=>{
  const data=source('som')
  const config=setupFor('som')
  const {plan}=preview(data,config)
  const roster=plan.roster
  const save=(draft=roster,input=data,settings=config)=>toSnapshot(draft,month,input,org,settings)
  assert.throws(()=>save({...roster,month:'2027-03'}),/mês/)
  assert.throws(()=>save({...roster,rows:[{...roster.rows[0],date:'2027-03-02'}]}),/fora do mês/)
  assert.throws(()=>save({...roster,rows:[...roster.rows,...roster.rows]}),/acúmulo/)
  assert.throws(()=>save(roster,{...data,blocks:[block('B')]}),/indisponibilidade/)
  assert.throws(()=>save(roster,data,{...config,access:{...config.access,inactive:[service]}}),/arquivado/)
  data.memberships[1].ends_on='2027-02-01'
  assert.throws(()=>save(),/vigência/)
})
