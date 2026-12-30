import { addMonth, isDate } from './calendar.ts'
import { isBlocked, serviceOrder } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import type { Roster, ServiceRow, Slot } from '../types/draft.ts'

type Weekday = 0 | 1 | 4
type Cycle = { order: string[]; last: number; fixed?: string }
// Each last index is one-based and belongs to the final in-month occurrence.
export type PorteirosRules = {
  month: string
  cycles: Record<Weekday, Cycle>
  pairs: string[][]
  lastPair: number
  pairForMeeting?: boolean
}

const weekdays = [0, 1, 4] as const
const key = (name: string) => name.trim().toLocaleLowerCase('pt-BR').normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/\s+/g, ' ')
const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay()
const dayMonth = (row: ServiceRow) => row.date.slice(8) + '/' + row.date.slice(5, 7)
const regular = (row: ServiceRow) => ['Culto', 'Ensaio local + culto'].includes(serviceKey(row.service))
const validIndex = (index: number, length: number) => Number.isInteger(index) && index > 0 && index <= length

function occurrences(start: string, end: string, day: Weekday) {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000
  const offset = (day - weekday(start) + 7) % 7
  return Math.max(0, Math.ceil((days - offset) / 7))
}

// Advance one position per worship date. An isolated substitution does not
// change the cycle, and next month's dates printed on the sheet do not count.
function elapsed(start: string, month: string, day: Weekday, previous?: Roster) {
  const end = month + '-01'
  const prior = addMonth(end, -1)
  if (prior < start || previous?.team !== 'porteiros' || previous.month !== prior.slice(0, 7) ||
    !previous.rows.some(row => row.date >= prior && row.date < end && regular(row))) {
    return occurrences(start, end, day)
  }
  const dates = previous.rows.filter(row => regular(row) && row.date >= prior && row.date < end && weekday(row.date) === day)
  return occurrences(start, prior, day) + new Set(dates.map(row => row.date)).size
}

