import type {Data, Team, Membership, Snapshot, Assignment, Shift} from '../types/model.ts'
import {organOptions,type Roster,type ServiceRow} from '../types/draft.ts'
import {activeInMonth,applies,daysOf,addMonth,matches} from './calendar.ts'
import {defaultSetup, rulesWithProfiles, type Profile, type TeamSetup} from './teamSetup.ts'
import {configuredCalendar,defaultFixedRules,fixedDates,onSingleDate} from './fixedSchedule.ts'
import {templateFor} from './serviceTemplates.ts'
import {activeCustom,activeSchedule,isServiceInactive,effectiveServices,selectedRules,type ServiceAccess} from './serviceAccess.ts'
import {newService,rehearsal,sundayMeeting,usesMonthlyPair,serviceOrder} from './draft.ts'
import {serviceKey,RJM} from './services.ts'
import type {RotationRules} from './autoRoster.ts'
import type {PorteirosRules} from './autoPorteiros.ts'

export type Configuration={revision:string|null;setup:TeamSetup;access:ServiceAccess}
type Linked<T>=Omit<T,'name'>&{membership_id:string}
export type ConfigWire={revision:string|null;setup:(Omit<TeamSetup,'profiles'>&{profiles:Linked<Profile>[]})|null
  access:(Omit<ServiceAccess,'members'>&{members:Linked<ServiceAccess['members'][number]>[]})|null}
type Link=Membership & {name:string;enabled:boolean}

export function teamLinks(data:Data,org:string,team:Team){
  const people=new Map(data.people.filter(p=>p.org_id===org).map(p=>[p.id,p]))
  const links=data.memberships.filter(m=>m.team===team&&m.org_id===org&&people.has(m.person_id))
  const labels=links.map(m=>people.get(m.person_id)!.name.trim())
  const normal=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ')
  const counts=new Map<string,number>()
  labels.forEach(n=>counts.set(normal(n),(counts.get(normal(n))??0)+1))
  return links.map((m,i)=>({...m,enabled:people.get(m.person_id)!.active,
    name:counts.get(normal(labels[i]))===1?labels[i]:labels[i]+' · '+m.id.slice(-8)}))
}
function transfer(g:PorteirosRules|undefined,convert:(value:string)=>string){
  if(!g)return {}
  const gate=structuredClone(g)
  for(const day of [0,1,4] as const){
    const c=gate.cycles[day]
    c.order=c.order.map(convert)
    if(c.fixed)c.fixed=convert(c.fixed)
  }
  gate.pairs=gate.pairs.map(pair=>pair.map(convert))
  return {gate}
}
function lookup(links:Link[],field:'name'|'id',value:string){
  const candidates=links.filter(l=>l[field]===value)
  if(candidates.length!==1)throw Error('Vínculo ausente ou ambíguo. Confira a equipe e recarregue.')
  return candidates[0]
}
export function decodeConfig(raw:ConfigWire,team:Team,links:Link[]):Configuration{
  if(raw.revision===null&&!raw.setup&&!raw.access)return {revision:null,setup:defaultSetup(team),access:{team,custom:[],members:[]}}
  if(!raw.setup||!raw.access||raw.setup.team!==team||raw.access.team!==team)throw Error('Confira a configuração da equipe.')
  const display=(id:string)=>lookup(links,'id',id).name
  return {revision:raw.revision,setup:{...raw.setup,...transfer(raw.setup.gate,display),
    profiles:raw.setup.profiles.map(({membership_id,...p})=>({...p,name:display(membership_id)}))},
    access:{...raw.access,members:raw.access.members.map(({membership_id,...m})=>({...m,name:display(membership_id)}))}}
}
export function encodeConfig(doc:Configuration,links:Link[]):ConfigWire{
  const id=(name:string)=>lookup(links,'name',name).id
  return {revision:doc.revision,setup:{...doc.setup,...transfer(doc.setup.gate,id),
    profiles:doc.setup.profiles.map(({name,...p})=>({...p,membership_id:id(name)}))},
    access:{...doc.access,members:doc.access.members.map(({name,...m})=>({...m,membership_id:id(name)}))}}
}

