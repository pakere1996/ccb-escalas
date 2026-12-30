import type {PanelTeam} from '../types/draft.ts'
import {isServiceInactive,addServiceType,type ServiceAccess} from './serviceAccess.ts'
import {findService} from './dyadCatalog.ts'
import {serviceKey} from './services.ts'

// Reviewed vocabulary only. No source IDs, assignments, personal profiles or connection to the legacy database.
export const historicalTeam: Record<PanelTeam,{name:string;posts:string;note:string}>={
  som:{name:'Operador de Som',posts:'Uma pessoa por serviço, sem subdivisão em postos.',
    note:'A escala atual distingue Oficial e R.J.M. e reúne ensaio e culto quando aplicável.'},
  porta:{name:'Auxiliar da Porta',posts:'Principal e Lateral nos cultos. Principal na R.J.M.',
    note:'Acompanhe as regras atuais de cobertura, apoio e limite mensal.'},
  porteiros:{name:'Porteiro',posts:'Central, Lateral e Pátio.',
    note:'O catálogo anterior variava as vagas de Pátio por dia. Confira a regra atual em Ciclos e duplas.'},
  organistas:{name:'Organista',posts:'Meia Hora e Culto.',
    note:'A quantidade por reunião e a ordem não constam do histórico. Em Dias fixos e recorrências, você pode configurar os dois postos para os cultos.'},
}
export const historicalDays=[
  'Culto oficial · Domingo, segunda e quinta às 19h30',
  'R.J.M. · Domingo às 10h',
  'Ensaio local · Primeiro domingo às 17h',
]
const occasional=[
  'Batismo','Culto para jovens','Ensaio de madeiras','Ensaio de metais','Ensaio de palhetas',
  'Ensaio regional','Exame para oficialização musical','Inicialização musical',
  'Reunião de encarregados e instrutores da música','Reunião de examinadoras e organistas',
  'Reunião para mocidade','RMA - Reunião Ministerial Administrativa','RMG - Reunião Ministerial Geral',
  'Santa Ceia','Serviço extra',
]
const similar:Record<string,string>={
  'Reunião para mocidade':'Mocidade',
  'Reunião de encarregados e instrutores da música':'Reunião de encarregados',
  'Serviço extra':'Culto extra',
}
// A grafia cadastrada é a usada nos vínculos e no banco. A mesma comparação
// usada para impedir nomes repetidos evita recriar, por exemplo, “SANTA-CEIA”.
const typeId=(name:string)=>name.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function serviceSuggestions(access:ServiceAccess){
  const custom=new Set(access.custom.map(typeId))
  return occasional.map(name=>{
    const match=(s:string)=>serviceKey(s)===serviceKey(name)
    const archived=!!access.inactive?.some(match)||isServiceInactive(access,name)
    const exists=!archived&&(custom.has(typeId(name))||!!findService(access,name))
    return {name,archived,exists,similar:!exists&&!archived?similar[name]:undefined}
  })
}

// A semelhança de dois nomes não significa que os serviços têm a mesma
// equipe. Completar o catálogo não concede habilitações nem cria datas.
export function withHistoricalServices(access:ServiceAccess):ServiceAccess{
  if(!Array.isArray(access.custom)||access.custom.length>=48||
    !access.custom.every(s=>typeof s==='string')||
    (access.inactive!==undefined&&(!Array.isArray(access.inactive)||!access.inactive.every(s=>typeof s==='string'))))return access
  let result=access
  for(const {name,archived,exists} of serviceSuggestions(access)){
    if(result.custom.length>=48)break
    if(!archived&&!exists)result=addServiceType(result,name)
  }
  return result
}

export function applySuggestions(access:ServiceAccess,chosen:string[]){
  const available=serviceSuggestions(access).filter(s=>!s.exists&&!s.archived)
  if(!chosen.length||chosen.some(name=>!available.some(s=>s.name===name)))throw Error('Confira os serviços selecionados.')
  return [...new Set(chosen)].reduce((next,name)=>addServiceType(next,name),access)
}
