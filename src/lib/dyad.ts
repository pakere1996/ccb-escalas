import { z } from 'zod'
import { daysOf } from './calendar.ts'

const id = z.string().trim().min(1).max(80)
const name = z.string().trim().min(1).max(120)
const item = z.object({ id, nome: name }).strict()
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()
const fixed = z.object({
  id, tipo_servico_id: id, dia_semana: z.number().int().min(0).max(6),
  ordinal: z.number().int().min(1).max(5).nullable(),
  hora_inicio: hora, hora_fim: hora,
}).strict()

// Explicit projection of one common's structure. No volunteers, logins or assignments.
const schema = z.object({
  formato: z.literal('ccb-estrutura/v1'), destino: id,
  comum: item,
  cargos: z.array(item.extend({ postos: z.array(item).max(100) })).max(100),
  tipos_servico: z.array(item).max(200),
  dias_servico: z.array(fixed).max(500),
}).strict()
export type Structure = z.infer<typeof schema>
type Rule = z.infer<typeof fixed>
export const weekdays = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']

export function readStructure(text: string, org: string, target: string): Structure {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw Error('Arquivo inválido. Confira a estrutura da comum.') }
  const result = schema.safeParse(raw)
  if (!result.success) throw Error('Use o arquivo de estrutura da comum, sem dados de voluntários.')
  const data = result.data
  if (data.destino !== target || data.comum.nome.normalize() !== org.trim().normalize()) {
    throw Error('Esta estrutura pertence a outra comum. Confira o arquivo.')
  }
  for (const list of [data.cargos, data.cargos.flatMap(c => c.postos), data.tipos_servico, data.dias_servico]) {
    if (new Set(list.map(i => i.id)).size !== list.length) throw Error('Há identificadores repetidos na estrutura.')
  }
  if (data.dias_servico.some(r => !data.tipos_servico.some(t => t.id === r.tipo_servico_id))) {
    throw Error('Há um dia fixo sem tipo de serviço correspondente.')
  }
  return data
}

export function datesForRule(month: string, rule: Pick<Rule, 'dia_semana' | 'ordinal'>) {
  const days = daysOf(month).filter(date => new Date(date + 'T12:00:00Z').getUTCDay() === rule.dia_semana)
  return rule.ordinal === null ? days : days.slice(rule.ordinal - 1, rule.ordinal)
}

export function serviceDates(month: string, data: Structure) {
  const types = new Map(data.tipos_servico.map(t => [t.id, t.nome]))
  return data.dias_servico.flatMap(rule => datesForRule(month, rule).map(date => ({
    date, name: types.get(rule.tipo_servico_id)!, rule,
  }))).sort((a, b) => (a.date + (a.rule.hora_inicio ?? '99')).localeCompare(b.date + (b.rule.hora_inicio ?? '99')))
}
