import { serviceKey } from './services.ts'
import { addServiceType, serviceCatalog, type ServiceAccess } from './serviceAccess.ts'
import { defaultFixedRules, fixedRule } from './fixedSchedule.ts'
import { isTemplate } from './serviceTemplates.ts'
import type { TeamSetup } from './teamSetup.ts'
import type { Roster } from '../types/draft.ts'

type Item = {id:string;nome:string;ativo:boolean}
export type Catalog = {
  formato:'ccb-catalogo/v1'; destino:string; comum:Item
  cargos:(Item & {postos:Item[]})[]
  tipos_servico:(Item & {avulso:boolean})[]
  dias_servico:{id:string;tipo_servico_id:string;dia_semana:number;ordinal:number|null;hora_inicio:string|null;hora_fim:string|null;ativo:boolean}[]
}
const clean=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').trim().toLowerCase()
const text=(s:unknown,n=120)=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=n&&!/\p{C}/u.test(s)
const id=(s:unknown)=>text(s,80)
function fields(v:unknown,keys:string){
  return !!v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).sort().join(' ')===keys.split(' ').sort().join(' ')
}
const item=(x:Item,more='')=>fields(x,'id nome ativo'+more)&&id(x.id)&&text(x.nome)&&typeof x.ativo==='boolean'
const list=<T extends {id:string}>(a:T[],test:(x:T)=>boolean)=>Array.isArray(a)&&a.length<=2500&&a.every(test)&&new Set(a.map(x=>x.id)).size===a.length
const time=(s:unknown)=>s===null||typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)

export function readCatalog(raw:string,destination:string,org:string):Catalog {
  const invalid=()=>Error('Use o catálogo de estrutura do Dyad, sem dados pessoais.')
  if(new TextEncoder().encode(raw).length>1048576)throw invalid()
  let data:Catalog
  try {data=JSON.parse(raw)}catch{throw invalid()}
  if(!fields(data,'formato destino comum cargos tipos_servico dias_servico')||data.formato!=='ccb-catalogo/v1'||
    !item(data.comum)||!id(data.destino)||!list(data.cargos,c=>item(c,' postos')&&list(c.postos,p=>item(p)))||
    !list(data.cargos.flatMap(c=>c.postos),p=>item(p))||
    !list(data.tipos_servico,t=>item(t,' avulso')&&typeof t.avulso==='boolean')||
    !list(data.dias_servico,d=>fields(d,'id tipo_servico_id dia_semana ordinal hora_inicio hora_fim ativo')&&
      id(d.id)&&data.tipos_servico.some(t=>t.id===d.tipo_servico_id&&!t.avulso)&&Number.isInteger(d.dia_semana)&&
      d.dia_semana>=0&&d.dia_semana<=6&&(d.ordinal===null||Number.isInteger(d.ordinal)&&d.ordinal>=1&&d.ordinal<=5)&&
      time(d.hora_inicio)&&time(d.hora_fim)&&typeof d.ativo==='boolean'))throw invalid()
  if(data.destino!==destination||clean(data.comum.nome)!==clean(org))throw Error('O destino ou o nome da comum não corresponde a esta instalação.')
  return data
}

export const findService=(access:ServiceAccess,name:string)=>serviceCatalog(access).find(s=>serviceKey(s)===serviceKey(name))
export function addSelectedTypes(data:Catalog,access:ServiceAccess,ids:string[]){
  if(!data.comum.ativo || !ids.length)throw Error('Selecione um tipo de uma comum ativa.')
  let result=access
  for(const value of new Set(ids)){
    const item=data.tipos_servico.find(t=>t.id===value)
    if(!item?.ativo)throw Error('Confira o estado do serviço.')
    if(!findService(result,item.nome))result=addServiceType(result,item.nome)
  }
  if(result===access)throw Error('Os tipos selecionados já existem.')
  return result
}
export function addSelectedStructure(data:Catalog,setup:TeamSetup,roster:Roster,access:ServiceAccess,roles:string[],days:string[]){
  if(!data.comum.ativo || setup.team!==roster.team || setup.team!==access.team)throw Error('Confira a comum e a equipe.')
  const next=structuredClone(setup)
  const taken=new Set(next.roles.flatMap(r=>r.posts.map(p=>clean(p.name))))
  const unique=(x:Item)=>{if(x.nome.length>64)throw Error('Nome maior que 64 caracteres. Revise o cadastro de origem.')}
  for(const id of new Set(roles)){
    const c=data.cargos.find(r=>r.id===id)
    if(!c?.ativo)throw Error('Confira o estado do cargo.')
    unique(c)
    const current=next.roles.find(r=>clean(r.name)===clean(c.nome))
    // Never silently transfer a post to a different role.
    if(current)throw Error('Já existe um cargo chamado '+c.nome+'. Confira os postos no cadastro da equipe.')
    next.roles.push({id:crypto.randomUUID(),name:c.nome,active:true,posts:c.postos.filter(p=>p.ativo).map(p=>{
      unique(p)
      if(taken.has(clean(p.nome)))throw Error('Posto já cadastrado · '+p.nome)
      taken.add(clean(p.nome))
      return {id:crypto.randomUUID(),name:p.nome,active:true}
    })})
  }
  if(days.length)next.schedule??=defaultFixedRules(roster)
  for(const id of new Set(days)){
    const d=data.dias_servico.find(r=>r.id===id)
    const t=data.tipos_servico.find(r=>r.id===d?.tipo_servico_id)
    const service=t&&findService(access,t.nome)
    if(!t?.ativo || !d?.ativo || !d.hora_inicio || !service)throw Error('Revise o estado, o horário e o tipo da regra.')
    const rule=fixedRule(crypto.randomUUID(),service,d.dia_semana,d.hora_inicio,d.ordinal??0)
    if(next.schedule!.some(r=>!isTemplate(r)&&serviceKey(r.service)===serviceKey(rule.service)&&r.time===rule.time&&r.weekday===rule.weekday&&r.ordinal===rule.ordinal))throw Error('Uma regra equivalente já existe. Desmarque a repetição de '+service+'.')
    next.schedule!.push(rule)
  }
  if(next.roles.length>32||next.roles.some(r=>r.posts.length>32)||(next.schedule?.length??0)>100)throw Error('Confira os limites de cargos, postos e regras.')
  if(!roles.length&&!days.length)throw Error('Selecione cargos ou dias fixos.')
  return next
}
