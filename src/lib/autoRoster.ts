import { fillPorta, type PortaRule } from './autoPorta.ts'
import { fillSound, type SoundRule } from './autoSom.ts'
import { fillPorteiros, type PorteirosRules } from './autoPorteiros.ts'
import { isBlocked, meeting, regularServices, rehearsal, serviceOrder } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import { organOptions, type Roster, type ServiceRow } from '../types/draft.ts'
import { configuredCalendar } from './fixedSchedule.ts'
import { atLimit, eligiblePost, rosterWithProfiles, rulesWithProfiles, setupWarnings, type TeamSetup } from './teamSetup.ts'

export type RotationRules = { som: SoundRule[]; porta: PortaRule[]; porteiros: PorteirosRules }
export type Proposal = { roster: Roster; warnings: string[]; added: number; assigned: number; vacancies: number }

const samePosts=(a:ServiceRow,b:ServiceRow)=>a.slots.length===b.slots.length &&
  a.slots.every((s,i)=>s.post===b.slots[i].post)

// Older agendas use random IDs. Offer replacement only for empty rows that
// still match the standard template, leaving edited dates, extras and names alone.
export function emptyStandardRows(roster:Roster) {
  const templates=regularServices(roster.team,roster.month,roster.organServices)
  return roster.rows.filter(row=>!row.id.startsWith('fixed-') &&
    row.slots.length && row.slots.every(s=>!s.name) &&
    templates.some(t=>t.date===row.date && t.service===row.service && t.time===row.time && samePosts(row,t)))
}

function completeCalendar(roster: Roster, warnings: string[], setup?:TeamSetup) {
  const { rows, team, month } = roster
  if(setup?.schedule) {
    const events=configuredCalendar(roster,setup)
    for(const event of events) {
      const known=rows.find(r=>r.id===event.id)
      if(known){
        if(known.date!==event.date || known.service!==event.service || known.time!==event.time ||
          !samePosts(known,event)) {
          warnings.push('Dia '+known.date.slice(-2)+' · O serviço salvo difere da regra atual e foi mantido.')
        }
        continue
      }
      const same=rows.find(r=>r.date===event.date && r.service===event.service && r.time===event.time)
      if(same){
        if(!samePosts(same,event))warnings.push('Dia '+same.date.slice(-2)+' · Os postos de '+same.service+' diferem da regra atual. Os postos salvos foram mantidos.')
        continue
      }
      if(rows.some(r=>r.date===event.date && r.service===event.service && r.time!==event.time &&
        !events.some(e=>e.date===r.date && e.time===r.time && e.service===r.service))){
        warnings.push('Dia '+event.date.slice(-2)+' · Confira os dois horários de '+event.service+'. Há um serviço salvo fora da regra atual.')
      }
      // A legacy calendar can already contain the evening worship on rehearsal day.
      const worship=event.service===rehearsal && rows.find(r=>r.date===event.date && r.service==='Culto' &&
        event.time.endsWith(' / '+r.time))
      if(worship){
        if(worship.slots.every(s=>!s.name))Object.assign(worship,event)
        else warnings.push('Dia '+event.date.slice(-2)+' · Culto já preenchido. Confira o ensaio antes de alterar o bloco.')
        continue
      }
      if(event.service==='Culto' && rows.some(r=>r.date===event.date && r.service===rehearsal && r.time.endsWith(' / '+event.time)))continue
      rows.push(event)
    }
    rows.sort(serviceOrder)
    return
  }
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

function fillOrganists(roster: Roster, previous?: Roster, access?: ServiceAccess,setup?:TeamSetup) {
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
    const fill = roster.organServices?.includes(service) || extra || setup?.schedule?.some(r=>r.active && serviceKey(r.service)===service)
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
        if(!eligiblePost(setup,name,row,slot.post)||atLimit(setup,name,roster))continue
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
  access?: ServiceAccess,setup?:TeamSetup): Proposal {
  if (access && access.team !== input.team) throw Error('As habilitações de serviço pertencem a outra equipe.')
  if(setup && setup.team!==input.team)throw Error('A configuração pertence a outra equipe.')
  if(setup && rules)rules=rulesWithProfiles(rules,setup)
  const roster=structuredClone(setup?rosterWithProfiles(input,setup):input)
  if (input.team !== 'organistas' && (!rules || input.month <= rules.porteiros.month)) {
    throw Error('Confira as regras de rodízio. A geração começa no mês seguinte à referência de janeiro de 2027.')
  }
  if (input.team === 'organistas' && (!roster.people.length || (!input.organServices?.length && !setup?.schedule?.some(r=>r.active)))) {
    throw Error('Abra Equipe e informe as organistas e os serviços que elas atendem.')
  }
  const warnings: string[] = []
  if (!previous?.rows.length) warnings.push('Sem escala do mês anterior. Confira a continuidade do rodízio.')
  if (addCalendar) completeCalendar(roster,warnings,setup)
  if (roster.rows.length>512 || roster.rows.some(r=>r.slots.length>64))throw Error('Confira a quantidade de serviços e postos do mês.')
  roster.generated = true
  if (roster.team === 'organistas') warnings.push(...fillOrganists(roster,previous,access,setup))
  else if (rules && roster.team === 'porta') {
    warnings.push(...fillPorta(roster,previous,rules.porta,access,setup))
    const recent = previous?.rows.filter(r => r.service === RJM).flatMap(r => r.slots.map(s => s.name)) ?? []
    for (const row of roster.rows) {
      if (row.service === RJM && row.slots.some(s => s.name && recent.includes(s.name))) {
        warnings.push('Dia ' + row.date.slice(-2) + ' · Uma irmã também atendeu a R.J.M. no mês anterior. Confira o rodízio.')
      }
    }
  }
  else if (rules && roster.team === 'som') warnings.push(...fillSound(roster,previous,rules.som,access,setup))
  else if (rules) warnings.push(...fillPorteiros(roster,previous,rules.porteiros,access,setup))
  if(setup) {
    for(const row of roster.rows) {
      // A generated dependent assignment is provisional until it has a companion.
      for(const slot of row.slots) {
        if(!slot.name || !setup.profiles.some(m=>m.name===slot.name && !m.solo))continue
        const ok=row.slots.some(other=>other.name && other.name!==slot.name &&
          setup.profiles.find(m=>m.name===other.name)?.solo!==false &&
          (setup.team!=='porta'||slot.post!=='Lateral (apoio)'||other.post==='Lateral'))
        if(!ok && !input.rows.some(r=>r.id===row.id && r.slots.some(s=>s.name===slot.name))) {
          warnings.push('Dia '+row.date.slice(-2)+' · Falta acompanhante em '+slot.post+'.')
          slot.name=''
        }
      }
      for (const issue of setupWarnings(setup,roster,row))warnings.push('Dia '+row.date.slice(-2)+' · '+issue)
    }
  }
  const slots = roster.rows.flatMap(r => r.slots)
  const before = input.rows.flatMap(r => r.slots).filter(s => s.name).length
  const vacancies = slots.filter(s => !s.name).length
  return { roster, warnings: [...new Set(warnings)], vacancies,
    added: roster.rows.length-input.rows.length, assigned: slots.length-vacancies-before }
}
