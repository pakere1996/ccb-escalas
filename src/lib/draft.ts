import { daysOf } from './calendar.ts'
import type { Team } from '../types/model.ts'
import type { ServiceRow, Restriction, Roster, Slot } from '../types/draft.ts'

const normal = (value:string)=>value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}|[.\s]/gu,'')
export function isBlocked(row:ServiceRow,slot:Slot,blocks:Restriction[]):boolean {
  if (!slot.name) return false
  const rjm = normal(slot.post)==='rjm'
  // Never infer the time of the youth meeting from the evening service.
  const services = rjm ? ['R.J.M.'] : row.service.split(/\s*\/\s*/)
  const times = rjm ? [] : row.time.split(/\s*\/\s*/)
  return blocks.some(b=>b.name===slot.name && b.start<=row.date && b.end>=row.date &&
    services.some((service,i)=>{
      if (b.service && normal(service)!==normal(b.service) && normal(row.service)!==normal(b.service)) return false
      const t=times[i]
      if (!t || b.shift==='all') return true
      const hour=Number(t.slice(0,2))
      return b.shift===(hour<12?'morning':hour<18?'afternoon':'night')
    }))
}

export function newService(team:Team, date:string, extra=false):ServiceRow {
  const sunday = new Date(date+'T00:00:00Z').getUTCDay()===0
  const jobs = team==='som'?['Oficial']:team==='porta'?['Principal','Lateral']:['Central','Lateral/banheiro','Pátio','Pátio']
  if (!extra && sunday && team!=='porteiros') jobs.push('R.J.M.')
  if (!extra && team==='porteiros' && (sunday || new Date(date+'T00:00:00Z').getUTCDay()===4)) jobs.push('Pátio')
  return {id:crypto.randomUUID(),date,service:extra?'Culto extra':'Culto',time:extra?'':'19:30',slots:jobs.map(post=>({post,name:''}))}
}

export function regularServices(team:Team,month:string) {
  return daysOf(month+'-01').filter(date=>[0,1,4].includes(new Date(date+'T00:00:00Z').getUTCDay()))
    .map(date=>newService(team,date))
}

export function draftWarnings(roster:Roster,row:ServiceRow) {
  const issues = new Set<string>()
  const names = new Set<string>()
  for(const slot of row.slots) {
    if(!slot.name) { issues.add('Vaga em aberto');continue }
    if(isBlocked(row,slot,roster.blocks))issues.add('Conferir indisponibilidade de '+slot.name)
    if(names.has(slot.name))issues.add(slot.name+' aparece em dois postos')
    names.add(slot.name)
  }
  if(!row.slots.length)issues.add('Sem designação')
  if(roster.rows.some(r=>r.id!==row.id&&r.date===row.date&&r.service===row.service&&r.time===row.time))issues.add('Possível serviço duplicado')
  return [...issues]
}
