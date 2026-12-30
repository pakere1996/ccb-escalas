import { daysOf } from './calendar.ts'
import { isSunday, RJM, RJM_TIME, serviceKey } from './services.ts'
import { datesForRule } from './dyad.ts'
import type { PanelTeam as Team } from '../types/draft.ts'
import type { ServiceRow, Restriction, Roster, Slot } from '../types/draft.ts'

export const serviceOrder = (a: ServiceRow, b: ServiceRow) =>
  a.date.localeCompare(b.date) || a.time.localeCompare(b.time)

export function isBlocked(row: ServiceRow, slot: Slot, blocks: Restriction[]): boolean {
  if (!slot.name) return false
  const key = serviceKey(row.service)
  const embedded = key !== RJM && serviceKey(slot.post) === RJM
  const parts = embedded ? [RJM] : key.split(' + ').map(serviceKey)
  const times = embedded ? [] : row.time.split(/\s*\/\s*/)
  return blocks.some(b => {
    if (b.name !== slot.name || b.start > row.date || b.end < row.date) return false
    const filter = serviceKey(b.service)
    return parts.some((part, i) => {
      if (filter && filter !== part && (embedded || filter !== key)) return false
      const time = times[i] || (part === RJM && isSunday(row.date) ? RJM_TIME : '')
      if (!time || b.shift === 'all') return true
      const hour = Number(time.split(':')[0])
      return b.shift === (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'night')
    })
  })
}

export function newService(team: Team, date: string, extra = false): ServiceRow {
  const jobs = team === 'organistas' ? ['Organista'] : team === 'porteiros' && extra ? ['Pátio', 'Pátio'] : team === 'som' ? ['Oficial'] : team === 'porta' ? ['Principal', 'Lateral']
    : ['Central', 'Lateral/banheiro', 'Pátio', 'Pátio']
  if (!extra && team === 'porteiros' && (isSunday(date) || new Date(date + 'T00:00:00Z').getUTCDay() === 4)) jobs.push('Pátio')
  return {
    id: crypto.randomUUID(), date, service: extra ? 'Culto extra' : 'Culto',
    time: extra ? '' : '19:30', slots: jobs.map(post => ({ post, name: '' })),
  }
}

export function sundayMeeting(team: Team, date: string): ServiceRow {
  return {
    id: 'rjm-' + date, date, service: RJM, time: RJM_TIME,
    slots: team === 'porteiros' ? [] : [{ post: team === 'organistas' ? 'Organista' : RJM, name: '' }],
  }
}

export const rehearsal = 'Ensaio local + culto'
export const meeting = 'Reunião de encarregados'

export function firstSaturday(month: string) {
  return datesForRule(month + '-01', { dia_semana: 6, ordinal: 1 })[0]
}

export function regularServices(team: Team, month: string, organServices: string[] = []): ServiceRow[] {
  const firstSunday = datesForRule(month + '-01', { dia_semana: 0, ordinal: 1 })[0]
  const saturday = firstSaturday(month)
  const include = (service: string) => team !== 'organistas' || organServices.includes(service)
  const rows: ServiceRow[] = []
  for (const date of daysOf(month + '-01')) {
    if (date === saturday && team !== 'porta' && include(meeting)) {
      const row = newService(team, date)
      if (team === 'porteiros') row.slots = [{ post: 'Pátio', name: '' }, { post: 'Pátio', name: '' }]
      rows.push({ ...row, service: meeting, time: '14:00' })
    }
    if (isSunday(date) && include(RJM)) rows.push(sundayMeeting(team, date))
    if (team === 'organistas' && date === firstSunday && include('Ensaio local')) {
      rows.push({ ...newService(team, date), service: 'Ensaio local', time: '17:00' })
    }
    if (![0, 1, 4].includes(new Date(date + 'T00:00:00Z').getUTCDay()) || !include('Culto')) continue
    const row = newService(team, date)
    if (date === firstSunday && team !== 'organistas') {
      row.service = rehearsal
      row.time = '17:00 / 19:30'
    }
    rows.push(row)
  }
  return rows
}

