import { z } from 'zod'

// A positive list. All other columns, including descriptions, are discarded
// before retention, even in the in-memory export working set.
export const structure = {
  comum_congregacao: ['id', 'nome', 'ativo'],
  comum_cargo: ['comum_id', 'cargo_id'],
  funcoes: ['id', 'nome', 'ativo'],
  postos: ['id', 'funcao_id', 'nome', 'ativo'],
  tipos_servico: ['id', 'nome', 'ativo'],
  dias_servico: ['id', 'comum_id', 'tipo_servico_id', 'dia_semana', 'ordinal', 'hora_inicio', 'hora_fim', 'ativo'],
}
export const projection = {
  ...structure,
  comum_cargo: [...structure.comum_cargo, 'ativo'],
  funcoes: [...structure.funcoes, 'comum_id'],
  postos: [...structure.postos, 'comum_id'],
  tipos_servico: [...structure.tipos_servico, 'comum_id'],
  eventos: ['comum_id', 'tipo_servico_id', 'tipo'],
}

// Secondary checks only. Catalog labels are intentionally visible in the
// export and cannot be guaranteed free of a name someone typed by mistake.
const suspect = value => {
  const s = value.normalize('NFKC')
  return /@|\w+:\/\/|(?:cpf|senha|password|token|api[_ -]?key|secret)\s*[:=]|bearer\s/iu.test(s)
    || /eyJ[\w-]{10}|sk-[\w-]{12}|sb_(?:secret|publishable)_|gh[pousr]_[\w-]{10}|github_pat_|BEGIN [\w ]*PRIVATE KEY/iu.test(s)
    || /\p{Nd}(?:[(). /-]*\p{Nd}){9}/u.test(s)
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).refine(s => uuid.test(s) || !suspect(s))
const nome = z.string().trim().min(1).max(120).refine(s => !suspect(s) && !/[\p{C}\p{Zl}\p{Zp}]/u.test(s))
const item = z.object({ id, nome, ativo: z.boolean() }).strict()
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable()
const schema = z.object({
  formato: z.literal('ccb-catalogo/v1'),
  destino: id,
  comum: item,
  cargos: z.array(item.extend({ postos: z.array(item).max(100) })).max(100),
  tipos_servico: z.array(item.extend({ avulso: z.boolean() })).max(200),
  dias_servico: z.array(z.object({
    id, tipo_servico_id: id, dia_semana: z.number().int().min(0).max(6),
    ordinal: z.number().int().min(1).max(5).nullable(),
    hora_inicio: hora, hora_fim: hora, ativo: z.boolean(),
  }).strict()).max(500),
}).strict()

const fail = () => { throw Error('Confira os campos, os vínculos e as datas do catálogo.') }
const key = value => (typeof value === 'string' && value || Number.isSafeInteger(value)) ? String(value) : fail()
const boolean = v => [true,'t','true',1,'1'].includes(v) ? true : [false,'f','false',0,'0'].includes(v) ? false : fail()
const number = v => /^[0-6]$/.test(key(v)) ? Number(v) : fail()
const time = v => v === null ? null : typeof v === 'string' && /^\d\d:\d\d(?::00(?:\.0+)?)?$/.test(v) ? v.slice(0,5) : fail()
const entry = r => ({ id:key(r.id), nome:r.nome, ativo:boolean(r.ativo) })
const unique = list => {
  const keys = new Set(list.map(r => key(r.id)))
  if (keys.size !== list.length) fail()
  return keys
}

// Only links belonging to the selected common are authoritative. Do not
// guess a link by a similar display name, a person's role or a roster row.
export function catalog(rows, { comum, destino, incluirAvulsos = false }) {
  const selected = r => key(r.comum_id) === comum
  const sharedOrSelected = r => r.comum_id == null || selected(r)
  for (const table of Object.keys(structure)) {
    if (table !== 'comum_cargo') unique(rows[table])
  }
  const org = rows.comum_congregacao.find(r => key(r.id) === comum)
  if (!org) fail()
  const links = rows.comum_cargo.filter(selected)
  const linked = new Map(links.map(r => [key(r.cargo_id), !Object.hasOwn(r,'ativo') || boolean(r.ativo)]))
  if (linked.size !== links.length) fail()
  const cargos = rows.funcoes.filter(r => linked.has(key(r.id)) && sharedOrSelected(r)).map(r => ({
    ...entry(r), ativo:boolean(r.ativo) && linked.get(key(r.id)),
    postos: rows.postos.filter(p => key(p.funcao_id) === key(r.id) && sharedOrSelected(p)).map(entry),
  }))
  if (cargos.length !== linked.size) fail()
  const dias_servico = rows.dias_servico.filter(selected).map(d => ({
    id:key(d.id), tipo_servico_id:key(d.tipo_servico_id), ativo:boolean(d.ativo),
    dia_semana:number(d.dia_semana), ordinal:d.ordinal === null ? null : number(d.ordinal),
    hora_inicio:time(d.hora_inicio), hora_fim:time(d.hora_fim),
  }))
  const fixed = new Set(dias_servico.map(d => d.tipo_servico_id))
  const elsewhere = new Set(rows.dias_servico.filter(r => !selected(r)).map(r => key(r.tipo_servico_id)))
  const otherEventTypes = new Set()
  if (incluirAvulsos) for (const event of rows.eventos ?? []) {
    if (!selected(event)) {
      if (event.tipo_servico_id != null) elsewhere.add(key(event.tipo_servico_id))
      if (event.tipo != null) otherEventTypes.add(key(event.tipo).trim().toLowerCase())
    }
  }
  const tipos_servico = []
  for (const r of rows.tipos_servico) {
    if (!sharedOrSelected(r)) continue
    const avulso = !fixed.has(key(r.id))
    if (avulso && (!incluirAvulsos || elsewhere.has(key(r.id)) ||
        otherEventTypes.has(key(r.id).toLowerCase()) || otherEventTypes.has(key(r.nome).trim().toLowerCase()))) continue
    tipos_servico.push({ ...entry(r), avulso })
  }
  if (tipos_servico.filter(t => !t.avulso).length !== fixed.size) fail()
  const result = schema.safeParse({
    formato:'ccb-catalogo/v1', destino, comum:entry(org), cargos, tipos_servico, dias_servico,
  })
  if (!result.success || result.data.cargos.flatMap(r => r.postos).length > 2500 ||
      Buffer.byteLength(JSON.stringify(result.data,null,2)+'\n') > 1048576) fail()
  return result.data
}
