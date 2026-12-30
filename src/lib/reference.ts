import { assignmentShift, serviceKey } from './services.ts'
import { isDate } from './calendar.ts'
import { services, shifts, teams } from '../types/model.ts'
import type { Assignment, Membership, Person, Report, Shift, Snapshot, Team } from '../types/model.ts'

export const posts: Record<Team, string[]> = {
  organistas: ['Organista'],
  som: ['Oficial', 'R.J.M.'],
  porta: ['Principal', 'Lateral', 'Lateral (apoio)', 'R.J.M.'],
  porteiros: ['Central', 'Lateral/banheiro', 'Pátio'],
}

const maxBytes = 1024 * 1024

function exactFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const keys = Object.keys(value)
  return keys.length === fields.length && keys.every(k => fields.includes(k))
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && [...value].length <= max && !/\p{C}/u.test(value)
}

function nameKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleUpperCase('pt-BR').trim().replace(/\s+/g, ' ')
}

function isShift(value: unknown): value is Shift {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(shifts, value)
}

// Receber somente o JSON reduzido. Os nomes são usados para resolver o
// vínculo local, mas não são copiados para as designações persistidas.
export function parseReference(
  raw: string, team: Team, month: string, people: Person[], memberships: Membership[],
  catalog?: {services:string[]; posts:string[]},
): Pick<Snapshot, 'assignments' | 'warnings' | 'version'> {
  if (raw.length > maxBytes || new TextEncoder().encode(raw).length > maxBytes) {
    throw new Error('O arquivo excede o limite de 1 MiB. Exporte apenas uma equipe e um mês.')
  }
  let data: unknown
  try {
    data = JSON.parse(raw.trim())
  } catch {
    throw new Error('Arquivo JSON inválido. Use a referência exportada pelo extrator de escalas.')
  }
  if (!exactFields(data, ['format', 'team', 'month', 'version', 'assignments', 'warnings']) ||
      data.format !== 'ccb-escala/v1') {
    throw new Error('Formato incompatível. Use um arquivo ccb-escala/v1 sem campos adicionais.')
  }
  if (!teams.includes(team) || data.team !== team) throw new Error('A referência pertence a outra equipe.')
  if (!isDate(month) || !month.endsWith('-01') || data.month !== month) {
    throw new Error('O mês do arquivo deve coincidir com o mês selecionado.')
  }
  if (!text(data.version, 150)) throw new Error('Identificação de versão inválida.')
  if (!Array.isArray(data.warnings) || !data.warnings.every(w => text(w, 256))) {
    throw new Error('Lista de avisos inválida.')
  }
  if (!Array.isArray(data.assignments) || !data.assignments.length || data.assignments.length > 2000) {
    throw new Error('A referência deve conter de 1 a 2.000 designações.')
  }
  if (new Set([...people, ...memberships].map(item => item.org_id)).size > 1) {
    throw new Error('Use os cadastros de uma única congregação para importar a referência.')
  }

  const active = new Map(people.filter(p => p.active).map(p => [p.id, nameKey(p.name)]))
  const byName = new Map<string, Membership[]>()
  for (const member of memberships) {
    const name = active.get(member.person_id)
    if (member.team !== team || !name) continue
    const entries = byName.get(name) ?? []
    entries.push(member)
    byName.set(name, entries)
  }

  const seen = new Map<string, Set<Shift>>()
  const assignments = data.assignments.map((entry: unknown, index: number): Assignment => {
    const line = `Designação ${index + 1}.`
    if (!exactFields(entry, ['name', 'date', 'shift', 'service', 'post'])) {
      throw new Error(`${line} Confira os campos do arquivo de referência.`)
    }
    const { name, date, shift: originalShift, service: originalService, post } = entry
    const normal = typeof originalService === 'string' ? serviceKey(originalService) : ''
    const service=catalog?.services.find(s=>serviceKey(s)===normal)??normal
    if (!text(name, 120)) throw new Error(`${line} Nome inválido.`)
    if (typeof date !== 'string' || !isDate(date) || date.slice(0, 7) !== month.slice(0, 7)) {
      throw new Error(`${line} Data inválida ou fora do mês selecionado.`)
    }
    if (!isShift(originalShift)) throw new Error(`${line} Turno inválido.`)
    if (!text(originalService, 100) || !services.includes(service) && !catalog?.services.includes(service)) throw new Error(`${line} Serviço inválido.`)
    if (typeof post !== 'string' || !(catalog?.posts??posts[team]).includes(post)) throw new Error(`${line} Posto inválido para a equipe.`)

    const shift = assignmentShift({ service, date, shift: originalShift })
    const candidates = (byName.get(nameKey(name)) ?? []).filter(m =>
      m.starts_on <= date && (m.ends_on === null || m.ends_on >= date)
    )
    if (!candidates.length) throw new Error(`${line} Confira o nome completo e o vínculo ativo da pessoa nessa data.`)
    if (candidates.length !== 1) throw new Error(`${line} Nome ou vínculo ambíguo. Diferencie os cadastros antes de importar.`)
    const memberId = candidates[0].id
    const key = JSON.stringify([memberId, date, service])
    const turns = seen.get(key) ?? new Set<Shift>()
    if (turns.has(shift) || turns.has('all') || (shift === 'all' && turns.size)) {
      throw new Error(`${line} Designação duplicada ou turno ambíguo para o mesmo integrante e serviço.`)
    }
    turns.add(shift)
    seen.set(key, turns)
    return { membership_id: memberId, date, shift, service, post }
  })
  return { assignments, warnings: data.warnings, version: data.version.trim() }
}

