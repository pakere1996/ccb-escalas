import type { PorteirosRules } from './autoPorteiros.ts'
import { addMonth, isDate } from './calendar.ts'

export const gateDays = [0, 1, 4] as const
export type GateDay = typeof gateDays[number]
export type GateSection = GateDay | 'pairs'
export const gateLabels = { 0:'Domingo', 1:'Segunda-feira', 4:'Quinta-feira', pairs:'Duplas mensais' } as const

// Match the resolver in fillPorteiros. Never guess between similar names.
const key = (name:string) => name.trim().toLocaleLowerCase('pt-BR').normalize('NFD')
  .replace(/\p{M}/gu,'').replace(/\s+/g,' ')

function nameIndex(people:string[]) {
  const index = new Map<string,string>()
  for (const name of people) {
    const id = key(name)
    index.set(id, index.has(id) ? '' : name)
  }
  return index
}

export function gateDraft(month:string, people:string[], source?:PorteirosRules):PorteirosRules {
  const names = nameIndex(people)
  const resolve = (name:string) => names.get(key(name)) || ''
  const cycle = (d:GateDay) => {
    const old = source?.cycles?.[d]
    const order = old?.order?.length ? old.order.map(resolve) : ['', '', '', '']
    return {
      order, last:old?.last ?? 0,
      ...(d === 1 ? {} : { fixed:resolve(old?.fixed ?? '') }),
    }
  }
  return {
    month:source?.month || addMonth(month + '-01',-1).slice(0,7),
    cycles:{ 0:cycle(0), 1:cycle(1), 4:cycle(4) },
    pairs:source?.pairs?.length ? source.pairs.map(p => p.map(resolve)) : [['','']],
    lastPair:source?.lastPair ?? 0,
    pairForMeeting:source?.pairForMeeting ?? false,
  }
}

const validLast = (number:number, size:number) => Number.isInteger(number) && number >= 1 && number <= size

export function gateIssues(rules:PorteirosRules, people:string[]) {
  const issues:Partial<Record<GateSection | 'month',string>> = {}
  const names = nameIndex(people)
  const known = (name:string) => !!name && names.get(key(name)) === name
  if (!isDate(rules.month + '-01') || rules.month === '9999-12') issues.month = 'Escolha um mês de referência válido.'
  const patio = rules.cycles[0].fixed
  for (const day of gateDays) {
    const {order,last,fixed} = rules.cycles[day]
    if (order.length < 4 || order.length > 128) issues[day] = 'Escolha de 4 a 128 pessoas para a ordem.'
    else if (!order.every(known)) issues[day] = 'Preencha as posições com nomes distintos do cadastro.'
    else if (new Set(order).size !== order.length) issues[day] = 'Há um nome repetido na ordem deste dia.'
    else if (day !== 1 && !known(fixed ?? '')) issues[day] = 'Escolha o reforço do pátio.'
    else if (day === 1 && fixed !== undefined) issues[day] = 'A segunda-feira não tem reforço fixo.'
    else if (patio && order.includes(patio)) issues[day] = 'O reforço de domingo só atende no pátio e fica fora de todas as ordens.'
    else if (fixed && order.includes(fixed)) issues[day] = 'O reforço não pode entrar na ordem do mesmo dia.'
    else if (!validLast(last, order.length)) issues[day] = 'Informe quem ficou na Central no último culto deste dia.'
  }
  const { pairs, lastPair } = rules
  if (!pairs.length || pairs.length > 128) issues.pairs = 'Cadastre de 1 a 128 duplas.'
  else if (pairs.some(p => p.length !== 2 || !p.every(known) || p[0] === p[1])) {
    issues.pairs = 'Escolha dois nomes diferentes do cadastro em cada dupla.'
  } else if (!validLast(lastPair,pairs.length)) issues.pairs = 'Informe a última dupla do mês de referência.'
  return issues
}

// Keep the pointer attached to the same person/pair on reorder. When that
// entry is removed the user must explicitly choose its replacement.
export function changeOrder<T>(items:T[], last:number, at:number, move:-1|0|1) {
  const order = items.slice()
  const next = at + move
  if (at < 0 || at >= order.length || next < 0 || next >= order.length) return { order,last }
  if (move === 0) {
    order.splice(at,1)
    return { order,last:last === at+1 ? 0 : last > at+1 ? last-1 : last }
  }
  order[at] = items[next]
  order[next] = items[at]
  return { order,last:last === at+1 ? next+1 : last === next+1 ? at+1 : last }
}
