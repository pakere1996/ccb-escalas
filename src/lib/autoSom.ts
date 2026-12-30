import type { Roster, ServiceRow, Slot } from '../types/draft.ts'
import { addMonth } from './calendar.ts'
import { isBlocked, meeting, rehearsal, serviceOrder } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import { canReserve, eligiblePost, type TeamSetup } from './teamSetup.ts'

export interface SoundRule {
  name: string
  weekdays: number[]
  rjm: boolean
  skipEdges: boolean
  rehearsal: number
  meeting: number
  extra: number
}

type Job = { row: ServiceRow; slot: Slot }
type Plan = { names: string[]; costs: number; gaps: number }
const covers = (row: ServiceRow) => row.service === 'Culto' || row.service === rehearsal
const ordinal = (date: string) => Date.parse(date + 'T00:00:00Z') / 86400000
const includes = (row: ServiceRow, name: string) => row.slots.some(s => s.name === name)
const provisional = (p: SoundRule) => !p.weekdays.length && !p.rjm
const weekday = (row: ServiceRow) => new Date(row.date + 'T00:00:00Z').getUTCDay()
const routine = (row: ServiceRow, slot: Slot) => row.service === 'Culto' && row.time === '19:30' &&
  slot.post === 'Oficial' && [0, 1, 4].includes(weekday(row))

function confirmedForMonth(roster: Roster, name: string) {
  return roster.soundDays?.find(p => p.name === name)?.weekdays
}

export function soundRjmMembers(people: string[], rules?: SoundRule[], access?: ServiceAccess) {
  return people.filter(name => rules?.some(p => p.name === name && p.rjm === true) && allowsService(access, name, RJM))
}

export function soundRjmWarning(row: ServiceRow, allowed?: string[]) {
  if (!allowed || serviceKey(row.service) !== RJM) return ''
  const invalid = row.slots.find(s => s.name && !allowed.includes(s.name))
  return invalid ? invalid.name + ' não tem habilitação confirmada para a R.J.M.' : ''
}

export function pendingSound(roster: Roster, rules: SoundRule[]): string[] {
  if (roster.team !== 'som') return []
  const confirmed = new Set(rules.filter(p => !provisional(p)).map(p => p.name))
  const pending = new Set<string>()
  for (const row of roster.rows) {
    for (const slot of row.slots) {
      if (!slot.name || confirmed.has(slot.name)) continue
      if (routine(row,slot) && confirmedForMonth(roster,slot.name)?.includes(weekday(row))) continue
      pending.add(slot.name)
    }
  }
  return [...pending]
}

function eligible(rule: SoundRule, row: ServiceRow) {
  const date = new Date(row.date + 'T00:00:00Z')
  const day = date.getUTCDay()
  if (rule.skipEdges && (day === 0 || day === 6)) {
    const saturday = date.getUTCDate() - Number(day === 0)
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    if (saturday < 7 || saturday + 7 > last) return false
  }
  return serviceKey(row.service) === RJM ? rule.rjm : rule.weekdays.includes(day)
}

