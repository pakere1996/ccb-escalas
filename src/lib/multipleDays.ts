import type { Block } from '../types/model.ts'
import { applies, daysOf, isDate } from './calendar.ts'

// A single bounded period with exceptions keeps one id, version and atomic write.
export function selectedPeriod(dates: readonly string[]) {
  const selected = new Set(dates)
  const calendar = daysOf(dates[0]?.slice(0, 8) + '01')
  const marked = calendar.filter(day => selected.has(day))
  if (!marked.length || marked.length !== selected.size) {
    throw new RangeError('Selecione uma ou mais datas válidas do mesmo mês.')
  }
  const starts_on = marked[0]
  const ends_on = marked[marked.length - 1]
  return {
    starts_on, ends_on, pattern: 'period' as const, weekdays: [],
    excluded: calendar.filter(day => day > starts_on && day < ends_on && !selected.has(day)),
  }
}

// Editing a list must never truncate a permanent, recurring or multi-month rule.
export function periodDays(block: Block): string[] | null {
  const { starts_on, ends_on } = block
  if (block.pattern !== 'period' || !ends_on || !isDate(starts_on) || !isDate(ends_on) ||
      starts_on > ends_on || starts_on.slice(0, 7) !== ends_on.slice(0, 7)) return null
  const original = { ...block, cancelled: false }
  return daysOf(starts_on.slice(0, 8) + '01').filter(day => applies(original, day))
}

// A finite recurrence can be shorter than the wait until its first occurrence.
export function hasOccurrence(block: Block): boolean {
  if (!block.ends_on) return true
  const day = new Date(block.starts_on + 'T00:00:00Z')
  for (let date = block.starts_on; date <= block.ends_on;) {
    if (applies(block, date)) return true
    if (date === block.ends_on) break
    day.setUTCDate(day.getUTCDate() + 1)
    date = day.toISOString().slice(0, 10)
  }
  return false
}