export function fillPorteiros(roster: Roster, previous: Roster | undefined, rules: PorteirosRules, access?: ServiceAccess): string[] {
  if (roster.team !== 'porteiros' || !isDate(roster.month + '-01') || !isDate(rules?.month + '-01')
    || roster.month <= rules.month) return ['Confira o mês de referência do rodízio dos porteiros.']
  const notices = new Set<string>()
  const rows = roster.rows.filter(row => row.date.startsWith(roster.month + '-')).sort(serviceOrder)
  const start = addMonth(rules.month + '-01', 1)
  const months = (Number(roster.month.slice(0, 4)) - Number(start.slice(0, 4))) * 12
    + Number(roster.month.slice(5)) - Number(start.slice(5, 7))
  if (months && (months > 1 || previous?.team !== 'porteiros' ||
    previous.month !== addMonth(roster.month + '-01', -1).slice(0, 7))) {
    notices.add('Rodízio projetado pelo calendário. Confira eventuais cancelamentos nos meses anteriores.')
  }
  // Preserve the roster spelling. Never silently choose among homonyms.
  function resolve(name: string): string {
    const matches = roster.people.filter(person => key(person) === key(name))
    return matches.length === 1 ? matches[0] : ''
  }
  function unavailable(row: ServiceRow, slot: Slot) {
    if (!allowsService(access, slot.name, row.service)) {
      notices.add(dayMonth(row) + ' · ' + slot.name + ' sem habilitação para ' + serviceKey(row.service) + '.')
      return true
    }
    if (isBlocked(row, slot, roster.blocks)) {
      notices.add(dayMonth(row) + ' · ' + slot.name + ' está indisponível para ' + serviceKey(row.service) + '.')
      return true
    }
    const overlap = rows.some(other => other !== row && other.date === row.date &&
      (!other.time || !row.time || other.time.split('/').some(t => row.time.split('/').some(u => u.trim() === t.trim()))) &&
      other.slots.some(s => key(s.name) === key(slot.name)))
    if (overlap) notices.add(dayMonth(row) + ' · Confira o conflito de horário de ' + slot.name + '.')
    return overlap
  }
  const patioOnly = rules.cycles?.[0]?.fixed
  // Keep manual choices first. Assign each expected position before trying
  // to close swaps with unused members of the same shift.
  function fill(row: ServiceRow, expected: string[], fixed = '') {
    const assigned = new Set(row.slots.map(s => key(s.name)).filter(Boolean))
    const vacant = row.slots.filter(s => !s.name)
    const order = [...expected]
    if (fixed && !assigned.has(key(fixed))) {
      const patio = vacant.filter(slot => slot.post === 'Pátio').pop()
      if (patio) order[row.slots.indexOf(patio)] = fixed
    }
    const assign = (slot: Slot, name: string) => {
      if (!name || assigned.has(key(name)) || unavailable(row, { ...slot, name })) return
      slot.name = name
      assigned.add(key(name))
    }
    for (const slot of vacant) {
      const candidate = order[row.slots.indexOf(slot)]
      if (candidate) assign(slot, candidate)
    }
    for (const slot of vacant) {
      if (slot.name || order[row.slots.indexOf(slot)] === fixed) continue
      for (const candidate of expected) {
        assign(slot, candidate)
        if (slot.name) break
      }
    }
    if (row.slots.some(s => !s.name)) notices.add(dayMonth(row) + ' · Confira as vagas abertas em ' + serviceKey(row.service) + '.')
  }

  for (const row of rows) {
    for (const slot of row.slots) {
      if (!slot.name) continue
      unavailable(row, slot)
      if (patioOnly && key(slot.name) === key(patioOnly) && slot.post !== 'Pátio') {
        notices.add(dayMonth(row) + ' · ' + slot.name + ' só atende no pátio.')
      }
    }
    if (serviceKey(row.service) === 'Ensaio local + culto') {
      notices.add(dayMonth(row) + ' · A equipe do culto deve chegar mais cedo para o ensaio.')
    }
  }

  for (const day of weekdays) {
    const cycle = rules.cycles?.[day]
    const shifts = rows.filter(row => regular(row) && weekday(row.date) === day)
    if (!shifts.length) continue
    if (!cycle || !Array.isArray(cycle.order) || cycle.order.length < 4 ||
      !validIndex(cycle.last, cycle.order.length) || (day !== 1 && !cycle.fixed)) {
      notices.add(dayMonth(shifts[0]) + ' · Confira a ordem e o reforço deste dia da semana.')
      continue
    }
    const order = cycle.order.map(resolve)
    const fixed = cycle.fixed ? resolve(cycle.fixed) : ''
    if (order.includes('') || new Set(order).size !== order.length || (cycle.fixed && !fixed) || order.includes(fixed)
      || (patioOnly && order.some(name => key(name) === key(patioOnly)))) {
      notices.add(dayMonth(shifts[0]) + ' · Confira o cadastro e os nomes do rodízio deste dia da semana.')
      continue
    }
    let index = (cycle.last + elapsed(start, roster.month, day, previous)) % order.length
    let lastDate = ''
    for (const row of shifts) {
      if (row.date === lastDate) {
        notices.add(dayMonth(row) + ' · Há mais de um culto no mesmo dia. Confira o rodízio.')
        continue
      }
      lastDate = row.date
      const expected = [...order.slice(index), ...order.slice(0, index)]
      index = (index + 1) % order.length
      if (row.slots.length !== order.length + Number(!!fixed) || row.slots[0].post !== 'Central' ||
        row.slots[1].post !== 'Lateral/banheiro' || row.slots.slice(2).some(s => s.post !== 'Pátio')) {
        notices.add(dayMonth(row) + ' · Confira os postos do culto e a cobertura do pátio.')
        continue
      }
      fill(row, expected, fixed)
      if (fixed && !row.slots.some(s => s.post === 'Pátio' && key(s.name) === key(fixed))) {
        notices.add(dayMonth(row) + ' · Confira a vaga fixa de ' + fixed + ' no pátio.')
      }
    }
  }

  // The monthly pair is an independent rotation, never two extra Sunday slots.
  const pairs = rules.pairs ?? []
  const raw = roster.reserve.trim() ? roster.reserve.trim().split(/\s+e\s+/i)
    : validIndex(rules.lastPair, pairs.length) ? pairs[(rules.lastPair + months) % pairs.length] : []
  const pair = raw.map(resolve)
  if (pair.length !== 2 || pair.includes('') || pair[0] === pair[1]) {
    notices.add('Confira os dois nomes da dupla mensal da R.J.M. e dos extras.')
    return [...notices]
  }
  // A reserva cobre os dois tipos, mesmo quando ainda não há culto extra com data.
  let conflict = false
  for (const name of pair) {
    for (const service of [RJM, 'Culto extra']) {
      if (!allowsService(access, name, service)) {
        notices.add('Dupla mensal · ' + name + ' sem habilitação para ' + service + '.')
        conflict = true
      }
    }
  }
  for (const row of rows) {
    const service = serviceKey(row.service)
    if (service === RJM && !row.slots.length) {
      for (const name of pair) if (unavailable(row, { post: 'Pátio', name })) conflict = true
    } else if (service === 'Reunião de encarregados' || service === 'Culto extra') {
      if ((service === 'Culto extra' || rules.pairForMeeting) && row.slots.length === 2 &&
        row.slots.every(s => s.post === 'Pátio')) fill(row, pair)
      else if (row.slots.some(s => !s.name)) notices.add(dayMonth(row) + ' · Confirme os postos de ' + service + '.')
    }
  }
  if (conflict) notices.add('Confira a dupla mensal da R.J.M. e dos extras.')
  else if (!roster.reserve.trim()) roster.reserve = pair.join(' e ')
  return [...notices]
}
