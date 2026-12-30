import { panelNames, type PanelTeam, type Roster, type ServiceRow } from '../types/draft.ts'
import type { RotationRules } from './autoRoster.ts'
import { posts as defaultPosts } from './reference.ts'
import { RJM, serviceKey } from './services.ts'
import { isDate } from './calendar.ts'
import { slotsForChecks, usesMonthlyPair } from './draft.ts'

export type Post = { id:string; name:string; active:boolean }
export type Role = { id:string; name:string; active:boolean; posts:Post[] }
export type Profile = {
  id?:string; mainRole?:string; joined?:string
  name:string; active:boolean; posts:string[]; week:number[][]; solo:boolean; limit:number
  start:string; end:string; skipFirst:boolean; skipLast:boolean
}
export type FixedRule = {
  id:string; service:string; weekday:number; ordinal:number; time:string; active:boolean
  start:string; end:string; interval:number; excluded:string[]; posts:{postId:string;count:number}[]
}
export type TeamSetup = { team:PanelTeam; roles:Role[]; profiles:Profile[]; schedule:FixedRule[] | null; gate?:RotationRules['porteiros'] }
export type SavedSetup = { value:TeamSetup; version:string|null }

export function defaultSetup(team:PanelTeam): TeamSetup {
  const names = team==='organistas' ? ['Organista'] : defaultPosts[team]
  const posts = names.map((name,i)=>({id:'base-'+team+'-'+i,name,active:true}))
  return {team,roles:[{id:'base-'+team,name:panelNames[team],active:true,posts}],profiles:[],schedule:null}
}

export const activePosts = (setup:TeamSetup) => setup.roles.filter(r=>r.active)
  .flatMap(r=>r.posts.filter(p=>p.active).map(p=>({id:p.id,name:p.name,role:r.name})))
// Saved drafts keep their original post labels. Profiles and fixed rules use IDs.
export const postKey = (post:Pick<Post,'id'|'name'>) => post.name

const weekdaysOf = (profile:Profile) => profile.week.flatMap((shifts,d)=>shifts.length?[d]:[])
const doorLimit = (value?:number) => Math.min(4,value || 4)
const assigned = (setup:TeamSetup,p:Profile,name:string) => activePosts(setup).some(s=>s.name===name && p.posts.includes(s.id))

export function profileFor(setup:TeamSetup,name:string,rules?:RotationRules): Profile {
  const saved = setup.profiles.find(p=>p.name===name)
  if (saved) return structuredClone(saved)
  const som = setup.team==='som' ? rules?.som.find(p=>p.name===name) : undefined
  const door = setup.team==='porta' ? rules?.porta.find(p=>p.name===name) : undefined
  const prior = som ?? door
  const patioOnly = setup.team==='porteiros' && rules?.porteiros.cycles[0]?.fixed===name
  const posts = setup.roles.flatMap(r=>r.posts).filter(post=>{
    if(!post.id.startsWith('base-')) return false
    if (patioOnly) return post.name==='Pátio'
    if (door) {
      if (post.name==='Principal') return door.principal && door.solo
      if (post.name==='Lateral') return door.lateral && door.solo
      if (post.name==='Lateral (apoio)') return door.lateral && !door.solo
    }
    return true
  }).map(post=>post.id)
  const week = Array.from({length:7},(_,d)=>{
    if (!prior || prior.weekdays.includes(d)) return [0,1,2]
    return d===0 && prior.rjm ? [0] : []
  })
  return {name,active:true,posts,week,solo:door?.solo??true,limit:door?.limit??0,start:'',end:'',
    skipFirst:som?.skipEdges??false,skipLast:som?.skipEdges??false}
}

// The old rotation settings remain the fallback. Expand only the profiles
// explicitly saved by the owner. No role grants administrative privileges.
export function rulesWithProfiles(rules:RotationRules, setup:TeamSetup): RotationRules {
  if(setup.team==='porteiros' && setup.gate)return {...rules,porteiros:setup.gate}
  if(!setup.profiles.length) return rules
  if(setup.team==='som') {
    const som=rules.som.slice()
    for (const p of setup.profiles) {
      const i=som.findIndex(r=>r.name===p.name)
      const prior=som[i]??{name:p.name,rjm:false,meeting:0,extra:0,rehearsal:0}
      const next={...prior,weekdays:weekdaysOf(p),skipEdges:p.skipFirst&&p.skipLast}
      if(i===-1)som.push(next)
      else som[i]=next
    }
    return {...rules,som}
  }
  if(setup.team==='porta') {
    const porta=rules.porta.slice()
    for (const p of setup.profiles) {
      const i=porta.findIndex(r=>r.name===p.name)
      const prior=porta[i]??{name:p.name,rjm:false,rehearsal:false}
      const next={...prior,weekdays:weekdaysOf(p),principal:assigned(setup,p,'Principal'),
        lateral:assigned(setup,p,p.solo?'Lateral':'Lateral (apoio)'),solo:p.solo,limit:doorLimit(p.limit)}
      if(i===-1)porta.push(next)
      else porta[i]=next
    }
    return {...rules,porta}
  }
  return rules
}

export function rosterWithProfiles(roster:Roster, setup:TeamSetup) {
  if(roster.team!==setup.team) throw Error('Configuração de outra equipe.')
  const people=[...new Set([...roster.people,...setup.profiles.map(p=>p.name)])]
  return {...roster,people}
}