const time={morning:'10:00',afternoon:'14:00',night:'19:30',all:''}
export function fromSnapshot(team:Team,month:string,links:Link[],snapshot?:Snapshot):Roster{
  const rows:ServiceRow[]=[]
  for(const a of snapshot?.assignments??[]){
    const person=links.find(l=>l.id===a.membership_id)
    if(!person)continue
    const id=[a.date,a.shift,a.service].join('-')
    let row=rows.find(r=>r.id===id)
    if(!row){
      row={id,date:a.date,time:time[a.shift],service:a.service,slots:[]}
      rows.push(row)
    }
    row.slots.push({name:person.name,post:a.post})
  }
  return {team,month:month.slice(0,7),rows:rows.sort(serviceOrder),people:links.filter(l=>l.enabled&&activeInMonth(l,month)).map(l=>l.name),
    blocks:[],reserve:'',...(team==='organistas'?{organServices:organOptions.slice()}: {})}
}
const defaultRules=(last:string):RotationRules=>({collective:true,som:[],porta:[],porteiros:{month:last.slice(0,7),
  cycles:{0:{order:[],last:1},1:{order:[],last:1},4:{order:[],last:1}},pairs:[],lastPair:1,pairForMeeting:false}})
export function collectiveInput(data:Data,org:string,month:string,config:Configuration){
  const team=config.setup.team
  const links=teamLinks(data,org,team)
  const roster=fromSnapshot(team,month,links)
  const last=addMonth(month,-1)
  const snap=data.snapshots.find(s=>s.org_id===org&&s.month===last&&s.team===team)
  const previous=fromSnapshot(team,last,links,snap)
  const dates=daysOf(month)
  const eligible=links.filter(l=>l.enabled&&activeInMonth(l,month))
  const blockedMembers=new Set<string>()
  for(const link of eligible) {
    const blocks=data.blocks.filter(b=>b.org_id===org&&b.membership_id===link.id&&!b.cancelled)
    for(const date of dates){
      if(date<link.starts_on||link.ends_on&&date>link.ends_on)roster.blocks.push({name:link.name,id:link.id+date,start:date,end:date,shift:'all',service:''})
      for(const b of blocks)if(applies(b,date)){
        if(date>=link.starts_on&&(!link.ends_on||date<=link.ends_on))blockedMembers.add(link.id)
        roster.blocks.push({name:link.name,id:b.id+date,start:date,end:date,shift:b.shift,service:b.service??''})
      }
    }
  }
  const pending:string[]=[]
  // Check the individual rules before the preview merges rehearsal and worship.
  // An explicitly empty schedule means the team opted out of the usual dates.
  const schedule=activeSchedule(config.setup,config.access).schedule??defaultFixedRules(roster)
  const recurring=schedule.flatMap(rule=>fixedDates(roster.month,rule).map(date=>({
    date,time:rule.time,key:serviceKey(rule.service),
  })))
  const reported=new Set<string>()
  for(const r of data.reports.filter(r=>r.org_id===org&&r.date.startsWith(month.slice(0,7)+'-')&&r.teams.includes(team)&&r.status==='approved')){
    const key=serviceKey(r.service)
    const start=r.time?.slice(0,5)
    const identity=[r.date,start,key].join('|')
    if(reported.has(identity))continue
    reported.add(identity)
    if(isServiceInactive(config.access,r.service)){pending.push('Confira o tipo arquivado em '+r.date.slice(-2)+'.');continue}
    if(!start){pending.push(r.date.slice(-2)+' · '+r.service+' ainda não tem horário.');continue}
    const day=recurring.filter(d=>d.date===r.date)
    if(day.some(d=>d.time===start&&d.key===key))continue
    if(key===rehearsal&&day.some(d=>d.key==='Ensaio local'&&d.time===start)&&day.some(d=>d.key==='Culto'&&d.time>start))continue
    // Só o aviso cria a ocorrência. A regra de uma data já agendada prevalece.
    const template=templateFor(schedule,key)
    if(template){
      const event=onSingleDate({...template,active:true,time:start},r.date)
      try {
        const [planned]=configuredCalendar(roster,{...config.setup,schedule:[event]})
        if(!planned)throw Error('Data do aviso inválida.')
        roster.rows.push({...planned,id:r.id})
      }catch{
        pending.push(r.date.slice(-2)+' · Confira os postos e o horário de '+r.service+'.')
      }
      continue
    }
    const row=key===RJM?sundayMeeting(team,r.date):newService(team,r.date,!['Culto','Ensaio local',rehearsal].includes(key))
    roster.rows.push({...row,id:r.id,time:start,service:key})
  }
  // Never generate from invented permissions. Unconfigured members stay visible in the editor.
  const setup={...config.setup,profiles:config.setup.profiles.filter(p=>roster.people.includes(p.name))}
  const ready=setup.profiles.filter(p=>p.active&&p.week.some(shifts=>shifts.length)&&p.posts.length)
  const generation={...roster,people:roster.people.filter(n=>ready.some(p=>p.name===n))}
  const rules=rulesWithProfiles(defaultRules(last),setup)
  const access=effectiveServices(config.access,roster.people,rules)
  const current=data.snapshots.find(s=>s.org_id===org&&s.month===month&&s.team===team)
  return {roster,generation,setup,links,pending,access,rules:selectedRules(rules,access),previous,current,blocked:blockedMembers.size}
}

