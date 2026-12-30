import { services, shifts, type Assignment } from '../types/model.ts'

// Preserve the values used by the reference format and the exchange API.
export const RJM = 'R.J.M.'
export const RJM_NAME = 'Reunião de Jovens e Menores'
export const RJM_TIME = '10:00'
export const RJM_DESCRIPTION = RJM_NAME + ' aos domingos às 10h, no horário de Goiânia.'

const token = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '')
  .toLocaleLowerCase('pt-BR').replace(/[.()\s]/g, '')

const aliases = new Map(services.map(s => [token(s), s]))
for (const label of [RJM_NAME, RJM_NAME + RJM, RJM + RJM_NAME]) aliases.set(token(label), RJM)
aliases.set('reuniaoencarregados', 'Reunião de encarregados')
aliases.set('reuniaodosencarregados', 'Reunião de encarregados')
aliases.set('encarregados', 'Reunião de encarregados')
aliases.set('ensaio', 'Ensaio local')
aliases.set('reuniaodemocidade', 'Mocidade')
aliases.set('reuniaomocidade', 'Mocidade')
aliases.set('ensaiolocaleculto', 'Ensaio local + culto')
aliases.set('cultooficial', 'Culto')

export function serviceKey(value: string): string {
  const clean = value.trim().replace(/\s+/g, ' ')
  if (/^ensaio(?: local)?\s*[+/]\s*culto(?: oficial)?$/i.test(clean)) return 'Ensaio local + culto'
  const known = aliases.get(token(clean))
  if (known) return known
  const lower = clean.toLocaleLowerCase('pt-BR').replace(/\b(ccb|rma|rmg)\b/g, value=>value.toUpperCase())
  if (/^rm[ag] - /i.test(lower)) return lower.slice(0,6)+lower.slice(6,7).toUpperCase()+lower.slice(7)
  if (lower==='santa ceia') return 'Santa Ceia'
  return lower.slice(0, 1).toLocaleUpperCase('pt-BR') + lower.slice(1)
}

export function serviceLabel(value: string): string {
  return serviceKey(value)
}

export function isSunday(date: string) {
  return new Date(date + 'T00:00:00Z').getUTCDay() === 0
}

type Scheduled = Pick<Assignment, 'date' | 'service' | 'shift'>

// Older snapshots used "all" for an unknown time. Preserve explicit exceptions.
export function assignmentShift(row: Scheduled) {
  return row.shift === 'all' && isSunday(row.date) && serviceKey(row.service) === RJM ? 'morning' : row.shift
}

export function assignmentLabel(row: Scheduled & { post?: string }) {
  const shift = assignmentShift(row)
  const regular = serviceKey(row.service) === RJM && isSunday(row.date) && shift === 'morning'
  const post = row.post && serviceKey(row.post) !== serviceKey(row.service) ? row.post : ''
  return [serviceLabel(row.service), post, regular ? RJM_TIME : shift === 'all' ? 'Turno a conferir' : shifts[shift]]
    .filter(Boolean).join(' · ')
}
