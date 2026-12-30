import test from 'node:test'
import assert from 'node:assert/strict'
import { teams } from '../src/types/model.ts'
import { defaultSetup } from '../src/lib/teamSetup.ts'
import { configuredCalendar, fixedDates, fixedRule, onSingleDate } from '../src/lib/fixedSchedule.ts'
import { isTemplate, saveTemplate, templateFor, templatePosts } from '../src/lib/serviceTemplates.ts'
import { collectiveInput, decodeConfig, encodeConfig } from '../src/lib/collective.ts'
import { previewServices } from '../src/lib/autoRoster.ts'

const service='Serviço extra'
const slots=(postId,count)=>[{postId,count}]

test('o modelo não cria uma data e pode ser alterado ou removido sem tocar nas outras regras',()=>{
  const active=fixedRule('primeira',service,1,'14:30')
  const paused={...active,id:'pausada',active:false}
  const initial=[active,paused]
  const posts=slots('base-som-0',3)
  const rules=saveTemplate(initial,service,posts)
  const model=templateFor(rules,service)
  assert.equal(isTemplate(paused),false)
  assert.equal(isTemplate({...model,active:true}),false)
  assert.equal(rules.length,3)
  assert.equal(initial.length,2)
  assert.deepEqual(fixedDates('2027-02',model),[])
  assert.deepEqual(configuredCalendar({team:'som',month:'2027-02'},{...defaultSetup('som'),schedule:[model]}),[])
  posts[0].count=8
  templatePosts(rules,service)[0].count=5
  assert.deepEqual(templatePosts(rules,service),slots('base-som-0',3))
  const updated=saveTemplate(rules,service,slots('base-som-0',1))
  assert.equal(updated.length,3)
  assert.equal(templateFor(updated,service).id,model.id)
  assert.deepEqual(templatePosts(updated,service),slots('base-som-0',1))
  assert.deepEqual(templatePosts(updated,'Culto extra'),[])
  assert.deepEqual(saveTemplate(updated,service,[]),initial)
})

test('o limite da equipe permite editar ou retirar um modelo já salvo e protege os limites por posto',()=>{
  const posts=slots('base-som-0',2)
  const rules=saveTemplate(Array.from({length:99},(_,i)=>fixedRule('regra-'+i,'Culto',1,'19:30')),service,posts)
  assert.throws(()=>saveTemplate(rules,'Outro tipo',posts),/100/)
  assert.equal(saveTemplate(rules,service,slots('base-som-0',4)).length,100)
  assert.equal(saveTemplate(rules,service,[]).length,99)
  for(const count of [0,-1,0.5,13,NaN])assert.throws(()=>saveTemplate([],service,slots('a',count)),/12/)
  assert.throws(()=>saveTemplate([],service,[...slots('a',12),...slots('b',12),...slots('c',9)]),/32/)
  assert.throws(()=>saveTemplate([],service,[...posts,...posts]),/posto/)
  assert.throws(()=>saveTemplate([],service,slots('',2)),/posto/)
  assert.throws(()=>saveTemplate([],' ',posts),/serviço/)
})

function fixture(team){
  const setup=defaultSetup(team)
  const post=setup.roles[0].posts[0]
  setup.schedule=saveTemplate([],service,slots(post.id,3))
  const access={team,custom:[service],members:[]}
  const config=decodeConfig(encodeConfig({setup,access,revision:null},[]),team,[])
  const report={id:'aviso',org_id:'local',service,teams:[team],status:'approved',date:'2027-02-09',time:'15:30:00'}
  const context=reports=>collectiveInput({reports,people:[],memberships:[],blocks:[],snapshots:[]},'local','2027-02-01',config)
  const rows=reports=>{
    const c=context(reports)
    return previewServices(c.generation,c.setup,c.access)
  }
  return {report,post,config,context,rows}
}

test('só o aviso aprovado gera a data do modelo com os postos corretos, sem duplicação ou habilitações',()=>{
  for(const team of teams){
    const {report,post,config,rows}=fixture(team)
    const before=structuredClone(config)
    assert.deepEqual(rows([]),[])
    assert.deepEqual(rows([{...report,status:'cancelled'},{...report,status:'pending'},{...report,teams:[]},
      {...report,org_id:'outra'},{...report,date:'2027-03-02'}]),[])
    const events=rows([report,{...report,id:'outro',time:'15:30'}])
    assert.equal(events.length,1,team)
    assert.deepEqual(events[0],{id:'aviso',service,date:report.date,time:'15:30',
      slots:Array.from({length:3},()=>({post:post.name,name:''}))})
    assert.deepEqual(rows([{...report,date:'2027-02-12'}]).map(r=>r.date),['2027-02-12'])
    assert.deepEqual(config,before)
  }
})

test('a data configurada prevalece sobre o modelo e avisos de outros horários continuam independentes',()=>{
  const {report,post,config,rows}=fixture('porteiros')
  config.setup.schedule.push(onSingleDate({...fixedRule('data',service,2,'15:30'),posts:slots(post.id,1)},report.date))
  assert.deepEqual(rows([report,{...report,id:'outro',time:'19:00'}]).map(r=>[r.time,r.slots.length]),[['15:30',1],['19:00',3]])
})

test('modelo arquivado ou com posto inativo gera aviso de revisão, sem substituir a demanda por um padrão',()=>{
  const {report,config,context}=fixture('som')
  config.access.inactive=[service]
  assert.match(context([report]).pending[0],/arquivado/)
  assert.deepEqual(context([report]).generation.rows,[])
  config.access.inactive=[]
  config.setup.roles[0].posts[0].active=false
  assert.match(context([report]).pending[0],/postos/)
  assert.deepEqual(context([report]).generation.rows,[])
})
