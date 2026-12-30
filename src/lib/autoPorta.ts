import type { Restriction, Roster, ServiceRow, Slot } from '../types/draft.ts'
import { isBlocked, serviceOrder } from './draft.ts'
import { RJM, serviceKey } from './services.ts'
import { allowsService, type ServiceAccess } from './serviceAccess.ts'
import { eligiblePost, type TeamSetup } from './teamSetup.ts'

export interface PortaRule {
  name: string
  weekdays: number[]
  principal: boolean
  lateral: boolean
  solo: boolean
  rjm: boolean
  rehearsal: boolean
  limit: number
}

const combined = 'Ensaio local + culto'
const support = 'Lateral (apoio)'
const weekday = (row: ServiceRow) => new Date(row.date + 'T00:00:00Z').getUTCDay()
const day = (row: ServiceRow) => row.date.slice(8) + '/' + row.date.slice(5, 7)
const flag = (row: ServiceRow) => 1 << (Number(row.date.slice(-2)) - 1)
const door = (post: string) => post === 'Principal' ? 1 : post === 'Lateral' ? -1 : 0
const limit = (p: PortaRule) => Number.isInteger(p.limit) ? Math.min(4, Math.max(0, p.limit)) : 0

function permitted(p: PortaRule, row: ServiceRow, post: string, blocks: Restriction[], access?: ServiceAccess, setup?:TeamSetup) {
  if (!eligiblePost(setup,p.name,row,post)) return false
  if (!allowsService(access, p.name, row.service) || isBlocked(row, { post, name: p.name }, blocks)) return false
  const key = serviceKey(row.service)
  if (setup && !['Principal','Lateral',support,RJM].includes(post)) return p.solo && (key!==RJM || p.rjm)
  // A coluna de domingo trata do culto da noite. A permissão para R.J.M. é própria.
  if (key === RJM) return post === RJM && p.rjm === true
  // In a dated service with explicit door posts, the owner can authorize
  // a new type for a member. Never create those dates or posts from a grant.
  const explicit = access?.members.find(m=>m.name===p.name)?.services.some(s=>serviceKey(s)===key)
  if ((!['Culto', 'Culto extra', combined].includes(key) && !explicit) || !p.weekdays.includes(weekday(row))) return false
  if (key === 'Ensaio local' && !p.rehearsal) return false
  if (post === support) return p.solo === false && p.lateral === true
  return p.solo === true && (post === 'Principal' ? p.principal === true : post === 'Lateral' && p.lateral === true)
}

/** Uma das titulares do bloco atende o ensaio. Não criar uma segunda designação. */
export function rehearsalOwner(row: ServiceRow, rules: PortaRule[], blocks: Restriction[], access?: ServiceAccess): string {
  if (serviceKey(row.service) !== combined) return ''
  for (const post of ['Principal', 'Lateral']) {
    const name = row.slots.find(s => s.post === post)?.name
    const p = rules.find(r => r.name === name)
    if (p?.rehearsal && allowsService(access, p.name, 'Ensaio local') && permitted(p, row, post, blocks, access)) return p.name
  }
  return ''
}

type Job = { row: ServiceRow; slot: Slot; choices: number[] }
type Count = { total: number; balance: number; dates: number; meetings: number }
type Plan = { counts: Count[]; chosen: number[]; cost: number; gaps: number }

function add(c: Count, row: ServiceRow, post: string): Count {
  return { total: c.total + 1, dates: c.dates | flag(row), balance: c.balance + door(post),
    meetings: c.meetings + Number(post === RJM) }
}

function prior(previous: Roster | undefined, p: PortaRule) {
  const rows = previous?.rows.filter(r => r.slots.some(s => s.name === p.name)) ?? []
  return {
    // Sem histórico confirmado, não atribuir carga anterior igual a zero.
    days: rows.length ? new Set(rows.map(r => r.date)).size : 2.5,
    meeting: rows.filter(r => serviceKey(r.service) === RJM).map(r => Number(r.date.slice(-2))).sort((a,b) => b-a)[0],
  }
}

