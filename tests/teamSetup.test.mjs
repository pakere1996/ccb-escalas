import {test} from 'node:test'
import assert from 'node:assert/strict'
import { activePosts, canReserve, defaultSetup, editorSetup, eligiblePost, matchesWeek, profileFor, readSetup, rosterWithProfiles,
  rulesWithProfiles, setupWarnings, writeSetup } from '../src/lib/teamSetup.ts'
import { fixedRule } from '../src/lib/fixedSchedule.ts'
import { emptyStandardRows, propose } from '../src/lib/autoRoster.ts'
import { newService, regularServices } from '../src/lib/draft.ts'
import { effectiveServices, selectedRules } from '../src/lib/serviceAccess.ts'
import { handleApi } from '../tools/private/worker.mjs'

const people=['A','B','C','D','E','F','G','H']
const rules={
  som:people.map((name,i)=>({name,weekdays:[0,1,2,3,4,5,6],rjm:i<5,skipEdges:false,rehearsal:0,meeting:0,extra:0})),
  porta:people.map((name,i)=>({name,weekdays:[0,1,4],principal:true,lateral:true,solo:true,rjm:i<5,rehearsal:i<3,limit:4})),
  porteiros:{month:'2027-01',cycles:{0:{order:people.slice(0,4),last:1,fixed:'E'},1:{order:people.slice(0,4),last:1},
    4:{order:people.slice(0,4),last:1,fixed:'E'}},pairs:[['B','C'],['G','H']],lastPair:2,pairForMeeting:true},
}
const source=team=>({team,month:'2027-02',people:people.slice(),rows:[],reserve:'',blocks:[],...(team==='organistas'?{organServices:['Culto']}: {})})
const service=(name,date='2027-02-01',time='19:30')=>({...newService('som',date),service:name,time})
const profile=(setup,name,extra={})=>({...profileFor(setup,name,rules),...extra})
const empty=()=>Array.from({length:7},()=>[])
const standard=team=>({team,custom:[],members:[]})
function fill(roster,setup,access=standard(roster.team),calendar=true){
  const overrides=rulesWithProfiles(rules,setup)
  const effective=effectiveServices(access,rosterWithProfiles(roster,setup).people,overrides)
  return propose(roster,undefined,selectedRules(overrides,effective),calendar,effective,setup)
}

test('as configurações iniciais reproduzem os quatro calendários sem liberar novos postos',()=>{
  for(const team of ['som','porta','porteiros','organistas']){
    const roster=source(team)
    const before=structuredClone(roster)
    const setup=defaultSetup(team)
    const result=fill(roster,setup)
    assert.equal(result.roster.rows.length,regularServices(team,roster.month,roster.organServices).length)
    assert.equal(result.vacancies,0)
    assert.deepEqual(roster,before)
    assert.ok(activePosts(setup).length)
    assert.equal(eligiblePost(setup,'A',service('Culto'),'Outro posto'),false)
  }
  assert.throws(()=>fill(source('som'),defaultSetup('porta')),/outra equipe/)
})

test('dias, turnos, vigência e extremos do mês incluem todo o bloco e as datas locais',()=>{
  const setup=defaultSetup('som')
  const p=profile(setup,'A',{start:'2027-02-02',end:'2027-02-27',week:empty()})
  p.week[0]=[0,2]
  p.week[1]=[2]
  assert.equal(matchesWeek(p,service('Culto')),false)
  assert.equal(matchesWeek(p,service('R.J.M.','2027-02-07','10:00')),true)
  assert.equal(matchesWeek(p,service('Culto','2027-02-28')),false)
  const combined=service('Ensaio local + culto','2027-02-07','17:00 / 19:30')
  assert.equal(matchesWeek(p,combined),false)
  p.week[0].push(1)
  assert.equal(matchesWeek(p,combined),true)
  assert.equal(matchesWeek({...p,skipFirst:true},combined),false)
  assert.equal(matchesWeek({...p,end:'',skipLast:true},service('Culto','2027-02-28')),false)
  assert.equal(matchesWeek(p,service('Culto','2027-02-08','17:59')),false)
  assert.equal(matchesWeek(p,service('Culto','2027-02-08','18:00')),true)
  assert.equal(matchesWeek(p,service('Culto','2027-02-08','')),false)
})

test('cargos novos, perfis permanentes e recorrência própria funcionam juntos e não ampliam a permissão de serviço',()=>{
  for(const team of ['som','porta','porteiros','organistas']){
    const setup=defaultSetup(team)
    setup.roles.push({id:'extra',name:'Recepção',active:true,posts:[{id:'p1',name:'Apoio local',active:true}]})
    const p=profile(setup,'Pessoa nova',{posts:['p1'],week:empty(),limit:1})
    p.week[2]=[1]
    setup.profiles=[p]
    const extra='Reunião de estudos'
    const access={team,custom:[extra],members:[{name:p.name,services:[extra]}]}
    setup.schedule=[{...fixedRule('avulsa',extra,2,'14:30'),posts:[{postId:'p1',count:1}]}]
    const input=source(team)
    input.blocks.push({name:p.name,id:'b',start:'2027-02-02',end:'2027-02-02',service:extra,shift:'afternoon'})
    const plan=fill(input,setup,access)
    assert.ok(plan.roster.people.includes(p.name))
    assert.equal(plan.roster.rows.length,4)
    assert.equal(plan.roster.rows[0].slots[0].name,'')
    assert.equal(plan.assigned,1,team)
    assert.equal(plan.roster.rows.find(r=>r.slots[0].name)?.slots[0].post,'Apoio local')
    assert.equal(fill(input,setup).assigned,0)
    p.active=false
    assert.equal(fill(input,setup,access).assigned,0)
    p.active=true
    setup.roles[1].active=false
    assert.throws(()=>fill(input,setup,access),/inativo/)
    assert.equal(input.people.includes(p.name),false)
  }
})

