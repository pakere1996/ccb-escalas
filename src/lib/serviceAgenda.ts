import { RJM, RJM_NAME, serviceKey, serviceLabel } from './services.ts'
import { monthOf } from './logic.ts'
import type { Report } from '../types/model.ts'

type Receipt = Pick<Report, 'id' | 'date' | 'time' | 'service' | 'status'> & { title: string }
export type Filters = { grade: string; status: string; period: string; service: string; search: string }
export type Agenda = { month: string; filters: Filters; receipt: Receipt | null }

export function agendaFor(month: string): Agenda {
  return { month, filters: { grade: '', status: '', period: 'month', service: '', search: '' }, receipt: null }
}

// Only keep a pointer to the confirmed occurrence. Display details from the current authorized read.
export function agendaAfterSave(row: Report, title: string, month = monthOf(row.date)): Agenda {
  const state = agendaFor(month)
  if (monthOf(row.date) !== month) state.filters.period = 'all'
  const { id, date, time, service, status } = row
  return { ...state, receipt: { id, date, time, service, status, title } }
}

const searchKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

export function visibleServices(reports: Report[], { month, filters, receipt }: Agenda) {
  const { grade, status, service, period, search } = filters
  const query = searchKey(search)
  const result = reports.filter(r =>
    (!service || serviceKey(r.service) === serviceKey(service)) && (!grade || grade === r.grade) && (!status || r.status === status) &&
    (period === 'all' || monthOf(r.date) === month) &&
    (!query || [serviceLabel(r.service), serviceKey(r.service)===RJM ? RJM_NAME : '', serviceKey(r.service).replace(/\./g, ''), r.location, r.details].some(value => searchKey(value).includes(query)))
  ).sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || a.date.localeCompare(b.date))
  const saved = receipt && result.find(r => r.id === receipt.id && r.date === receipt.date &&
    r.time === receipt.time && r.service === receipt.service && r.status === receipt.status)
  return { result, saved }
}