function shiftFromTime(time: string | null): Shift {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'all'
  const hour = Number(time.slice(0, 2))
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'night'
}

// Uma comparação sem alerta indica somente que não foi detectada lacuna
// nos dados disponíveis. O Excel continua sendo a referência oficial.
export function coverage(report: Report, team: Team, snapshot: Snapshot | undefined): string {
  if (report.status !== 'approved' || !report.teams.includes(team)) return ''
  if (!snapshot || snapshot.team !== team || snapshot.org_id !== report.org_id ||
      snapshot.month !== report.date.slice(0, 7) + '-01') return 'Escala não verificada para esta equipe e mês.'

  const alerts: string[] = []
  if (!(Date.parse(snapshot.updated_at) >= Date.parse(report.updated_at))) {
    alerts.push('Confira se a referência já inclui a última alteração do serviço.')
  }
  const shift = shiftFromTime(report.time)
  if (shift === 'all') alerts.push('Horário do serviço a confirmar.')
  const sameDay = snapshot.assignments.filter(a => a.date === report.date)
    .map(a => ({ ...a, shift: assignmentShift(a) }))
  const sameService = sameDay.filter(a => a.service === report.service ||
    (a.service === 'Ensaio local + culto' && ['Culto', 'Ensaio local'].includes(report.service))
  )
  const compatible = sameService.filter(a => shift === 'all' || a.shift === 'all' || a.shift === shift)
  if (!compatible.length) {
    alerts.push(sameService.length
      ? 'A escala registra o serviço em outro turno.'
      : 'Sem designação localizada na referência para esta data e serviço.')
    return alerts.join(' ')
  }
  if (compatible.some(a => a.shift === 'all')) alerts.push('Confira o turno na escala.')
  if (report.service === 'Outro') alerts.push('Confira se o serviço corresponde ao comunicado.')
  const count = new Set(compatible.map(a => a.membership_id)).size
  if (team === 'porteiros') {
    if (report.service === 'Mocidade' && count < 4) {
      alerts.push(`Mocidade com ${count} de 4 porteiros previstos antes de reforços.`)
    }
    if (['Culto extra', 'R.J.M.'].includes(report.service) && count < 2) alerts.push('Dupla incompleta.')
  }
  if (team === 'porta' && ['Culto', 'Culto extra', 'Ensaio local + culto'].includes(report.service)) {
    if (!compatible.some(a => a.post === 'Principal')) alerts.push('Falta titular na porta principal.')
    if (!compatible.some(a => a.post === 'Lateral')) alerts.push('Falta titular na porta lateral.')
  }
  if (team === 'som' && sameDay.some(a => a.service === 'R.J.M.' && sameDay.some(other =>
    other.membership_id === a.membership_id &&
    (other.service === 'Ensaio local + culto' || (other.service === 'Culto' && other.shift === 'night'))
  ))) alerts.push('Confira a mesma irmã na R.J.M. e no culto da noite.')
  return alerts.join(' ')
}