function shiftOf(row:ServiceRow):Shift{
  if(!row.time)return 'all'
  const h=Number(row.time.split('/').at(-1)!.trim().slice(0,2))
  return h<12?'morning':h<18?'afternoon':'night'
}
export function toSnapshot(input:Roster,month:string,data:Data,org:string,config:Configuration):Snapshot{
  if(input.month!==month.slice(0,7)||input.team!==config.setup.team||input.team!==config.access.team)throw Error('Confira mês e equipe.')
  const {current,links}=collectiveInput(data,org,month,config)
  const assignments:Assignment[]=[]
  const warnings:string[]=[]
  for(const row of input.rows){
    if(!row.date.startsWith(input.month+'-'))throw Error('Serviço fora do mês selecionado.')
    if(isServiceInactive(config.access,row.service))throw Error('Serviço arquivado. Refaça a prévia.')
    const service=activeCustom(config.access).find(s=>serviceKey(s)===serviceKey(row.service))??serviceKey(row.service)
    const slots=usesMonthlyPair(input.team,row)?input.reserve.split(/\s+e\s+/i).map(name=>({name,post:'Pátio'})):row.slots
    if(!slots.length || slots.some(s=>!s.name) || (usesMonthlyPair(input.team,row)&&slots.length!==2))warnings.push('Dia '+row.date.slice(-2)+' · Há vagas em '+service+'.')
    for(const s of slots){
      if(!s.name)continue
      const m=lookup(links,'name',s.name)
      if(!m.enabled||row.date<m.starts_on||(m.ends_on&&row.date>m.ends_on))throw Error('Confira a vigência dos vínculos.')
      const a:Assignment={membership_id:m.id,service,post:s.post,date:row.date,shift:shiftOf(row)}
      if(data.blocks.some(b=>b.org_id===org&&matches(b,a)))throw Error('Uma indisponibilidade afeta a prévia. Refaça a conferência.')
      if(assignments.some(x=>x.membership_id===a.membership_id&&x.date===a.date&&
        (x.shift===a.shift||x.shift==='all'||a.shift==='all'||(input.team==='som'&&(service===RJM||x.service===RJM)))))throw Error('Confira o acúmulo de serviços no mesmo dia.')
      assignments.push(a)
    }
  }
  if(!assignments.length)throw Error('Nenhuma designação disponível. Confira postos e habilitações.')
  if(warnings.length)throw Error('Ainda há vagas. Ajuste as regras ou os integrantes antes de registrar a referência.')
  return {id:current?.id??crypto.randomUUID(),org_id:org,team:input.team,month,version:'Gerada no aplicativo · '+input.month,
    assignments,warnings,updated_at:current?.updated_at??''}
}
