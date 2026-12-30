import { isDate } from './calendar.ts'
import { datesForRule } from './dyad.ts'
import { meeting, newService, regularServices, rehearsal, serviceOrder, sundayMeeting } from './draft.ts'
import { RJM, RJM_TIME, serviceKey } from './services.ts'
import { activePosts, postKey, type FixedRule, type TeamSetup } from './teamSetup.ts'
import type { Roster, ServiceRow } from '../types/draft.ts'

export function fixedRule(id: string, service: string, weekday: number, time: string, ordinal = 0): FixedRule {
  return { id, service, weekday, time, ordinal, active: true, interval: 1, start: '', end: '', excluded: [], posts: [] }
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
      const row = service === RJM ? sundayMeeting(team,date) : newService(team,date,service === 'Culto extra' || service === meeting)
      row.id = 'fixed-' + rule.id + '-' + date
      row.service = service
      row.time = rule.time
      if (rule.posts.length) {
        row.slots = rule.posts.flatMap(p => Array.from({length:p.count}, () => ({post:posts.get(p.postId)!, name:''})))
      } else if (team === 'porteiros' && service === 'Mocidade') {
        row.slots = row.slots.slice(0,4)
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
