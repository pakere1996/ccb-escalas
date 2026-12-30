import type { Roster } from '../types/draft.ts'
import type { RotationRules } from './autoRoster.ts'
import { newQualifications, serviceCatalog, serviceChoices, setMemberServices, type ServiceAccess } from './serviceAccess.ts'

export const allowedCount=(n:number)=>n===0?'Escolher integrantes':n===1?'1 habilitado':n+' habilitados'

export function servicePeople(access: ServiceAccess, rules: RotationRules, roster: Roster, service: string) {
  if (access.team !== roster.team) throw Error('Confira a equipe selecionada.')
  if (!serviceCatalog(access).includes(service)) return []
  return roster.people.map(name => {
    const choices = serviceChoices(roster.team, name, rules, access)
    const choice = choices.find(item => item.service === service)!
    return { name, selected: choice.selected, locked: choice.locked }
  })
}

export function selectedPeople(access: ServiceAccess, rules: RotationRules, roster: Roster, service: string): string[] {
  return servicePeople(access, rules, roster, service).filter(person => person.selected).map(person => person.name)
}

// Check only new grants for this type. A stored grant on a temporarily locked
// profile must neither disappear nor trigger a confirmation for another type.
export function specialGrants(access: ServiceAccess, rules: RotationRules, service: string, selected: string[]) {
  const members = selected.map(name => ({ name, services: [service] }))
  return newQualifications(access, { ...access, members }, rules)
}

export function applyPeople(access: ServiceAccess, rules: RotationRules, roster: Roster, service: string,
  selected: string[], confirm: boolean): ServiceAccess {
  const people = servicePeople(access, rules, roster, service)
  const names = new Set(selected)
  if (selected.some(name => !people.some(p => p.name === name && !p.locked))) {
    throw Error('Confira os integrantes habilitados para este serviço.')
  }
  const changed = people.filter(p => !p.locked && names.has(p.name) !== p.selected)
  if (!changed.length) return access
  if (!confirm && specialGrants(access, rules, service, selected).length) {
    throw Error('Confirme as novas habilitações em Quem pode atender.')
  }
  let next = access
  for (const { name } of changed) {
    const saved = access.members.find(m => m.name === name)
    const rest = serviceChoices(roster.team, name, rules, access)
      .filter(c => c.service !== service && (saved ? saved.services.includes(c.service) : c.selected))
      .map(c => c.service)
    next = setMemberServices(next, name, names.has(name) ? [...rest, service] : rest)
  }
  return next
}