export function fillSound(roster: Roster, previous: Roster | undefined, rules: SoundRule[], access?: ServiceAccess, setup?:TeamSetup): string[] {
  if (roster.team !== 'som') return []
  const warnings = new Set<string>()
  const members = rules.filter(p => roster.people.includes(p.name))
  for (const { name } of roster.soundDays ?? []) {
    if (roster.people.includes(name) && !members.some(p => p.name === name)) {
      members.push({ name, weekdays:[], rjm:false, skipEdges:false, meeting:0, rehearsal:0, extra:0 })
    }
  }
  const priorMonth = addMonth(roster.month + '-01', -1).slice(0,7)
  const priorRoster = previous?.team === 'som' && previous.month === priorMonth ? previous : undefined
  const history = priorRoster?.rows.filter(r => r.date.startsWith(priorMonth + '-')) ?? []
  // Uma participação anterior permite sugerir o mesmo dia da semana apenas na
  // prévia. Não muda a habilitação nem a disponibilidade permanente da irmã.
  const observed = new Map<string, Set<number>>()
  for (const p of members.filter(provisional)) {
    const worships = history.filter(r => r.slots.some(s => s.name === p.name && routine(r,s)))
    observed.set(p.name, new Set(confirmedForMonth(roster,p.name) ?? worships.map(weekday)))
  }
  const eligibleDays = (m: SoundRule) => new Set(history.filter(r => includes(r, m.name)).map(r => r.date)).size
  const lastWorship = history.filter(covers).sort(serviceOrder).at(-1)
  const worships = roster.rows.filter(covers).sort(serviceOrder)
  const priority = (row: ServiceRow) => row.service === RJM ? 0 : row.service === meeting ? 1 : row.service === rehearsal ? 2 : 3
  const jobs: Job[] = roster.rows.slice().sort((a,b) => priority(a) - priority(b) || serviceOrder(a,b))
    .flatMap(row => row.slots.map(slot => ({ row, slot })))
  const fixed = jobs.filter(j => j.slot.name)
  const open = jobs.filter(j => !j.slot.name)
  function isFree(job: Job, p: SoundRule) {
    if (!eligiblePost(setup,p.name,job.row,job.slot.post)) return false
    if (!allowsService(access, p.name, job.row.service)) return false
    const days = observed.get(p.name)
    if (days && !routine(job.row, job.slot)) return false
    const rule = days ? { ...p, weekdays: [...days] } : p
    return eligible(rule, job.row) && !isBlocked(job.row, { ...job.slot, name: p.name }, roster.blocks)
  }
  for (const job of fixed) {
    const p = members.find(m => m.name === job.slot.name)
    if (!allowsService(access, job.slot.name, job.row.service)) {
      warnings.add('Dia ' + job.row.date.slice(-2) + ' · ' + job.slot.name + ' sem habilitação para ' + job.row.service + '.')
    } else if (!p || !isFree(job,p)) warnings.add('Confira a designação existente de ' + job.slot.name + ' no dia ' + job.row.date.slice(-2) + '.')
  }

  // Reserve the Sunday morning meetings first. Keep several alternatives for
  // each later assignment so a constrained weekend can change an earlier choice.
  let plans: Plan[] = [{ names: [], costs: 0, gaps: 0 }]
  const limits=new Map(setup?.profiles.map(p=>[p.name,p.limit]))
  for (const { row, slot } of open) {
    const next: Plan[] = []
    const choices = members.filter(p => isFree({row,slot},p))
    const worshipIndex = worships.indexOf(row)
    for (const plan of plans) {
      let added = false
      for (const p of choices) {
        const taken = fixed.filter(j => j.slot.name === p.name).map(j => j.row)
        plan.names.forEach((n,i) => { if (n === p.name) taken.push(open[i].row) })
        if (taken.some(r => r.date === row.date) || taken.length >= (limits.get(p.name)||Infinity)) continue
        const prev = history.filter(r => includes(r,p.name))
        const dated = [...taken, ...prev]
        const near = dated.some(r => Math.abs(ordinal(r.date) - ordinal(row.date)) === 1)
        const sequential = worshipIndex >= 0 && (taken.includes(worships[worshipIndex - 1]) ||
          taken.includes(worships[worshipIndex + 1]) || (worshipIndex === 0 && lastWorship && includes(lastWorship,p.name)))
        const prior = eligibleDays(p)
        let delta = 110 * taken.length + 13 * prior + (near ? 320 : 0) + (sequential ? 320 : 0)
        if (row.service === RJM) {
          if (taken.some(r => r.service === RJM)) delta += 2000
          if (prev.some(r => r.service === RJM)) delta += 14
        }
        if (row.service === rehearsal || row.service === meeting) {
          const stamp = row.service === rehearsal ? p.rehearsal : p.meeting
          delta += stamp * 27 + (prev.some(r => r.service === row.service) ? 260 : 0)
          if (taken.some(r => r.service === rehearsal || r.service === meeting)) delta += 230
        }
        if (row.service === 'Culto extra' && roster.reserve && roster.reserve !== p.name) delta += 350
        next.push({ names: [...plan.names, p.name], costs: plan.costs + delta, gaps: plan.gaps })
        added = true
      }
      if (!added) next.push({ names: [...plan.names, ''], costs: plan.costs, gaps: plan.gaps + 1 })
    }
    plans = next.sort((a,b) => a.gaps - b.gaps || a.costs - b.costs).slice(0,128)
  }
  open.forEach(({row,slot},i) => {
    slot.name = plans[0].names[i]
    if (!slot.name) warnings.add('Dia ' + row.date.slice(-2) + ' · Confira a vaga de ' + slot.post + '.')
  })
  if (!roster.reserve) {
    function cost(p: SoundRule) {
      const rows = roster.rows.filter(r => includes(r,p.name))
      return rows.length * 100 + p.extra * 10 + (priorRoster?.reserve === p.name ? 500 : 0)
        + (rows.some(r => r.service === meeting || r.service === rehearsal) ? 180 : 0)
    }
    roster.reserve = members.filter(p => p.weekdays.length && allowsService(access, p.name, 'Culto extra') && canReserve(setup,p.name,roster.month))
      .sort((a,b) => cost(a)-cost(b))[0]?.name ?? ''
    if (!roster.reserve && access) warnings.add('Confira a habilitação para a reserva de extras.')
  } else if (!allowsService(access, roster.reserve, 'Culto extra') || !canReserve(setup,roster.reserve,roster.month)) {
    warnings.add(roster.reserve + ' sem habilitação para a reserva de extras.')
  }
  const pending = pendingSound(roster, rules)
  for (const name of pending) {
    const dates = roster.rows.filter(r => includes(r, name)).map(r => r.date).sort()
    const labels = [...new Set(dates)].map(date => date.slice(-2) + '/' + date.slice(5,7))
    warnings.add('A confirmar · ' + name + ' · ' + labels.join(', ') + '. Confirme a disponibilidade antes de divulgar.')
  }
  for (const name of roster.people) {
    if (setup?.profiles.some(p=>p.name===name)) continue
    if (!pending.includes(name) && !confirmedForMonth(roster,name) && !members.some(p => p.name === name && !provisional(p))) {
      warnings.add('Disponibilidade a confirmar · ' + name + '. Nenhuma data foi sugerida.')
    }
  }
  return [...warnings]
}
