import type { PanelTeam, ServiceRow } from '../types/draft.ts'
import type { RotationRules } from './autoRoster.ts'
import { RJM, serviceKey } from './services.ts'

type Member = { name: string; services: string[] }
export type ServiceAccess = { team: PanelTeam; custom: string[]; members: Member[] }
type Choice = {service: string; selected: boolean; locked?: string}

const rehearsal = 'Ensaio local'
const combined = 'Ensaio local + culto'
const meeting = 'Reunião de encarregados'
const defaults = ['Culto', RJM, rehearsal, meeting, 'Mocidade', 'Culto extra']
const token = (value: string) => value.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const aliases = new Set([...defaults, 'Outro', 'Culto oficial', 'Ensaio', 'Encarregados', 'Reunião encarregados',
  'Reunião dos encarregados', 'Reunião de mocidade', 'Reunião mocidade', 'Reunião de Jovens e Menores',
  'RJM Reunião de Jovens e Menores', 'Reunião de Jovens e Menores RJM'].map(token))

export const serviceCatalog = (access: ServiceAccess) => [...defaults, ...access.custom]
export const serviceTitle = (service: string) => service === 'Culto' ? 'Culto oficial' : service

export function addServiceType(access: ServiceAccess, input: string): ServiceAccess {
  const value = input.trim().replace(/\s+/g,' ').normalize()
  const id = token(value)
  if (!id || value.length > 80 || /[+\p{C}\p{Zl}\p{Zp}]/u.test(input)) {
    throw Error('Use um nome de até 80 caracteres. Cadastre um serviço de cada vez.')
  }
  if (aliases.has(id) || /^ensaio(local)?e?culto(oficial)?$/.test(id) || access.custom.some(v => token(v) === id)) {
    throw Error('Esse tipo de serviço já existe. Selecione-o na lista.')
  }
  if (access.custom.length >= 48) throw Error('A equipe já tem 48 tipos adicionais.')
  return { ...access, custom: [...access.custom, value] }
}

export function setMemberServices(access: ServiceAccess, name: string, services: string[]): ServiceAccess {
  const catalog = serviceCatalog(access)
  if (!name.trim() || services.some(s => !catalog.includes(s))) throw Error('Confira o nome e os tipos de serviço.')
  const next = { name, services: catalog.filter(s => services.includes(s)) }
  return { ...access, members: [...access.members.filter(m => m.name !== name), next] }
}

// Existing team qualifications seed the checklist. Records with [] intentionally
// opt out of every type. Unregistered custom types never grant access by default.
export function serviceChoices(team: PanelTeam, name: string, rules: RotationRules | undefined, access: ServiceAccess): Choice[] {
  if (team !== access.team) throw Error('Confira a equipe selecionada.')
  const saved = access.members.find(m => m.name === name)
  const sound = team === 'som' ? rules?.som.find(p => p.name === name) : undefined
  const door = team === 'porta' ? rules?.porta.find(p => p.name === name) : undefined
  return serviceCatalog(access).map(service => {
    let initial = defaults.includes(service)
    let locked: string | undefined
    if (service === RJM && (team === 'som' || team === 'porta')) {
      initial = !!(sound?.rjm || door?.rjm)
      if (!sound && !door) locked = 'Falta o cadastro de rodízio.'
    }
    if (team === 'porta' && service === rehearsal) {
      initial = !!door?.rehearsal
      if (!door) locked = 'Falta o cadastro de rodízio.'
    }
    if (team === 'porta' && (service === meeting || service === 'Mocidade')) initial = false
    if (team === 'organistas' && (service === 'Culto extra' || service === 'Mocidade')) initial = false
    return { service, selected: !locked && (saved ? saved.services.includes(service) : initial), locked }
  })
}

// Only materialize defaults for the currently open roster, never save them as
// overrides. Absence of one team member this month cannot remove their settings.
export function effectiveServices(access: ServiceAccess, people: string[], rules?: RotationRules): ServiceAccess {
  return { ...access, members: people.map(name => ({
    name, services: serviceChoices(access.team, name, rules, access).filter(c => c.selected).map(c => c.service),
  })) }
}

export function allowsService(access: ServiceAccess | undefined, name: string, service: string): boolean {
  if (!access) return true
  const key = serviceKey(service)
  const selected = access.members.find(m => m.name === name)?.services
  const includes = (s: string) => (selected ?? defaults).includes(s)
  if (key === combined) return includes('Culto') && (access.team === 'porta' || includes(rehearsal))
  if (defaults.includes(key)) return includes(key)
  const custom = access.custom.find(c => serviceKey(c) === key)
  return !!custom && includes(custom)
}

export function selectedRules(rules: RotationRules, access: ServiceAccess): RotationRules {
  function enabled(name: string, s: string, original: boolean) {
    return access.members.find(m => m.name === name)?.services.includes(s) ?? original
  }
  if (access.team === 'som') return { ...rules, som: rules.som.map(p => ({
    ...p, rjm: enabled(p.name, RJM, p.rjm),
  })) }
  if (access.team === 'porta') return { ...rules, porta: rules.porta.map(p => ({
    ...p, rjm: enabled(p.name, RJM, p.rjm), rehearsal: enabled(p.name, rehearsal, p.rehearsal),
  })) }
  return rules
}

export function newQualifications(before: ServiceAccess, next: ServiceAccess, rules?: RotationRules) {
  if (before.team !== next.team) throw Error('Confira a equipe selecionada.')
  if (!rules || (next.team !== 'porta' && next.team !== 'som')) return []
  const grants: string[] = []
  for (const m of next.members) {
    const prior = serviceChoices(next.team, m.name, rules, before)
    for (const service of next.team === 'som' ? [RJM] : [RJM, rehearsal]) {
      if (m.services.includes(service) && !prior.some(p => p.service === service && p.selected)) {
        grants.push(m.name + ' · ' + service)
      }
    }
  }
  return grants
}

export function serviceWarning(row: ServiceRow, access?: ServiceAccess) {
  const names = row.slots.filter(s => s.name && !allowsService(access, s.name, row.service)).map(s => s.name)
  return names.length ? 'Sem habilitação para este serviço — ' + [...new Set(names)].join(', ') + '.' : ''
}

export function reserveEligible(access: ServiceAccess, name: string) {
  return allowsService(access, name, 'Culto extra') && (access.team !== 'porteiros' || allowsService(access, name, RJM))
}

export function reserveWarning(reserve: string, access?: ServiceAccess) {
  if (!reserve.trim() || !access || !['som','porteiros'].includes(access.team)) return ''
  const pair = access.team === 'porteiros'
  const names = pair ? reserve.trim().split(/\s+e\s+/i) : [reserve.trim()]
  if (names.length !== (pair ? 2 : 1) || new Set(names).size !== names.length ||
      names.some(n => !access.members.some(m => m.name === n) || !reserveEligible(access, n))) {
    return pair ? 'Confira a habilitação da dupla para R.J.M. e culto extra.' : 'Confira a habilitação para culto extra.'
  }
  return ''
}
