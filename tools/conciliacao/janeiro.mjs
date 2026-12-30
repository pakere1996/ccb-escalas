import { isDate } from '../../src/lib/calendar.ts'
import { decodeConfig, teamLinks, toSnapshot } from '../../src/lib/collective.ts'
import { meeting, normalizeRoster, rehearsal } from '../../src/lib/draft.ts'
import { posts } from '../../src/lib/reference.ts'
import { allowsService } from '../../src/lib/serviceAccess.ts'
import { RJM, serviceKey } from '../../src/lib/services.ts'
import { setupWarnings } from '../../src/lib/teamSetup.ts'
import { originalTeams } from '../../src/types/model.ts'

const month='2027-01'
const start=month+'-01'
const services={
  som:['Culto',rehearsal,meeting,RJM],
  porta:['Culto',rehearsal,RJM],
  porteiros:['Culto','Ensaio local',meeting],
}
const spelling=s=>s.trim().normalize('NFC')
const fold=s=>spelling(s).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').replace(/\s+/gu,' ')
const validTime=/^(?:[01]\d|2[0-3]):[0-5]\d$/

function resolveNames(team,links,people){
  const names=new Map()
  for(const link of links){
    const raw=people.find(p=>p.id===link.person_id)
    if(!raw?.active||names.has(fold(raw.name)))throw Error('Vínculo inativo ou ambíguo em '+team+'.')
    names.set(fold(raw.name),link.name)
  }
  return name=>{
    const found=names.get(fold(name))
    if(!found||(team!=='porteiros'&&found!==spelling(name)))throw Error('Confira o vínculo em '+team+'.')
    return found
  }
}

function reference(team,source,data,org,wire){
  if(source?.team!==team||source.month!==month||!source.rows?.length)throw Error('Confira a referência de janeiro de '+team+'.')
  const links=teamLinks(data,org,team)
  const config=decodeConfig(wire,team,links)
  const resolve=resolveNames(team,links,data.people)
  // Não inferir datas para a dupla mensal nem importar reservas e bloqueios.
  // A coluna de R.J.M. é separada do horário do culto pelo leitor do painel.
  const dated=source.rows.map((row,i)=>{
    if(!isDate(row.date)||!row.date.startsWith(month+'-'))throw Error('Data fora de janeiro em '+team+'.')
    const service=serviceKey(row.service)
    if(!services[team].includes(service))throw Error('Serviço inesperado em '+team+'.')
    const slots=row.slots.map(slot=>{
      const post=serviceKey(slot.post)===RJM?RJM:slot.post.trim()
      if(!posts[team].includes(post))throw Error('Confira os postos de '+team+'.')
      return {post,name:resolve(slot.name)}
    })
    const times=row.time.trim().split(/\s*(?:\/|\n)\s*/)
    if((times.length>1&&service!==rehearsal)||times.length>2||
      (!(service===RJM&&!row.time)&&!times.every(t=>validTime.test(t))))throw Error('Confira os horários de '+team+'.')
    // Na Porta o bloco identifica as titulares do culto, sem informação
    // suficiente para escolher uma delas como responsável pelo ensaio.
    const worship=team==='porta'&&service===rehearsal
    return {id:String(i),date:row.date,service:worship?'Culto':service,
      time:worship?times.at(-1):times.join(' / '),slots}
  })
  const roster=normalizeRoster({team,month,people:links.map(l=>l.name),rows:dated,blocks:[],reserve:''})
  const count=dated.reduce((n,r)=>n+r.slots.length,0)
  if(!count||count>2000)throw Error('Confira a quantidade de designações de '+team+'.')
  for(const row of roster.rows){
    if(!row.slots.length||row.slots.some(slot=>(slot.post===RJM)!==(row.service===RJM))){
      throw Error('Confira os postos do serviço em '+team+'.')
    }
    if(row.slots.some(slot=>!allowsService(config.access,slot.name,row.service))||
      setupWarnings(config.setup,roster,row).length)throw Error('Confira as habilitações e disponibilidades de '+team+'.')
  }
  const {assignments}=toSnapshot(roster,start,data,org,config)
  if(assignments.length!==count)throw Error('Confira os totais de janeiro em '+team+'.')
  return {org_id:org,team,month:start,version:'Referência histórica · Janeiro/2027',assignments}
}

// Recebe a MESMA projeção usada nos cadastros. Não gerar novos vínculos aqui.
export function referencias(base,projecao,org) {
  const {people,memberships,configs}=projecao
  const records=[...people,...memberships]
  if(!org||records.some(r=>r.org_id!==org||!r.id)||new Set(records.map(r=>r.id)).size!==records.length){
    throw Error('Confira a congregação e as identidades da projeção.')
  }
  const data={people,memberships:memberships.map(m=>({...m,ends_on:m.ends_on??null})),snapshots:[],reports:[],blocks:[]}
  return originalTeams.map(team=>reference(team,base[team],data,org,configs[team]))
}