// Separate the old R.J.M. column on read. Never write to the imported source.
// Only the original doormen's calendar needs dates inferred from the monthly pair.
export function normalizeRoster(roster: Roster, fromExcel = false): Roster {
  const ids = new Set(roster.rows.map(r => r.id))
  function distinctId(date: string) {
    const base = 'rjm-' + date
    let id = base
    for (let i = 2; ids.has(id); i++) id = base + '-' + i
    ids.add(id)
    return id
  }
  const rows = roster.rows.flatMap(row => {
    const service = serviceKey(row.service)
    const regularTime = isSunday(row.date) ? RJM_TIME : ''
    if (service === RJM) return [{ ...row, service, time: row.time || regularTime }]
    const meeting = row.slots.filter(s => serviceKey(s.post) === RJM)
    if (!meeting.length) return [{ ...row, service }]
    return [
      { ...row, service, slots: row.slots.filter(s => !meeting.includes(s)) },
      { id: distinctId(row.date), date: row.date, service: RJM, time: regularTime, slots: meeting },
    ]
  })
  if (fromExcel && roster.team === 'porteiros') {
    for (const date of daysOf(roster.month + '-01').filter(isSunday)) {
      if (!rows.some(r => r.date === date && r.service === RJM)) {
        rows.push({ ...sundayMeeting(roster.team, date), id: distinctId(date) })
      }
    }
  }
  const blocks = roster.blocks.map(b => ({ ...b, service: serviceKey(b.service) }))
  return { ...roster, rows: rows.sort(serviceOrder), blocks }
}

export function usesMonthlyPair(team: Team, row: ServiceRow) {
  return team === 'porteiros' && row.service === RJM && !row.slots.length
}

// The pair covers these dates without adding assignments to the monthly count.
// Use temporary slots only for checking restrictions and conflicts.
export function slotsForChecks(roster: Roster, row: ServiceRow): Slot[] {
  if (!usesMonthlyPair(roster.team,row)) return row.slots
  const names = roster.reserve.trim().split(/\s+e\s+/i)
  return names.length === 2 ? names.map(name => ({post:'Pátio',name})) : []
}

export function timesOverlap(a: ServiceRow, b: ServiceRow) {
  return a.date === b.date && (!a.time || !b.time ||
    a.time.split('/').some(t => b.time.split('/').some(u => u.trim() === t.trim())))
}

export function draftWarnings(roster: Roster, row: ServiceRow) {
  const issues = new Set<string>()
  const names = new Set<string>()
  for (const slot of slotsForChecks(roster,row)) {
    if (!slot.name) { issues.add('Vaga em aberto'); continue }
    if (isBlocked(row, slot, roster.blocks)) issues.add('Conferir indisponibilidade de ' + slot.name)
    if (names.has(slot.name)) issues.add(slot.name + ' aparece em dois postos')
    names.add(slot.name)
  }
  if (usesMonthlyPair(roster.team, row)) {
    if (!roster.reserve) issues.add('Definir a dupla do mês')
  } else if (!row.slots.length) issues.add('Sem designação')
  const service = serviceKey(row.service)
  const sameDate = roster.rows.filter(r => r.id !== row.id && r.date === row.date)
  if (sameDate.some(r => serviceKey(r.service) === service && r.time === row.time)) issues.add('Possível serviço duplicado')
  if (roster.team === 'porteiros') {
    for (const other of sameDate) {
      if (!usesMonthlyPair(roster.team,row) && !usesMonthlyPair(roster.team,other)) continue
      if (!timesOverlap(row,other)) continue
      for (const slot of slotsForChecks(roster,other)) {
        if (names.has(slot.name)) issues.add('Conflito de horário da dupla mensal · ' + slot.name)
      }
    }
  }
  if (roster.team === 'som' && sameDate.some(r =>
    (r.service === RJM) !== (service === RJM) && r.slots.some(s => names.has(s.name)) &&
    (service === RJM ? r : row).time.split('/').some(t => Number(t.trim().split(':')[0]) >= 18)
  )) issues.add('A mesma irmã está na R.J.M. e no culto da noite')
  return [...issues]
}
