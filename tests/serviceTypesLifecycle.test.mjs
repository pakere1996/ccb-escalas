import assert from 'node:assert/strict'
import test from 'node:test'
import { activeCustom, activeSchedule, addServiceType, allowsService, changeServiceType, effectiveServices,
  isServiceInactive, serviceCatalog, serviceChoices, serviceTypeUses, serviceWarning,
  setMemberServices } from '../src/lib/serviceAccess.ts'
import { fixedRule, configuredCalendar } from '../src/lib/fixedSchedule.ts'
import { defaultSetup } from '../src/lib/teamSetup.ts'
import { propose } from '../src/lib/autoRoster.ts'
import { handleApi } from '../tools/private/worker.mjs'
import { readServices, writeServices } from '../src/lib/panelServices.ts'

const title='Reunião de Apoio'
const blank=(team='som')=>({team,custom:[title,'Ensaio Regional'],members:[]})
const roster=(team='som')=>({team,month:'2027-02',rows:[],blocks:[],reserve:'',people:['A','B']})
const links=team=>({roster:roster(team),setup:defaultSetup(team??'som')})

test('gerenciar um tipo sem vínculos preserva a ordem, o nome exato e o estado dos outros tipos',()=>{
  const initial=blank()
  const context=links()
  const next=changeServiceType(initial,title,{action:'rename',name:'  Ensaio de  Cordas CCB  '},context)
  assert.deepEqual(next.custom,['Ensaio de Cordas CCB','Ensaio Regional'])
  assert.deepEqual(initial,blank())
  const archived=changeServiceType(next,next.custom[0],{action:'archive'},context)
  const renamed=changeServiceType(archived,next.custom[0],{action:'rename',name:'Cordas CCB'},context)
  assert.deepEqual(renamed.inactive,['Cordas CCB'])
  assert.deepEqual(activeCustom(renamed),['Ensaio Regional'])
  const removed=changeServiceType(renamed,'Cordas CCB',{action:'delete'},context)
  assert.deepEqual(removed.custom,['Ensaio Regional'])
  assert.deepEqual(removed.inactive,[])
  assert.throws(()=>changeServiceType(initial,'Culto',{action:'archive'},context),/tipo criado/)
  assert.throws(()=>changeServiceType(initial,title,{action:'delete'},links('porta')),/equipe/)
  for (const name of ['','Culto oficial','RJM','ENSAIO REGIONAL','A+B','a'.repeat(81)]) {
    assert.throws(()=>changeServiceType(initial,title,{action:'rename',name},context))
  }
})

test('protege habilitações, regras inativas, indisponibilidades, rascunhos e registros externos',()=>{
  for (const relation of ['profile','rule','block','row','other']) {
    const access=blank()
    const context=links()
    const service='REUNIAO de apoio'
    if (relation==='profile') access.members.push({name:'Pessoa fora do mês',services:[title]})
    if (relation==='rule') context.setup.schedule=[{...fixedRule('r',service,1,'10:00'),active:false}]
    if (relation==='block') context.roster.blocks.push({service})
    if (relation==='row') context.roster.rows.push({service})
    if (relation==='other') context.protectedTypes=[service]
    assert.equal(serviceTypeUses(access,title,context).length,1)
    for (const change of [{action:'delete'},{action:'rename',name:'Novo'}]) {
      assert.throws(()=>changeServiceType(access,title,change,context),/em uso/)
    }
    const archived=changeServiceType(access,title,{action:'archive'},context)
    assert.ok(isServiceInactive(archived,service))
    assert.throws(()=>changeServiceType(archived,title,{action:'delete'},context),/em uso/)
  }
})

test('arquivar mantém a habilitação oculta durante outras edições e reativar a restaura',()=>{
  const initial=setMemberServices(blank(),'A',[title,'Culto'])
  const context=links()
  const archived=changeServiceType(initial,title,{action:'archive'},context)
  assert.deepEqual(archived.members,initial.members)
  assert.ok(!serviceCatalog(archived).includes(title))
  assert.ok(!serviceChoices('som','A',undefined,archived).some(s=>s.service===title))
  assert.ok(!allowsService(archived,'A',title))
  assert.ok(!allowsService(effectiveServices(archived,['A']),'A',title))
  assert.match(serviceWarning({service:title,slots:[]},archived),/arquivado/)
  assert.throws(()=>addServiceType(archived,title.toUpperCase()),/arquivado/)
  assert.throws(()=>setMemberServices(archived,'B',[title]),/Confira/)
  const changed=setMemberServices(archived,'A',['Ensaio Regional'])
  assert.deepEqual(changed.members[0].services,['Ensaio Regional',title])
  const restored=changeServiceType(changed,title,{action:'restore'},context)
  assert.ok(allowsService(restored,'A',title))
  assert.ok(!allowsService(restored,'A','Culto'))
  assert.ok(!allowsService(restored,'B',title))
})

test('a agenda e o gerador suspendem as recorrências arquivadas sem tocar nos nomes já salvos',()=>{
  const rules={som:[],porta:[],porteiros:{month:'2027-01',cycles:{},pairs:[],lastPair:0}}
  for (const team of ['som','porta','porteiros','organistas']) {
    const context=links(team)
    const {roster:input,setup}=context
    setup.schedule=[fixedRule('old',title,2,'16:00'),fixedRule('active','Ensaio Regional',3,'16:00',1)]
    const current=setMemberServices(blank(team),'A',[title])
    const before=structuredClone(setup)
    const saved=configuredCalendar(input,setup)[0]
    saved.slots[0].name='A'
    input.rows=[saved]
    const archived=changeServiceType(current,title,{action:'archive'},context)
    const preview=configuredCalendar(input,activeSchedule(setup,archived))
    assert.equal(preview.length,1)
    assert.equal(preview[0].date,'2027-02-03')
    const generated=propose(input,undefined,rules,true,archived,setup)
    assert.equal(generated.roster.rows.length,2)
    assert.deepEqual(generated.roster.rows[0],saved)
    const restored=changeServiceType(archived,title,{action:'restore'},context)
    assert.equal(configuredCalendar(input,activeSchedule(setup,restored)).length,5)
    assert.deepEqual(setup,before)
  }
})

test('o painel privado lê o registro antigo e salva o arquivamento sem remover habilitações',async t=>{
  const data=new Map()
  const BUCKET={
    get:key=>data.get(key),
    put(key,body,{onlyIf}){
      if (onlyIf.etagMatches!==data.get(key)?.etag) return null
      const next={body,etag:String(Number(data.get(key)?.etag??0)+1)}
      data.set(key,next)
      return next
    },
  }
  const origin='https://exemplo.invalid'
  t.mock.method(globalThis,'fetch',(path,init)=>handleApi(new Request(origin+path,{...init,
    headers:{...init.headers,Origin:origin,'oai-authenticated-user-id':'example'}}),{BUCKET}))
  const legacy=await writeServices(await readServices('som'),setMemberServices(blank(),'A',[title]))
  const access=changeServiceType(legacy.value,title,{action:'archive'},links())
  const saved=await writeServices(legacy,access)
  assert.deepEqual(await readServices('som'),saved)
  assert.deepEqual(saved.value.members,legacy.value.members)
  for (const inactive of [['Culto'],[title,title],['Ausente']]) {
    await assert.rejects(writeServices(saved,{...saved.value,inactive}),/Confira/)
  }
  assert.deepEqual(await readServices('som'),saved)
})
