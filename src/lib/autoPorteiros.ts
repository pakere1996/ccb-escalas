import { addMonth, isDate } from './calendar.ts'
import { isBlocked, serviceOrder, timesOverlap } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import { activePosts, atLimit, canReserve, eligiblePost, type TeamSetup } from './teamSetup.ts'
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

export function fillPorteiros(roster: Roster, previous: Roster | undefined, rules: PorteirosRules, access?: ServiceAccess,setup?:TeamSetup): string[] {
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
  function unavailable(row: ServiceRow, slot: Slot, pairSlots?: Slot[]) {
    const check = pairSlots ? {...row,slots:pairSlots} : row
    if (!eligiblePost(setup,slot.name,check,slot.post) || (!pairSlots && atLimit(setup,slot.name,roster,row.id))) {
      notices.add(dayMonth(row)+' · Confira o cadastro, o horário e o limite de '+slot.name+'.')
      return true
    }
    if (!allowsService(access, slot.name, row.service)) {
      notices.add(dayMonth(row) + ' · ' + slot.name + ' sem habilitação para ' + serviceKey(row.service) + '.')
      return true
    }
    if (isBlocked(row, slot, roster.blocks)) {
      notices.add(dayMonth(row) + ' · ' + slot.name + ' está indisponível para ' + serviceKey(row.service) + '.')
      return true
    }
    const overlap = rows.some(other => other !== row && timesOverlap(row,other) &&
      other.slots.some(s => key(s.name) === key(slot.name)))
    if (overlap) notices.add(dayMonth(row) + ' · Confira o conflito de horário de ' + slot.name + '.')
    return overlap
  }
  const patioOnly = rules.cycles?.[0]?.fixed
  const extraPosts = new Set(setup && activePosts(setup).filter(p=>!p.id.startsWith('base-')).map(p=>p.name))
  const standardSlots = (row: ServiceRow) => row.slots.filter(s=>!extraPosts.has(s.post))
  const customCoverage = new Set<ServiceRow>()
  // Keep manual choices first. Assign each expected position before trying
  // to close swaps with unused members of the same shift.
  function fill(row: ServiceRow, expected: string[], fixed = '') {
    const assigned = new Set(row.slots.map(s => key(s.name)).filter(Boolean))
    const slots = standardSlots(row)
    const vacant = slots.filter(s => !s.name)
    const order = [...expected]
    if (fixed && !assigned.has(key(fixed))) {
      const patio = vacant.filter(slot => slot.post === 'Pátio').pop()
      if (patio) order[slots.indexOf(patio)] = fixed
    }
    const assign = (slot: Slot, name: string) => {
      if (!name || assigned.has(key(name)) || unavailable(row, { ...slot, name })) return
      slot.name = name
      assigned.add(key(name))
    }
    for (const slot of vacant) {
      const candidate = order[slots.indexOf(slot)]
      if (candidate) assign(slot, candidate)
    }
    for (const slot of vacant) {
      if (slot.name || order[slots.indexOf(slot)] === fixed) continue
      for (const candidate of expected) {
        assign(slot, candidate)
        if (slot.name) break
      }
    }
    if (slots.some(s => !s.name)) notices.add(dayMonth(row) + ' · Confira as vagas abertas em ' + serviceKey(row.service) + '.')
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
      const slots = standardSlots(row)
      if (slots.length !== order.length + Number(!!fixed) || slots[0].post !== 'Central' ||
        slots[1].post !== 'Lateral/banheiro' || slots.slice(2).some(s => s.post !== 'Pátio')) {
        if(setup?.schedule?.some(r=>r.posts.length && row.id==='fixed-'+r.id+'-'+row.date))customCoverage.add(row)
        notices.add(dayMonth(row) + ' · Confira os postos do culto e a cobertura do pátio.')
        continue
      }
      fill(row, expected, fixed)
      if (fixed && !row.slots.some(s => s.post === 'Pátio' && key(s.name) === key(fixed))) {
        notices.add(dayMonth(row) + ' · Confira a vaga fixa de ' + fixed + ' no pátio.')
      }
    }
  }

  // Reserve the two Pátio slots for the monthly pair and standard cycle slots
  // for the rotation. Explicit coverage can be added to any service.
  if(setup)for(const row of rows) {
    const service=serviceKey(row.service)
    const base=standardSlots(row)
    const cycle=regular(row) && weekdays.some(d=>d===weekday(row.date)) && !customCoverage.has(row)
    const pair=['Culto extra','Reunião de encarregados'].includes(service) &&
      base.length===2 && base.every(s=>s.post==='Pátio')
    const count=(n:string)=>rows.filter(r=>r.slots.some(s=>s.name===n)).length
    for(const slot of row.slots.filter(s=>!s.name && (!(cycle||pair) || extraPosts.has(s.post)))) {
      const candidates=setup.profiles.filter(p=>roster.people.includes(p.name) && allowsService(access,p.name,service)
        && eligiblePost(setup,p.name,row,slot.post) && !atLimit(setup,p.name,roster)
        && !isBlocked(row,{...slot,name:p.name},roster.blocks)
        && !rows.some(r=>r.date===row.date && r.slots.some(s=>s.name===p.name))
        && (!patioOnly || key(p.name)!==key(patioOnly) || slot.post==='Pátio'))
      candidates.sort((a,b)=>count(a.name)-count(b.name))
      if(candidates.length)slot.name=candidates[0].name
    }
  }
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
    if(!canReserve(setup,name,roster.month))conflict=true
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
      const slots = pair.map(name => ({ post: 'Pátio', name }))
      for (const slot of slots) if (unavailable(row, slot, slots)) conflict = true
      if (slots.every(slot=>setup?.profiles.find(p=>p.name===slot.name)?.solo===false)) {
        notices.add(dayMonth(row) + ' · A dupla mensal precisa de um acompanhante habilitado.')
        conflict = true
      }
    } else if (service === 'Reunião de encarregados' || service === 'Culto extra') {
      const base=standardSlots(row)
      if ((service === 'Culto extra' || rules.pairForMeeting) && base.length === 2 &&
        base.every(s => s.post === 'Pátio')) fill(row, pair)
      else if (row.slots.some(s => !s.name)) notices.add(dayMonth(row) + ' · Confirme os postos de ' + service + '.')
    }
  }
  if (conflict) notices.add('Confira a dupla mensal da R.J.M. e dos extras.')
  else if (!roster.reserve.trim()) roster.reserve = pair.join(' e ')
  return [...notices]
}
