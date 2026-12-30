import { rehearsalOwner, type PortaRule } from './autoPorta.ts'
import { isDate } from './calendar.ts'
import { meeting, rehearsal, serviceOrder, usesMonthlyPair } from './draft.ts'
import { shortDays } from './logic.ts'
import { RJM, RJM_TIME, serviceKey } from './services.ts'
import type { Roster, ServiceRow, Slot } from '../types/draft.ts'

export type PrintRow = { date: string; cells: string[] }
export type Table = { headings: string[]; widths: number[]; rows: PrintRow[]; notes: string[] }

const clock = (time: string) => time.replace(/^(\d\d):00$/, '$1h').replace(':', 'h')
function service(row: ServiceRow) {
  const key = serviceKey(row.service)
  const times = row.time.split(/\s*\/\s*/).filter(Boolean).map(clock)
  if (key === rehearsal && times.length === 2) return 'Ensaio ' + times[0] + '\nCulto ' + times[1]
  const name = key === meeting ? 'Encarregados' : key
  return name + (times.length ? ' ' + times.join(' / ') : '\nA confirmar')
}

// Project only the public-facing details. Never draw availability or private notes.
export function printTable(roster: Roster, porta: PortaRule[] = [], pending: string[] = []): Table {
  const { team, month } = roster
  if (!roster.rows.length || !isDate(month+'-01') || roster.rows.some(r=>!isDate(r.date)||!r.date.startsWith(month+'-'))) {
    throw Error('Confira o mês e as datas antes de preparar a imagem.')
  }
  const sorted = roster.rows.slice().sort(serviceOrder)
  const pairDates: string[] = []
  const notes: string[] = []
  const rows: PrintRow[] = []
  const rjmColumn = team !== 'porteiros' && sorted.some(r => r.service === RJM && r.time === RJM_TIME)
  const headings = ['Data', 'Serviço']
  let widths: number[]
  if (team === 'porteiros') {
    headings.push('Central','Lat. / banh.','Pátio')
    widths = [164, 246, 226, 228, 416]
  } else {
    if (team === 'porta') {
      headings.push('Principal', 'Lateral')
      widths = rjmColumn ? [164, 236, 282, 306, 292] : [164, 302, 400, 414]
    } else {
      headings.push(team === 'som' ? 'Oficial' : 'Organista')
      widths = rjmColumn ? [176, 348, 386, 370] : [188, 514, 578]
    }
    if (rjmColumn) headings.push('R.J.M. · 10h')
  }

  const marked = new Set(pending)
  let hasPending = false
  function person(slot: Slot) {
    const name = slot.name.trim() || 'A definir'
    if (!marked.has(slot.name)) return name
    hasPending = true
    return name + '*'
  }

  // A compact meeting column may contain several distinct assignments.
  function meetingPerson(slot: Slot) {
    const standard = team === 'organistas' ? 'Organista' : RJM
    return (slot.post === standard ? '' : slot.post + ' · ') + person(slot)
  }

  for (const date of new Set(sorted.map(r => r.date))) {
    const byDate = sorted.filter(r => r.date === date)
    const day = date.slice(-2) + ' ' + shortDays[new Date(date+'T00:00Z').getUTCDay()]
    const youth = byDate.filter(r => r.service === RJM && r.time === RJM_TIME)
    const worship = byDate.find(r => r.service === 'Culto' || r.service === rehearsal)
    const together = rjmColumn && worship && youth.length === 1 ? youth[0] : undefined
    for (const row of byDate) {
      if (row === together) continue
      if (usesMonthlyPair(team,row) && row.time === RJM_TIME) {
        pairDates.push(date.slice(-2))
        continue
      }
      const columns = headings.map(() => [] as string[])
      columns[0].push(day)
      columns[1].push(service(row))
      const hasRegularMeeting = row.service === RJM && row.time === RJM_TIME && rjmColumn
      const target = hasRegularMeeting ? columns.length - 1 : 2
      for (const slot of row.slots) {
        if (hasRegularMeeting) {
          columns[target].push(meetingPerson(slot))
          continue
        }
        let field = target
        let text = person(slot)
        if (team === 'porteiros') {
          if (slot.post === 'Pátio') field = 4
          else if (slot.post === 'Lateral/banheiro') field = 3
          else if (slot.post !== 'Central') text = slot.post + ' · ' + text
        } else if (team === 'porta') {
          if (slot.post === 'Lateral' || slot.post === 'Lateral (apoio)') field = 3
          else if (!['Principal', RJM].includes(slot.post)) text = slot.post + ' · ' + text
        } else if (!['Oficial', 'Organista', RJM].includes(slot.post)) text = slot.post + ' · ' + text
        columns[field].push(text)
      }
      if (!row.slots.length) {
        const pair = usesMonthlyPair(team,row)
        columns[pair ? 4 : target].push(pair ? roster.reserve.trim() || 'A definir' : 'A definir')
      }
      if (together && row === worship) {
        const people = together.slots.map(meetingPerson)
        columns[columns.length - 1].push(...(people.length ? people : ['A definir']))
      }
      if (team === 'porta' && row.service === rehearsal && roster.generated) {
        notes.push('Ensaio de ' + date.slice(-2) + '/' + date.slice(5,7) + ' · ' +
          (rehearsalOwner(row,porta,roster.blocks) || 'A confirmar'))
      }
      rows.push({ date, cells:columns.map((values,i) => values.join(team==='porteiros' && i===4 ? ' · ' : '\n') || '—') })
    }
  }
  if (team === 'som' && roster.reserve.trim()) notes.push('Extras · ' + roster.reserve.trim())
  if (team === 'porteiros' && (pairDates.length || roster.reserve.trim())) {
    const when = pairDates.length ? 'R.J.M. às 10h (' + pairDates.join(', ') + ') e extras' : 'Dupla do mês'
    notes.push(when + ' · ' + (roster.reserve.trim() || 'A definir'))
  }
  if (hasPending) notes.push('* Participação a confirmar')
  return { headings, widths, rows, notes }
}
