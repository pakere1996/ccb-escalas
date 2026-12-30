import { isDate } from './calendar.ts'
import { datesForRule } from './dyad.ts'
import { meeting, newService, regularServices, rehearsal, serviceOrder, sundayMeeting } from './draft.ts'
import { RJM, RJM_TIME, serviceKey } from './services.ts'
import { activePosts, defaultSetup, postKey, type FixedRule, type TeamSetup } from './teamSetup.ts'
import type { Roster, ServiceRow } from '../types/draft.ts'

export function fixedRule(id: string, service: string, weekday: number, time: string, ordinal = 0): FixedRule {
  return { id, service, weekday, time, ordinal, active: true, interval: 1, start: '', end: '', excluded: [], posts: [] }
}

// Uma data avulsa usa o mesmo formato das recorrências no painel e no banco.
export function onSingleDate(rule:FixedRule, date:string):FixedRule {
  const weekday=isDate(date)?new Date(date+'T00:00:00Z').getUTCDay():0
  return {...rule,start:date,end:date,weekday,interval:1,ordinal:0,excluded:[]}
}

export function singleDate(rule:FixedRule) {
  return rule.start===rule.end && isDate(rule.start) && !rule.ordinal &&
    rule.interval===1 && !rule.excluded.length &&
    new Date(rule.start+'T00:00:00Z').getUTCDay()===rule.weekday
}

export function conflictsWithRule(rule:FixedRule, rules:FixedRule[]) {
  if(!rule.active)return false
  return rules.some(other=>{
    if(other.id===rule.id||!other.active||other.time!==rule.time||
       serviceKey(other.service)!==serviceKey(rule.service)||other.weekday!==rule.weekday)return false
    const date=singleDate(rule)?rule.start:singleDate(other)?other.start:''
    if(date){
      const month=date.slice(0,7)
      return fixedDates(month,other).includes(date)&&fixedDates(month,rule).includes(date)
    }
    return rule.ordinal===other.ordinal&&rule.interval===other.interval&&rule.start===other.start&&
      rule.end===other.end&&rule.excluded.length===other.excluded.length&&
      rule.excluded.every(d=>other.excluded.includes(d))
  })
}

export function defaultFixedRules(roster: Roster): FixedRule[] {
  const rules = [
    fixedRule('rjm', RJM, 0, RJM_TIME),
    fixedRule('ensaio', 'Ensaio local', 0, '17:00', 1),
    ...[0,1,4].map(d => fixedRule('culto-' + d, 'Culto', d, '19:30')),
  ]
  if (roster.team !== 'porta') rules.push(fixedRule('encarregados', meeting, 6, '14:00', 1))
  return roster.team === 'organistas' ? rules.filter(r => roster.organServices?.includes(r.service)) : rules
}

// These are custom posts. The "base-" prefix would enable them for people
// without a profile, before anyone had confirmed their qualifications.
const organistPosts = [
  {id:'organistas-meia-hora',name:'Meia Hora'},
  {id:'organistas-culto',name:'Culto'},
]

export function organistPostPlan(roster:Roster,setup:TeamSetup,apply=false,replace=false) {
  if(roster.team!=='organistas'||setup.team!=='organistas')throw Error('Escolha a equipe de Organistas.')
  const next=structuredClone(setup)
  const role=next.roles.find(r=>r.id==='base-organistas')
  if(!role?.active)throw Error('Confira se o cargo padrão de Organistas está ativo.')
  const key=(name:string)=>name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
  const added:string[]=[]
  const slots=organistPosts.map(post=>{
    const matches=next.roles.flatMap(r=>r.posts.filter(p=>p.id===post.id||key(p.name)===key(post.name)))
    const current=matches[0]
    if(current){
      if(matches.length!==1||key(current.name)!==key(post.name)||!role.posts.includes(current)){
        throw Error('Confira o posto '+post.name+' em Cargos e postos. Há um conflito de nome ou de cargo.')
      }
      if(!current.active)throw Error('Reative o posto '+current.name+' em Cargos e postos antes de continuar.')
      return {postId:current.id,count:1}
    }
    if(role.posts.length>=32)throw Error('O cargo permite até 32 postos. Confira o cadastro antes de continuar.')
    role.posts.push({...post,active:true})
    added.push(post.name)
    return {postId:post.id,count:1}
  })
  const rules=next.schedule??defaultFixedRules(roster)
  const pending=rules.filter(r=>r.active&&serviceKey(r.service)==='Culto'&&
    !(r.posts.length===2&&slots.every(s=>r.posts.some(p=>p.postId===s.postId&&p.count===1))))
  const customized=pending.filter(r=>r.posts.length)
  const changed=apply?pending.filter(r=>!r.posts.length||replace):[]
  if(changed.length)next.schedule=rules.map(r=>changed.includes(r)?{...r,posts:structuredClone(slots)}:r)
  return {next,added,changed,pending,customized,role:role.name}
}

// Count weeks from the start date, including the first selected weekday on or
// after that date. An exclusion never restarts the cycle or shifts an ordinal.
export function fixedDates(month: string, rule: FixedRule): string[] {
  if (!rule.active) return []
  const dates = datesForRule(month + '-01', {
    dia_semana:rule.weekday, ordinal:rule.ordinal > 0 ? rule.ordinal : null,
  })
  return (rule.ordinal === -1 ? dates.slice(-1) : dates).filter(date =>
    (!rule.start || date >= rule.start) && (!rule.end || date <= rule.end) &&
    !rule.excluded.includes(date) && (rule.interval === 1 ||
      Math.floor((Date.parse(date) - Date.parse(rule.start)) / (7 * 86400000)) % rule.interval === 0))
}

