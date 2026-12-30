import { fillPorta, type PortaRule } from './autoPorta.ts'
import { fillSound, type SoundRule } from './autoSom.ts'
import { fillPorteiros, type PorteirosRules } from './autoPorteiros.ts'
import { isBlocked, meeting, regularServices, rehearsal, serviceOrder } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import { organOptions, type Roster } from '../types/draft.ts'

export type RotationRules = { som: SoundRule[]; porta: PortaRule[]; porteiros: PorteirosRules }
export type Proposal = { roster: Roster; warnings: string[]; added: number; assigned: number; vacancies: number }

function completeCalendar(roster: Roster, warnings: string[]) {
  const { rows, team, month } = roster
  for (const regular of regularServices(team, month, roster.organServices)) {
    const { date, service } = regular
    const sameDay = rows.filter(r => r.date === date)
    if (sameDay.some(r => r.service === service)) continue
    if (service === meeting && rows.some(r => r.service === meeting)) continue
    if (service === 'Culto' && sameDay.some(r => r.service === rehearsal)) continue
    if (service === rehearsal) {
      const worship = sameDay.find(r => r.service === 'Culto')
      const hasRehearsal = rows.some(r => r.service === rehearsal || r.service === 'Ensaio local')
      if (worship) {
        if (!hasRehearsal && worship.time === '19:30') {
          worship.service = rehearsal
          worship.time = regular.time
        } else if (!hasRehearsal) warnings.push('Confira o ensaio das 17h. O culto desse domingo tem horário personalizado.')
        continue
      }
      if (hasRehearsal) { regular.service = 'Culto'; regular.time = '19:30' }
    }
    if (rows.some(r => r.id === regular.id)) continue
    rows.push(regular)
  }
  rows.sort(serviceOrder)
}

function fillOrganists(roster: Roster, previous?: Roster, access?: ServiceAccess) {
  const warnings: string[] = []
  const last = new Map<string,string>()
  const remember = (r: Roster) => {
    for (const row of r.rows.slice().sort(serviceOrder)) {
      const name = row.slots.find(s => s.name)?.name
      if (name) last.set(serviceKey(row.service),name)
    }
  }
  if (previous?.team === 'organistas') remember(previous)
  const people = roster.people
  for (const row of roster.rows) {
    const service = serviceKey(row.service)
    // Um serviço extra pode ter sido informado manualmente, sem regra de calendário.
    const extra = access && !organOptions.includes(service) && service !== rehearsal
    const fill = roster.organServices?.includes(service) || extra
    let index = people.indexOf(last.get(service) || '')
    for (const slot of row.slots) {
      if (slot.name && !allowsService(access,slot.name,service)) {
        warnings.push('Dia ' + row.date.slice(-2) + ' · ' + slot.name + ' sem habilitação para ' + service + '.')
      }
      if (!fill) continue
      if (slot.name) { index = people.indexOf(slot.name); last.set(service,slot.name); continue }
      for (let i=1; i<=people.length; i++) {
        const pos = (i + index) % people.length
        const name = people[pos]
        if (!allowsService(access,name,service)) continue
        if (isBlocked(row,{...slot,name},roster.blocks) || roster.rows.some(r =>
          r.date === row.date && r.time === row.time && r.slots.some(s => s.name === name))) continue
        slot.name = name
        last.set(service,name)
        index = pos
        break
      }
      if (!slot.name) warnings.push('Dia ' + row.date.slice(-2) + ' · Nenhuma organista disponível nesse horário.')
    }
  }
  return warnings
}

export function propose(input: Roster, previous: Roster | undefined, rules?: RotationRules, addCalendar = !input.generated,
  access?: ServiceAccess): Proposal {
  if (access && access.team !== input.team) throw Error('As habilitações de serviço pertencem a outra equipe.')
  if (input.team !== 'organistas' && (!rules || input.month <= rules.porteiros.month)) {
    throw Error('Confira as regras de rodízio. A geração começa no mês seguinte à referência de janeiro de 2027.')
  }
  if (input.team === 'organistas' && (!input.people.length || !input.organServices?.length)) {
    throw Error('Abra Equipe e informe as organistas e os serviços que elas atendem.')
  }
  const roster = structuredClone(input)
  const warnings: string[] = []
  if (!previous?.rows.length) warnings.push('Sem escala do mês anterior. Confira a continuidade do rodízio.')
  if (addCalendar) completeCalendar(roster,warnings)
  roster.generated = true
  if (roster.team === 'organistas') warnings.push(...fillOrganists(roster,previous,access))
  else if (rules && roster.team === 'porta') {
    warnings.push(...fillPorta(roster,previous,rules.porta,access))
    const recent = previous?.rows.filter(r => r.service === RJM).flatMap(r => r.slots.map(s => s.name)) ?? []
    for (const row of roster.rows) {
      if (row.service === RJM && row.slots.some(s => s.name && recent.includes(s.name))) {
        warnings.push('Dia ' + row.date.slice(-2) + ' · Uma irmã também atendeu a R.J.M. no mês anterior. Confira o rodízio.')
      }
    }
  }
  else if (rules && roster.team === 'som') warnings.push(...fillSound(roster,previous,rules.som,access))
  else if (rules) warnings.push(...fillPorteiros(roster,previous,rules.porteiros,access))
  const slots = roster.rows.flatMap(r => r.slots)
  const before = input.rows.flatMap(r => r.slots).filter(s => s.name).length
  const vacancies = slots.filter(s => !s.name).length
  return { roster, warnings: [...new Set(warnings)], vacancies,
    added: roster.rows.length-input.rows.length, assigned: slots.length-vacancies-before }
}
