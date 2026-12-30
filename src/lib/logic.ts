import { serviceKey, serviceLabel } from './services.ts'
import { activeInMonth, applies, daysOf, matches, today } from './calendar.ts'
import { periodDays } from './multipleDays.ts'
import { shifts, type Data, type Block, type Team, type Membership, type Person, type Report } from '../types/model.ts'

export const monthOf = (iso: string) => iso.slice(0,7)+'-01'
export const fmt = (iso: string) => iso.slice(0,10).split('-').reverse().join('/')
export const stamp = (iso: string) => new Intl.DateTimeFormat('pt-BR', {dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(iso))
export const label = (m: string) => new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'T00:00:00Z'))
export const shortDays = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
export const patterns = { period:'Todos os dias do período', weekly:'Dias da semana', firstWeekend:'Primeiro fim de semana', lastWeekend:'Último fim de semana' }
export const responseLabels = {pending:'Sem resposta',free:'Sem restrições',limited:'Com restrições',review:'Revisar',maybe:'A confirmar'}
export function current(m: Membership, d = today()) {
  return m.starts_on <= d && (!m.ends_on || m.ends_on >= d)
}
export function nameOf(data:Data, id:string|null) {
  return data.people.find(p=>p.id===id)?.name || 'Cadastro não disponível'
}
export function statusFor(data:Data, m:Membership, month:string): keyof typeof responseLabels {
  const c=data.confirmations.find(c=>c.month===month && c.membership_id===m.id)
  if (!c) return 'pending'
  if (c.needs_review) return 'review'
  const active=data.blocks.filter(b=>b.membership_id===m.id && daysOf(month).some(d=>current(m,d)&&applies(b,d)))
  if (active.some(b=>b.uncertain)) return 'maybe'
  return active.length ? 'limited' : 'free'
}
export function describe(b:Block) {
  const dates = b.excluded.length ? periodDays(b) : null
  if (dates) {
    if (!dates.length) return 'Nenhum dia em ' + label(monthOf(b.starts_on))
    if (dates.length === 1) return fmt(dates[0])
    const numbers = dates.map(d => d.slice(-2))
    return 'Dias ' + numbers.slice(0, -1).join(', ') + ' e ' + numbers[numbers.length - 1] +
      ' de ' + label(monthOf(b.starts_on))
  }
  if(b.starts_on===b.ends_on) return fmt(b.starts_on)
  const range = b.ends_on ? fmt(b.starts_on)+' a '+fmt(b.ends_on) : 'Desde '+fmt(b.starts_on)
  if(b.pattern==='period') return range
  return (b.pattern==='weekly' ? b.weekdays.map(d=>shortDays[d]).join(', ') : patterns[b.pattern])+' · '+range
}
export function scope(b:Block) {
  return [serviceLabel(b.service||'')||'Todos os serviços',shifts[b.shift],b.uncertain?'A confirmar':''].filter(Boolean).join(' · ')
}
export function canManage(data:Data,me:Person,team:Team) {
  return me.active && (me.admin || data.memberships.some(m=>m.org_id===me.org_id && m.person_id===me.id && m.team===team && m.manager && current(m)))
}
export function roster(data:Data,team:Team,month:string) {
  return data.memberships.filter(m=>m.team===team&&activeInMonth(m,month)&&data.people.some(p=>p.id===m.person_id&&p.active))
}
export function conflicts(data:Data,team:Team,month:string) {
  const ref=data.snapshots.find(s=>s.team===team&&s.month===month)
  return (ref?.assignments||[]).flatMap(a=>{
    const m=data.memberships.find(m=>m.id===a.membership_id && m.team===team && current(m,a.date))
    const name=nameOf(data,m?.person_id??null)
    const flags=data.blocks.map(b=>matches(b,a))
    const active = data.people.some(p=>p.id===m?.person_id && p.active)
    const reason=!m||!active?'Vínculo a conferir':flags.includes('conflict')?'Indisponível':flags.includes('check')?'Conferir turno ou resposta':null
    return reason ? [{...a,reason,name}] : []
  })
}
export function similar(reports:Report[],r:Report) {
  return reports.filter(o=>o.id!==r.id && !['duplicate','cancelled'].includes(o.status)
    && o.org_id===r.org_id && serviceKey(o.service)===serviceKey(r.service) &&
    (o.date===r.date || (o.location.trim().toLowerCase()===r.location.trim().toLowerCase() &&
      Math.abs(Date.parse(o.date)-Date.parse(r.date)) <= 7*86400000)))
}
