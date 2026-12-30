import type { Roster, ServiceRow, Slot } from '../types/draft.ts'
import { isBlocked, meeting, rehearsal, serviceOrder } from './draft.ts'
import { RJM } from './services.ts'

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

function eligible(rule: SoundRule, row: ServiceRow) {
  const date = new Date(row.date + 'T00:00:00Z')
  const day = date.getUTCDay()
  if (rule.skipEdges && (day === 0 || day === 6)) {
    const saturday = date.getUTCDate() - Number(day === 0)
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    if (saturday < 7 || saturday + 7 > last) return false
  }
  return row.service === RJM ? rule.rjm : rule.weekdays.includes(day)
}

export function fillSound(roster: Roster, previous: Roster | undefined, rules: SoundRule[]): string[] {
  const warnings = new Set<string>()
  const members = rules.filter(p => roster.people.includes(p.name) && (p.weekdays.length || p.rjm))
  if (members.length < roster.people.length) warnings.add('Participação a confirmar · ' +
    roster.people.filter(name => !members.some(m => m.name === name)).join(', ') + '. Confira os dias disponíveis antes de incluir no rodízio.')
  const history = previous?.rows ?? []
  const eligibleDays = (m: SoundRule) => new Set(history.filter(r => includes(r, m.name)).map(r => r.date)).size
  const lastWorship = history.filter(covers).sort(serviceOrder).at(-1)
  const worships = roster.rows.filter(covers).sort(serviceOrder)
  const priority = (row: ServiceRow) => row.service === RJM ? 0 : row.service === meeting ? 1 : row.service === rehearsal ? 2 : 3
  const jobs: Job[] = roster.rows.slice().sort((a,b) => priority(a) - priority(b) || serviceOrder(a,b))
    .flatMap(row => row.slots.map(slot => ({ row, slot })))
  const fixed = jobs.filter(j => j.slot.name)
  const open = jobs.filter(j => !j.slot.name)
  const isFree = (job: Job, p: SoundRule) => eligible(p,job.row) &&
    !isBlocked(job.row,{ ...job.slot, name: p.name },roster.blocks)
  for (const job of fixed) {
    const p = members.find(m => m.name === job.slot.name)
    if (!p || !isFree(job,p)) warnings.add('Confira a designação existente de ' + job.slot.name + ' no dia ' + job.row.date.slice(-2) + '.')
  }

  // Reserve the Sunday morning meetings first. Keep several alternatives for
  // each later assignment so a constrained weekend can change an earlier choice.
  let plans: Plan[] = [{ names: [], costs: 0, gaps: 0 }]
  for (const { row, slot } of open) {
    const next: Plan[] = []
    const choices = members.filter(p => isFree({row,slot},p))
    const worshipIndex = worships.indexOf(row)
    for (const plan of plans) {
      let added = false
      for (const p of choices) {
        const taken = fixed.filter(j => j.slot.name === p.name).map(j => j.row)
        plan.names.forEach((n,i) => { if (n === p.name) taken.push(open[i].row) })
        if (taken.some(r => r.date === row.date)) continue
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
      return rows.length * 100 + p.extra * 10 + (previous?.reserve === p.name ? 500 : 0)
        + (rows.some(r => r.service === meeting || r.service === rehearsal) ? 180 : 0)
    }
    roster.reserve = members.filter(p => p.weekdays.length).sort((a,b) => cost(a)-cost(b))[0]?.name ?? ''
  }
  return [...warnings]
}
