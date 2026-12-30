import type { PanelTeam, Roster, ServiceRow } from '../types/draft.ts'
import type { RotationRules } from './autoRoster.ts'
import type { TeamSetup } from './teamSetup.ts'
import { RJM, serviceKey } from './services.ts'

type Member = { name: string; services: string[] }
export type ServiceAccess = { team: PanelTeam; custom: string[]; members: Member[]; inactive?: string[] }
type ServiceLinks = { roster: Roster; setup?: TeamSetup; protectedTypes?: string[] }
export type ServiceChange = { action:'rename'; name:string } | { action:'archive' } | { action:'restore' } | { action:'delete' }
type Choice = {service: string; selected: boolean; locked?: string}

const rehearsal = 'Ensaio local'
const combined = 'Ensaio local + culto'
const meeting = 'Reunião de encarregados'
const defaults = ['Culto', RJM, rehearsal, meeting, 'Mocidade', 'Culto extra']
const token = (value: string) => value.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const aliases = new Set([...defaults, 'Outro', 'Culto oficial', 'Ensaio', 'Encarregados', 'Reunião encarregados',
  'Reunião dos encarregados', 'Reunião de mocidade', 'Reunião mocidade', 'Reunião de Jovens e Menores',
  'RJM Reunião de Jovens e Menores', 'Reunião de Jovens e Menores RJM'].map(token))

export const activeCustom = (access: ServiceAccess) => access.custom.filter(name=>!access.inactive?.includes(name))
export const serviceCatalog = (access: ServiceAccess) => [...defaults, ...activeCustom(access)]
export const serviceTitle = (service: string) => service === 'Culto' ? 'Culto oficial' : service

export function isServiceInactive(access: Pick<ServiceAccess,'inactive'> | undefined, service: string) {
  return access?.inactive?.some(value=>token(value)===token(service)) ?? false
}

// Keep stored rules intact. Both the calendar preview and the generator use this projection.
export function activeSchedule(setup:TeamSetup, access?:ServiceAccess):TeamSetup {
  if (!access?.inactive?.length || !setup.schedule) return setup
  return {...setup,schedule:setup.schedule.filter(rule=>!isServiceInactive(access,rule.service))}
}

export function addServiceType(access: ServiceAccess, input: string): ServiceAccess {
  const value = input.trim().replace(/\s+/g,' ').normalize()
  const id = token(value)
  if (!id || value.length > 80 || /[+\p{C}\p{Zl}\p{Zp}]/u.test(input)) {
    throw Error('Use um nome de até 80 caracteres. Cadastre um serviço de cada vez.')
  }
  if (isServiceInactive(access,value)) throw Error('Esse tipo está arquivado. Reative-o em Tipos arquivados.')
  if (aliases.has(id) || /^ensaio(local)?e?culto(oficial)?$/.test(id) || access.custom.some(v => token(v) === id)) {
    throw Error('Esse tipo de serviço já existe. Selecione-o na lista.')
  }
  if (access.custom.length >= 48) throw Error('A equipe já tem 48 tipos adicionais.')
  return { ...access, custom: [...access.custom, value] }
}

export function serviceTypeUses(access:ServiceAccess, current:string, {roster,setup,protectedTypes}:ServiceLinks) {
  if (roster.team!==access.team || (setup && setup.team!==access.team)) throw Error('Confira a equipe selecionada.')
  const matches = (value:string)=>token(value)===token(current)
  const uses:string[]=[]
  if (access.members.some(m=>m.services.some(matches))) uses.push('habilitações')
  if (setup?.schedule?.some(rule=>matches(rule.service))) uses.push('recorrências')
  if (roster.blocks.some(block=>matches(block.service))) uses.push('indisponibilidades do mês')
  if (roster.rows.some(row=>matches(row.service))) uses.push('escala do mês')
  if (protectedTypes?.some(matches)) uses.push('registros da equipe')
  return uses
}

export function changeServiceType(access:ServiceAccess, current:string, change:ServiceChange, links:ServiceLinks):ServiceAccess {
  if (!access.custom.includes(current)) throw Error('Escolha um tipo criado na equipe.')
  const uses = serviceTypeUses(access,current,links)
  const inactive = (access.inactive ?? []).filter(s=>s!==current)
  if (change.action==='archive') return {...access,inactive:[...inactive,current]}
  if (change.action==='restore') return {...access,inactive}
  if (uses.length) throw Error('Tipo em uso em '+uses.join(', ')+'. Arquive para preservar os vínculos.')
  const remaining = {...access,custom:access.custom.filter(s=>s!==current),inactive}
  if (change.action==='delete') return remaining
  const updated = addServiceType(remaining,change.name)
  const value = updated.custom[updated.custom.length-1]
  if (serviceTypeUses(access,value,links).length) throw Error('O novo nome já está em uso na equipe.')
  return {...access,custom:access.custom.map(s=>s===current?value:s),
    inactive:access.inactive?.map(s=>s===current?value:s) ?? []}
}

export function setMemberServices(access: ServiceAccess, name: string, services: string[]): ServiceAccess {
  const catalog = serviceCatalog(access)
  if (!name.trim() || services.some(s => !catalog.includes(s))) throw Error('Confira o nome e os tipos de serviço.')
  // An archived grant must survive editing other checkboxes on the same profile.
  const prior = access.members.find(m=>m.name===name)?.services ?? []
  const kept = access.inactive?.filter(s=>prior.includes(s)) ?? []
  const next = { name, services: [...catalog.filter(s => services.includes(s)),...kept] }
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
  if (isServiceInactive(access,service)) return false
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
  if (isServiceInactive(access,row.service)) return 'Tipo de serviço arquivado. A escala salva foi mantida.'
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
