import assert from 'node:assert/strict'
import test from 'node:test'
import { addSelectedStructure, addSelectedTypes, findService, readCatalog } from '../src/lib/dyadCatalog.ts'
import { configuredCalendar, defaultFixedRules } from '../src/lib/fixedSchedule.ts'
import { allowsService } from '../src/lib/serviceAccess.ts'
import { defaultSetup } from '../src/lib/teamSetup.ts'

const destination='00000000-0000-4000-8000-000000000001'
const common='Comum Exemplo'
const access={team:'som',custom:[],members:[]}
const roster={team:'som',month:'2027-02',people:['Integrante de teste'],reserve:'',rows:[],blocks:[]}
const item=(id,nome,ativo=true)=>({id,nome,ativo})
function catalog(){
  const rule={id:'day',tipo_servico_id:'visit',dia_semana:2,ordinal:2,hora_inicio:'14:30',hora_fim:'15:30',ativo:true}
  return {
    formato:'ccb-catalogo/v1', destino:destination, comum:item('unit',common),
    cargos:[
      {...item('staff','Apoio'),postos:[item('spot','Recepção'),item('old','Retirado',false)]},
      {...item('unused','Outro cargo'),postos:[]},
      {...item('off','Antigo',false),postos:[]},
    ],
    tipos_servico:[
      {...item('visit','Visita de Apoio'),avulso:false},
      {...item('session','Reunião Extraordinária'),avulso:true},
      {...item('historic','Serviço histórico',false),avulso:true},
      {...item('default','Culto oficial'),avulso:false},
    ],
    dias_servico:[rule,{...rule,id:'weekly',ordinal:null,hora_fim:null},
      {...rule,id:'unknown',hora_inicio:null},{...rule,id:'suspended',ativo:false}],
  }
}
const read=data=>readCatalog(JSON.stringify(data),destination,common)

test('o catálogo exige o formato reduzido, a instalação e a comum certas e rejeita campos pessoais',()=>{
  const sample=catalog()
  const raw=JSON.stringify(sample)
  assert.deepEqual(readCatalog(raw,destination,'  COMUM  EXEMPLO '),sample)
  assert.throws(()=>readCatalog(raw,'outro',common),/destino/)
  assert.throws(()=>readCatalog(raw,destination,'Outra comum'),/comum/)
  assert.throws(()=>readCatalog('incorreto',destination,common),/catálogo/)
  assert.throws(()=>readCatalog(raw+' '.repeat(1048576),destination,common),/catálogo/)
  for(const target of [data=>data,data=>data.comum,data=>data.cargos[0],data=>data.cargos[0].postos[0],
    data=>data.tipos_servico[1],data=>data.dias_servico[0]]) {
    const input=catalog()
    target(input).voluntarios=[{telefone:'CONTEUDO_NAO_PERMITIDO'}]
    assert.throws(()=>read(input),error=>{
      assert.match(error.message,/sem dados pessoais/)
      assert.doesNotMatch(error.message,/CONTEUDO_NAO_PERMITIDO/)
      return true
    })
  }
})

test('vínculos, identificadores, horário, ordem e dia dos serviços fixos passam por validação',()=>{
  for(const invalid of [{tipo_servico_id:'session'},{tipo_servico_id:'ausente'},{dia_semana:7},
    {ordinal:0},{ordinal:6},{hora_inicio:'24:00'},{hora_fim:'11:70'},{ativo:'sim'}]){
    const input=catalog()
    Object.assign(input.dias_servico[0],invalid)
    assert.throws(()=>read(input),/catálogo/)
  }
  const repeated=catalog()
  repeated.cargos[1].postos.push(item('spot','Novo posto'))
  assert.throws(()=>read(repeated),/catálogo/)
})

test('o tipo avulso só entra após escolha explícita e não habilita ninguém nem cria dias fixos',()=>{
  const data=read(catalog())
  assert.equal(findService(access,'Culto oficial'),'Culto')
  const updated=addSelectedTypes(data,access,['session','default','session'])
  assert.deepEqual(updated.custom,['Reunião Extraordinária'])
  assert.deepEqual(updated.members,[])
  assert.deepEqual(access.custom,[])
  assert.equal(allowsService(updated,roster.people[0],updated.custom[0]),false)
  assert.equal(findService(updated,'visita de apoio'),undefined)
  assert.throws(()=>addSelectedTypes(data,updated,['session']),/já existem/)
  assert.throws(()=>addSelectedTypes(data,updated,['visit','historic']),/estado/)
  assert.throws(()=>addSelectedTypes(data,access,[]),/Selecione/)
  data.comum.ativo=false
  assert.throws(()=>addSelectedTypes(data,access,['session']),/ativa/)
})

test('adicionar cargos e dias é seletivo, guarda os postos ativos e mantém a agenda e os perfis existentes',()=>{
  const data=read(catalog())
  const initial=defaultSetup('som')
  const original=structuredClone({initial,roster,data})
  const next=addSelectedTypes(data,access,['visit'])
  const roles=addSelectedStructure(data,initial,roster,next,['staff'],[])
  assert.equal(roles.schedule,null)
  assert.deepEqual(roles.roles.slice(0,-1),initial.roles)
  assert.deepEqual(roles.roles.at(-1).posts.map(p=>p.name),['Recepção'])
  assert.notEqual(roles.roles.at(-1).id,'staff')
  assert.notEqual(roles.roles.at(-1).posts[0].id,'spot')
  assert.deepEqual(roles.profiles,[])
  const selected=addSelectedStructure(data,roles,roster,next,[],['day'])
  assert.deepEqual(selected.schedule.slice(0,-1),defaultFixedRules(roster))
  const added=selected.schedule.at(-1)
  assert.equal(added.time,'14:30')
  assert.equal(added.service,'Visita de Apoio')
  assert.equal(added.ordinal,2)
  assert.equal(added.weekday,2)
  const dates=configuredCalendar(roster,selected).filter(r=>r.service==='Visita de apoio').map(r=>r.date)
  assert.deepEqual(dates,['2027-02-09'])
  const weekly=addSelectedStructure(data,{...initial,schedule:[]},roster,next,[],['weekly'])
  assert.equal(weekly.schedule[0].ordinal,0)
  assert.equal(configuredCalendar(roster,weekly).length,4)
  assert.deepEqual({initial,roster,data},original)
  assert.throws(()=>addSelectedStructure(data,selected,roster,next,[],['day']),/equivalente/)
  assert.throws(()=>addSelectedStructure(data,selected,roster,next,['staff'],[]),/cargo chamado/)
})

test('a seleção falha por inteiro ao encontrar conflito de posto, equipe, inatividade ou horário ausente',()=>{
  const data=read(catalog())
  const initial=defaultSetup('som')
  const next=addSelectedTypes(data,access,['visit'])
  const apply=(roles,days,permissions=next)=>addSelectedStructure(data,initial,roster,permissions,roles,days)
  assert.throws(()=>apply([],[]),/Selecione/)
  assert.throws(()=>apply(['staff'],['day'],access),/tipo/)
  assert.throws(()=>apply([],['day'],{...next,inactive:[next.custom[0]]}),/tipo/)
  assert.throws(()=>apply(['staff'],[],{...next,team:'porta'}),/equipe/)
  assert.throws(()=>apply(['staff','off'],[]),/estado/)
  for(const key of ['unknown','suspended','missing']) assert.throws(()=>apply(['staff'],[key]),/horário/)
  data.cargos[0].postos[0].nome='OFICIAL'
  assert.throws(()=>apply(['staff'],[]),/Posto já cadastrado/)
  assert.deepEqual(initial,defaultSetup('som'))
})