export function ruleIssue(rule: FixedRule, setup: TeamSetup): string {
  if (!rule.service.trim() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) return 'Confira o serviço e o horário.'
  if ((rule.start && !isDate(rule.start)) || (rule.end && !isDate(rule.end)) ||
    (rule.start && rule.end && rule.start > rule.end)) return 'Confira as datas de início e término.'
  if (rule.interval > 1 && !rule.start) return 'Informe a data de início para contar as semanas.'
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 12 || (rule.interval > 1 && rule.ordinal !== 0)) {
    return 'Escolha um intervalo válido de 1 a 12 semanas.'
  }
  if (rule.excluded.length > 100 || !rule.excluded.every(isDate)) return 'Confira as datas excluídas. O limite é de 100 datas.'
  if (rule.posts.reduce((total,p) => total + p.count, 0) > 32 ||
    rule.posts.some(p => !Number.isInteger(p.count) || p.count < 1 || p.count > 12)) {
    return 'Escolha até 12 pessoas por posto e até 32 no total.'
  }
  const posts = activePosts(setup)
  for (const entry of rule.posts) {
    const post = posts.find(p => p.id === entry.postId)
    if (!post && rule.active) return 'Há um cargo ou posto inativo. Retire o posto da regra ou reative o cadastro.'
    if (post && serviceKey(postKey(post)) === RJM && serviceKey(rule.service) !== RJM) {
      return 'O posto de R.J.M. só pode ser usado na própria reunião.'
    }
  }
  return ''
}

function standardRow(team:Roster['team'], date:string, service:string) {
  const row = service===RJM ? sundayMeeting(team,date) : newService(team,date,service==='Culto extra'||service===meeting)
  if(team==='porteiros'&&service==='Mocidade')row.slots=row.slots.slice(0,4)
  return row
}

// Uma mesma regra sempre usa o mesmo dia da semana. Mesmo quando o mês não
// tem a ocorrência escolhida, o primeiro dia equivalente dá os postos reais.
export function fixedCoverage(month:string, setup:TeamSetup, rule:FixedRule) {
  const team=setup.team
  const service=serviceKey(rule.service)
  const pair=team==='porteiros'&&service===RJM&&!rule.posts.length
  const posts=rule.posts.map(entry=>({...entry}))
  if(!posts.length&&!pair){
    const date=datesForRule(month+'-01',{dia_semana:rule.weekday,ordinal:1})[0]
    const base=defaultSetup(team).roles[0].posts
    for(const slot of standardRow(team,date,service).slots){
      const postId=base.find(p=>postKey(p)===slot.post)!.id
      const current=posts.find(p=>p.postId===postId)
      if(current)current.count++
      else posts.push({postId,count:1})
    }
  }
  const total=pair?2:posts.reduce((sum,p)=>sum+p.count,0)
  return {posts,total,pair}
}

export function setQuantity(posts:FixedRule['posts'],postId:string,count:number,standard:FixedRule['posts']=[]):FixedRule['posts'] {
  if(count===0)return posts.filter(p=>p.postId!==postId)
  if(posts.some(p=>p.postId===postId))return posts.map(p=>p.postId===postId?{postId,count}:p)
  // Repor, por exemplo, a Central antes do Pátio mantém a ordem do ciclo.
  const index=standard.findIndex(p=>p.postId===postId)
  const before=index<0?-1:posts.findIndex(p=>standard.findIndex(q=>q.postId===p.postId)>index)
  const next=posts.slice()
  next.splice(before<0?posts.length:before,0,{postId,count})
  return next
}

export function configuredCalendar(roster: Roster, setup: TeamSetup): ServiceRow[] {
  const { team, month } = roster
  if (setup.team !== team) throw Error('O calendário pertence a outra equipe.')
  if (setup.schedule === null) return regularServices(team,month,roster.organServices)
  const posts = new Map(activePosts(setup).map(p => [p.id,postKey(p)]))
  const events = new Map<string, ServiceRow>()
  for (const rule of setup.schedule) {
    if (!rule.active) continue
    const issue = ruleIssue(rule, setup)
    if (issue) throw Error(rule.service + ' · ' + issue)
    const service = serviceKey(rule.service)
    for (const date of fixedDates(month,rule)) {
      const row = standardRow(team,date,service)
      row.id = 'fixed-' + rule.id + '-' + date
      row.service = service
      row.time = rule.time
      if (rule.posts.length) {
        row.slots = rule.posts.flatMap(p => Array.from({length:p.count}, () => ({post:posts.get(p.postId)!, name:''})))
      }
      const key = date + ' ' + row.time + ' ' + service
      const other = events.get(key)
      if (other && JSON.stringify(other.slots) !== JSON.stringify(row.slots)) {
        throw Error('Há regras com postos diferentes para ' + service + ' no dia ' + date.slice(-2) + ' às ' + row.time + '.')
      }
      if (!other) events.set(key, row)
    }
  }
  const rows = [...events.values()].sort(serviceOrder)
  // Keep separate events where posts differ or the team rotates by service.
  if (team === 'organistas') return rows
  const merged = new Set<ServiceRow>()
  for (const practice of rows.filter(r => r.service === 'Ensaio local')) {
    const worship = rows.find(r => r.date === practice.date && r.service === 'Culto' && r.time > practice.time &&
      !merged.has(r) && JSON.stringify(r.slots) === JSON.stringify(practice.slots))
    if (!worship) continue
    practice.service = rehearsal
    practice.time += ' / ' + worship.time
    merged.add(worship)
  }
  return rows.filter(r => !merged.has(r))
}
