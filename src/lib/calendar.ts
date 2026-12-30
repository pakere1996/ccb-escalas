import { assignmentShift, serviceKey } from './services.ts'
import type { Assignment, Block } from '../types/model.ts'

const localCalendar = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function today(now = new Date()): string {
  const parts = Object.fromEntries(localCalendar.formatToParts(now).map(p => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

// As datas civis já pertencem ao calendário de Goiânia. Usar UTC apenas
// para fazer contas com dias inteiros sem depender do fuso do aparelho.
function civilDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`)
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = civilDate(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isMonth(value: string): boolean {
  return isDate(value) && value.endsWith('-01')
}

export function addMonth(month: string, delta: number): string {
  if (!isMonth(month) || !Number.isInteger(delta)) {
    throw new RangeError('Informe o primeiro dia do mês e uma quantidade inteira de meses.')
  }
  const date = civilDate(month)
  date.setUTCMonth(date.getUTCMonth() + delta)
  if (!(date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999)) {
    throw new RangeError('Mês fora do intervalo permitido.')
  }
  return date.toISOString().slice(0, 10)
}

function monthLength(date: Date): number {
  const end = new Date(date)
  end.setUTCMonth(end.getUTCMonth() + 1, 0)
  return end.getUTCDate()
}

export function daysOf(month: string): string[] {
  if (!isMonth(month)) return []
  const prefix = month.slice(0, 8)
  return Array.from({ length: monthLength(civilDate(month)) }, (_, i) =>
    prefix + String(i + 1).padStart(2, '0')
  )
}

type Period = { starts_on: string; ends_on: string | null }

function validPeriod(period: Period): boolean {
  return isDate(period.starts_on) &&
    (period.ends_on === null || (isDate(period.ends_on) && period.ends_on >= period.starts_on))
}

export function activeInMonth(m: Period, month: string): boolean {
  return validPeriod(m) && isMonth(month) && m.starts_on.slice(0, 7) <= month.slice(0, 7)
    && (m.ends_on === null || m.ends_on >= month)
}

export function validateBlock(b: Block): string | null {
  if (!isDate(b.starts_on)) return 'Informe uma data inicial válida.'
  if (b.ends_on !== null && !isDate(b.ends_on)) return 'Informe uma data final válida.'
  if (b.ends_on !== null && b.ends_on < b.starts_on) return 'A data final deve ser igual ou posterior à inicial.'
  if (!['period', 'weekly', 'firstWeekend', 'lastWeekend'].includes(b.pattern)) {
    return 'Escolha uma repetição válida.'
  }
  if (!Array.isArray(b.weekdays) || b.weekdays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
    return 'Confira os dias da semana.'
  }
  if (b.pattern === 'weekly' && !b.weekdays.length) return 'Escolha pelo menos um dia da semana.'
  if (!Array.isArray(b.excluded) || !b.excluded.every(isDate)) return 'Confira as datas removidas da série.'
  if (!['all', 'morning', 'afternoon', 'night'].includes(b.shift)) return 'Escolha um turno válido.'
  if (b.service !== null && (typeof b.service !== 'string' || !b.service.trim() || [...b.service].length > 100)) {
    return 'Escolha um serviço de até 100 caracteres ou todos os serviços.'
  }
  if (typeof b.uncertain !== 'boolean' || typeof b.cancelled !== 'boolean') return 'Confira a situação da restrição.'
  return null
}

export function applies(b: Block, date: string): boolean {
  if (b.cancelled || !validPeriod(b) || !isDate(date) || date < b.starts_on ||
      (b.ends_on !== null && date > b.ends_on) || b.excluded.includes(date)) return false

  if (b.pattern === 'period') return true
  const day = civilDate(date)
  const weekday = day.getUTCDay()
  if (b.pattern === 'weekly') return b.weekdays.includes(weekday)
  if (weekday !== 6 && weekday !== 0) return false

  // Um domingo no dia 1 ou um sábado no último dia já conta como fim de
  // semana daquele mês. A vigência determina quais desses dias bloquear.
  const saturday = day.getUTCDate() - (weekday === 0 ? 1 : 0)
  if (b.pattern === 'firstWeekend') return saturday < 7
  return b.pattern === 'lastWeekend' && saturday + 7 > monthLength(day)
}

export function matches(b: Block, a: Assignment): 'conflict' | 'check' | null {
  if (b.membership_id !== a.membership_id || !applies(b, a.date)) return null
  const service = serviceKey(a.service)
  const filter = b.service === null ? null : serviceKey(b.service)
  if (service === 'Ensaio local + culto') {
    // A designação cobre dois serviços. Cruzar o turno com o trecho
    // correspondente para não atribuir o horário do culto ao ensaio.
    const whole = filter === null || filter === service
    const rehearsal = (whole || filter === 'Ensaio local') && (b.shift === 'all' || b.shift === 'afternoon')
    const worship = (whole || filter === 'Culto') && (b.shift === 'all' || b.shift === 'night')
    if (!rehearsal && !worship) return null
  } else {
    if (filter !== null && filter !== service) return null
    const shift = assignmentShift(a)
    if (b.shift !== 'all' && shift === 'all') return 'check'
    if (b.shift !== 'all' && b.shift !== shift) return null
  }
  return b.uncertain ? 'check' : 'conflict'
}