/** Pesquisa limitada para manter o editor responsivo. Não grava nem modifica o histórico. */
export function fillPorta(roster: Roster, previous: Roster | undefined, rules: PortaRule[], access?: ServiceAccess, setup?:TeamSetup): string[] {
  if (roster.team !== 'porta') return ['Confira a equipe das Irmãs da Porta.']
  const warn = new Set<string>()
  const members = rules.filter(p => roster.people.includes(p.name) && rules.filter(r => r.name === p.name).length === 1)
  if (roster.people.some(n => !members.some(p => p.name === n))) warn.add('Confira as habilitações de quem está sem regra única.')
  if (previous?.team !== 'porta') previous = undefined
  if (!previous) warn.add('Confira os rodízios de R.J.M. e ensaio sem o histórico anterior.')
  const history = members.map(p => prior(previous, p))
  // As permissões atuais não devem apagar o histórico do ensaio anterior.
  const lastRehearsal = new Set(previous?.rows.map(row => rehearsalOwner(row, members, previous.blocks)))
  const rehearsalEligible = members.map(p => p.rehearsal && allowsService(access, p.name, 'Ensaio local'))
  const jobs: Job[] = []
  const counts = members.map<Count>(() => ({ total: 0, balance: 0, meetings: 0, dates: 0 }))
  const rows = [...roster.rows].sort(serviceOrder)
  for (const row of rows) {
    for (const slot of row.slots) {
      if (slot.name) {
        const i = members.findIndex(p => p.name === slot.name)
        if (i < 0) { warn.add(day(row) + ' · Confira a habilitação de ' + slot.name + '.'); continue }
        counts[i] = add(counts[i], row, slot.post)
        if (counts[i].total > limit(members[i])) warn.add(slot.name + ' ultrapassa o limite mensal.')
        if (!allowsService(access, slot.name, row.service)) {
          warn.add(day(row) + ' · ' + slot.name + ' sem habilitação para ' + row.service + '.')
        } else if (!permitted(members[i], row, slot.post, roster.blocks, access,setup)) warn.add(day(row) + ' · Confira ' + slot.post + ' de ' + slot.name + '.')
      } else if (slot.post !== support) {
        jobs.push({ row, slot, choices: members.map((_,i) => i).filter(i => permitted(members[i], row, slot.post, roster.blocks, access,setup)) })
      }
    }
  }

  // Resolver os domingos especiais juntos, preservando alternativas para as demais datas.
  const priority = (j: Job) => serviceKey(j.row.service) === combined ? 0 : j.slot.post === RJM ? 1 : 2
  jobs.sort((a,b) => priority(a)-priority(b) ||
    (priority(a) === 2 ? a.choices.length-b.choices.length : 0) ||
    serviceOrder(a.row,b.row) || door(b.slot.post)-door(a.slot.post))

  let plans: Plan[] = [{ counts, chosen: [], cost: 0, gaps: 0 }]
  for (const [j, {row, slot, choices}] of jobs.entries()) {
    const next: Plan[] = []
    const meeting = slot.post === RJM
    const rehearsal = serviceKey(row.service) === combined
    const pinned = rehearsal && rehearsalOwner(row, members, roster.blocks, access)
    const firstJob = rehearsal ? jobs.findIndex(k => k.row === row) : -1
    for (const plan of plans) {
      let possible = false
      for (const i of choices) {
        const p = members[i], c = plan.counts[i], h = history[i]
        if (c.total >= limit(p) || (c.dates & flag(row))) continue
        const updated = add(c, row, slot.post)
        // Custos marginais: equilibrar cargas, alternar dias e inverter as portas.
        let cost = plan.cost + 200*c.total + 32*h.days
        if (p.principal && p.lateral) cost += 12*(updated.balance ** 2 - c.balance ** 2)
        if (meeting) {
          cost += c.meetings * 5000
          if (h.meeting) cost += 1500 + (31 - Number(row.date.slice(-2))) * 3 + h.meeting
        }
        if (rehearsal && !pinned && rehearsalEligible[i] &&
            (firstJob === j || !rehearsalEligible[plan.chosen[firstJob]])) {
          cost -= lastRehearsal.has(p.name) ? 5000 : 6500
        }
        const state = plan.counts.slice()
        state[i] = updated
        next.push({ counts: state, cost, gaps: plan.gaps, chosen: [...plan.chosen, i] })
        possible = true
      }
      if (!possible) next.push({ ...plan, gaps: plan.gaps + 1, chosen: [...plan.chosen, -1] })
    }
    next.sort((a,b) => a.gaps-b.gaps || a.cost-b.cost)
    plans = next.slice(0, 128)
  }
  const best = plans[0]
  jobs.forEach(({row, slot}, i) => {
    const p = members[best.chosen[i]]
    if (p) slot.name = p.name
    else warn.add(day(row) + ' · ' + slot.post + ' sem cobertura. Confira habilitações, limites e indisponibilidades.')
  })

  // Só há apoio na mesma lateral de uma titular disponível. Contar a acompanhante
  // na carga do mês, sem exigir que ela cubra uma das portas sozinha.
  const eligible = members.filter(p => limit(p) > 0).length
  const target = Math.ceil(best.counts.reduce((sum,c) => sum+c.total, 0) / Math.max(1,eligible))
  const lateral = rows.filter(r => r.slots.some(s => s.post === 'Lateral' && s.name &&
    members.some(p => p.name === s.name && permitted(p,r,s.post,roster.blocks,access,setup))))
  for (const [i,p] of members.entries()) {
    if (p.solo !== false || !p.lateral) continue
    const options = lateral.filter(r => !r.slots.some(s => s.post === support && s.name) && permitted(p,r,support,roster.blocks,access,setup))
    options.sort((a,b) => Number(b.slots.some(s => s.post === support)) - Number(a.slots.some(s => s.post === support)))
    for (const row of options) {
      const c = best.counts[i]
      if (c.total >= Math.min(limit(p),target) || (c.dates & flag(row))) continue
      const slot = row.slots.find(s => s.post === support)
      if (slot) slot.name = p.name
      else row.slots.push({ post: support, name: p.name })
      best.counts[i] = add(c,row,support)
    }
    if (!best.counts[i].total && limit(p)) warn.add('Confira uma data com acompanhante para ' + p.name + '.')
  }
  for (const row of rows) {
    if (row.slots.some(s => s.post === support) && !lateral.includes(row)) warn.add(day(row) + ' · Apoio sem titular habilitada na lateral.')
    if (serviceKey(row.service) === combined && !rehearsalOwner(row, members, roster.blocks, access))
      warn.add(day(row) + ' · Confirme uma titular habilitada para o ensaio.')
  }
  return [...warn]
}