test('a atualização preserva escolhas manuais, sinaliza conflitos e não duplica datas já geradas',()=>{
  const setup=defaultSetup('som')
  setup.schedule=[fixedRule('mon','Culto',1,'19:30'),fixedRule('day','Culto',1,'10:00')]
  const roster=fill(source('som'),setup).roster
  assert.equal(roster.rows.length,8)
  const first=roster.rows[0]
  const name=first.slots[0].name
  setup.profiles=[profile(setup,name,{active:false})]
  assert.ok(!canReserve(setup,name,roster.month))
  const saved=structuredClone(roster)
  const result=fill(roster,setup)
  assert.equal(result.roster.rows.length,8)
  assert.equal(result.roster.rows[0].slots[0].name,name)
  assert.ok(setupWarnings(setup,roster,first).length)
  assert.ok(result.warnings.some(s=>s.includes('disponibilidade')))
  assert.deepEqual(roster,saved)
})

test('o editor herda postos e turnos sem gravá-los e tolera datas incompletas',()=>{
  const setup=defaultSetup('porta')
  const prior=structuredClone(rules)
  prior.porta[0].solo=false
  const editor=editorSetup(setup,source('porta'),prior)
  const row=newService('porta','2027-02-01')
  assert.equal(eligiblePost(editor,'A',row,'Principal'),false)
  assert.equal(eligiblePost(editor,'A',row,'Lateral (apoio)'),true)
  assert.equal(eligiblePost(editor,'B',row,'Lateral (apoio)'),false)
  assert.equal(eligiblePost(editor,'B',{...row,date:''},'Principal'),false)
  assert.equal(setup.profiles.length,0)
})

test('um novo posto dos Porteiros funciona em qualquer serviço sem consumir vagas do ciclo ou da dupla',()=>{
  for(const [service,weekday,time] of [['Culto',1,'19:30'],['Reunião de encarregados',6,'14:00'],['Culto extra',2,'18:00'],['R.J.M.',0,'10:00']]){
    const setup=defaultSetup('porteiros')
    const [central,lateral,patio]=activePosts(setup)
    setup.roles.push({id:'extra',name:'Recepção',active:true,posts:[{id:'p1',name:'Entrada',active:true}]})
    setup.profiles=[profile(setup,'F',{posts:['p1']})]
    const posts=[{postId:'p1',count:1}]
    if(service==='Culto')posts.push({postId:central.id,count:1},{postId:lateral.id,count:1})
    if(service!=='R.J.M.')posts.push({postId:patio.id,count:2})
    setup.schedule=[{...fixedRule('a',service,weekday,time,1),posts}]
    const plan=fill(source('porteiros'),setup)
    assert.equal(plan.roster.rows[0].slots[0].name,'F',service)
    assert.equal(plan.vacancies,0,service)
    assert.equal(plan.roster.reserve,'B e C')
  }
})

test('o recálculo opcional só seleciona linhas padrão vazias e avisa quando mudam os postos',()=>{
  const setup=defaultSetup('som')
  const roster=source('som')
  const [a,b,c]=regularServices('som',roster.month).filter(r=>r.service==='Culto')
  b.time='20:00'
  c.slots[0].name='A'
  roster.rows=[a,b,c,newService('som',a.date,true)]
  setup.schedule=[{...fixedRule('a','Culto',1,'19:30'),posts:[{postId:activePosts(setup)[0].id,count:2}]}]
  assert.deepEqual(emptyStandardRows(roster),[a])
  const plan=fill(roster,setup)
  assert.ok(plan.warnings.some(w=>w.includes('postos salvos')))
  assert.equal(plan.roster.rows.find(r=>r.id===a.id).slots.length,1)
})

test('o painel persiste por equipe e trata revisão divergente sem sobrescrever',async t=>{
  const records=new Map()
  const BUCKET={get:k=>records.get(k),put(k,body,{onlyIf}){
    if(records.has(k)?records.get(k).etag!==onlyIf.etagMatches:!onlyIf.etagDoesNotMatch)return null
    const value={body,etag:String(Number(records.get(k)?.etag??0)+1)}
    records.set(k,value)
    return value
  }}
  const origin='https://exemplo.invalid'
  t.mock.method(globalThis,'fetch',(path,init)=>handleApi(new Request(origin+path,{...init,headers:{
    ...init.headers,Origin:origin,'oai-authenticated-user-id':'tester',
  }}),{BUCKET}))
  for(const team of ['som','porta','porteiros','organistas']){
    const initial=await readSetup(team)
    assert.equal(initial.version,null)
    const data={...initial.value,profiles:[profile(initial.value,'A')],schedule:[fixedRule('meeting','Culto',2,'13:00')]}
    const saved=await writeSetup(initial,data)
    assert.deepEqual(await readSetup(team),saved)
    await assert.rejects(writeSetup(initial,data),/outra tela/)
  }
  assert.equal(records.size,4)
})