// Use inherited restrictions in the manual editor without persisting new profiles.
export function editorSetup(setup:TeamSetup|undefined, roster:Roster, rules?:RotationRules) {
  if(!setup || !rules || setup.team==='organistas')return setup
  const inherited=roster.people.filter(name=>{
    if(setup.profiles.some(p=>p.name===name))return false
    if(setup.team==='porta')return rules.porta.some(p=>p.name===name)
    if(setup.team==='porteiros')return rules.porteiros.cycles[0]?.fixed===name
    return rules.som.some(p=>p.name===name && (p.weekdays.length || p.rjm))
  })
  return {...setup,profiles:[...setup.profiles,...inherited.map(name=>profileFor(setup,name,rules))]}
}

export function matchesWeek(p:Profile,row:ServiceRow) {
  const {date}=row
  if(!p.active || !isDate(date) || (p.joined && date<p.joined) || (p.start && date<p.start) || (p.end && date>p.end)) return false
  const d=new Date(date+'T00:00:00Z')
  const day=d.getUTCDay()
  if(day===0 || day===6){
    const sat=d.getUTCDate()-Number(day===0)
    const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()
    if((p.skipFirst && sat<7) || (p.skipLast && sat+7>last)) return false
  }
  const time=row.time || (serviceKey(row.service)===RJM && day===0?'10:00':'')
  return time.split('/').every(s=>{
    if(!s.trim())return p.week[day].length===3
    const hour=Number(s.trim().split(':')[0])
    return p.week[day].includes(hour<12?0:hour<18?1:2)
  })
}

export function eligiblePost(setup:TeamSetup|undefined,name:string,row:ServiceRow,post:string) {
  if(!setup) return true
  const available=activePosts(setup).find(p=>p.name===post)
  if(!available) return false
  const member=setup.profiles.find(p=>p.name===name)
  if(!member)return available.id.startsWith('base-')
  if(!member.posts.includes(available.id) || !matchesWeek(member,row)) return false
  // In the door rotation an additional companion is inserted on the lateral.
  if(!member.solo && !(setup.team==='porta' && post==='Lateral (apoio)') && row.slots.length<2) return false
  return true
}

export function canReserve(setup:TeamSetup|undefined,name:string,month:string) {
  if(!setup)return true
  const p=setup.profiles.find(m=>m.name===name)
  const expected=setup.team==='som'?'Oficial':'Pátio'
  const post=activePosts(setup).find(s=>s.name===expected)
  return !!post && (!p || (p.active && p.posts.includes(post.id) && p.week.some(d=>d.length) &&
    (!p.joined || p.joined.slice(0,7)<=month) && (!p.start || p.start.slice(0,7)<=month) && (!p.end || p.end.slice(0,7)>=month) &&
    (setup.team!=='som'||p.solo)))
}

export function atLimit(setup:TeamSetup|undefined,name:string,roster:Roster,exceptId?:string){
  const configured=setup?.profiles.find(p=>p.name===name)?.limit
  const limit=setup?.team==='porta'?doorLimit(configured):configured
  return !!limit && roster.rows.filter(r=>r.id!==exceptId && r.slots.some(s=>s.name===name)).length>=limit
}

export function setupWarnings(setup:TeamSetup|undefined, roster:Roster, row:ServiceRow) {
  if(!setup)return []
  const issues=new Set<string>()
  const active=activePosts(setup)
  const pair=usesMonthlyPair(roster.team,row)
  const slots=slotsForChecks(roster,row)
  const checkedRow=pair?{...row,slots}:row
  for(const slot of slots) {
    if(!active.some(p=>p.name===slot.post))issues.add('Posto inativo ou fora do cadastro · '+slot.post)
    if(!slot.name)continue
    const member=setup.profiles.find(p=>p.name===slot.name)
    if(!eligiblePost(setup,slot.name,checkedRow,slot.post))issues.add('Confira o posto e a disponibilidade de '+slot.name+'.')
    if(!pair && atLimit(setup,slot.name,roster,row.id))issues.add(slot.name+' ultrapassa o limite do mês.')
    if(member && !member.solo && !slots.some(s=>s.name && s.name!==slot.name &&
      setup.profiles.find(p=>p.name===s.name)?.solo!==false &&
      (setup.team!=='porta' || slot.post!=='Lateral (apoio)' || s.post==='Lateral'))) {
      issues.add(slot.name+' precisa de acompanhamento.')
    }
  }
  return [...issues]
}

const versionOf=(response:Response)=>response.headers.get('X-CCB-Version')??response.headers.get('etag')
export async function readSetup(team:PanelTeam,signal:AbortSignal):Promise<SavedSetup>{
  const r=await fetch('/api/setup/'+team,{signal,cache:'no-store'})
  if(r.status===404 && (await r.json()).error==='Arquivo não encontrado.')return {value:defaultSetup(team),version:null}
  const version=versionOf(r)
  if(!r.ok||!version)throw Error('Não foi possível abrir as configurações.')
  const value=await r.json()
  if(value.team!==team || !Array.isArray(value.roles)||!Array.isArray(value.profiles)) throw Error('Confira a equipe.')
  return {value,version}
}

export async function writeSetup(before:SavedSetup,next:TeamSetup):Promise<SavedSetup>{
  if(next.team!==before.value.team)throw Error('A configuração pertence a outra equipe.')
  const r=await fetch('/api/setup/'+next.team,{method:'PUT',headers:{
    'Content-Type':'application/json','X-CCB-Editor':'1',
    ...(before.version?{'If-Match':before.version}:{'If-None-Match':'*'}),
  },body:JSON.stringify(next)}).catch(()=>{throw Error('Confira a conexão e tente salvar novamente.')})
  if(r.status===412)throw Error('A configuração mudou em outra tela. Recarregue antes de editar.')
  if(r.status===400)throw Error('Confira os nomes, postos vinculados, datas e limites do cadastro.')
  const version=versionOf(r)
  if(!r.ok||!version||!(await r.json()).ok)throw Error('Gravação não confirmada. Recarregue a equipe.')
  return {value:next,version}
}
