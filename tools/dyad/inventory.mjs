import { open, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { catalog, projection, structure } from './catalog.mjs'

// The June document described assignments directly on escalas. In the
// restored schema escalas is the header, and escala_posto holds assignments.
const june = {
  ...structure,
  funcoes: [...structure.funcoes,'descricao'],
  tipos_servico: [...structure.tipos_servico,'descricao'],
  voluntarios: ['id','nome','cpf','email','telefone','data_ingresso','ativo','is_admin','trabalha_sozinho',
    'funcao_principal_id','comum_id','postos_selecionados','turno_disponivel','dias_semana_disponiveis'],
  eventos: ['id','nome','data','hora_inicio','tipo','recorrencia','comum_id'],
  necessidades_evento: ['id','evento_id','posto_id','quantidade'],
  escalas: ['id','evento_id','posto_id','voluntario_id','data_escala','confirmado'],
  indisponibilidades: ['id','voluntario_id','data_inicio','data_fim','justificativa'],
  trocas: ['id','escala_origem_id','escala_destino_id','solicitante_id','destinatario_id','status'],
  regras_rodizio: ['id','funcao_id','ordem','data_inicio'],
  notificacoes: ['id','voluntario_id','mensagem','lida','link'],
  avisos: ['id','titulo','mensagem','data_inicio','data_fim','ativo'],
  datas_bloqueadas: ['id','data','comum_id','motivo','evento_extra_id'],
}
const restored = {
  avisos: ['id','titulo','mensagem','data_inicio','data_fim','ativo','criado_em'],
  comum_cargo: ['id','comum_id','cargo_id','criado_em'],
  comum_congregacao: ['id','nome','ativo','criado_em'],
  datas_bloqueadas: ['id','data','comum_id','motivo','evento_extra_id','criado_em'],
  dias_fixos: ['id','comum_id','dia_semana','hora_inicio','tipo_servico_id','ativo','criado_em'],
  dias_servico: ['id','comum_id','tipo_servico_id','dia_semana','hora_inicio','hora_fim','ativo','criado_em',
    'ordinal'],
  escala_posto: ['id','escala_id','posto_id','cargo_id','voluntario_id','criado_em','is_extra_alocacao'],
  escalas: ['id','comum_id','dia_servico_id','data','tipo_servico_id','is_extra','criado_em','atualizado_em',
    'status','hora_inicio_override','hora_fim_override','observacoes'],
  eventos: ['id','nome','data','hora_inicio','hora_fim','tipo','recorrencia','comum_id','ativo','criado_em'],
  funcoes: ['id','nome','descricao','ativo','criado_em'],
  indisponibilidades: ['id','voluntario_id','data_inicio','data_fim','justificativa','criado_em','comum_id'],
  necessidades_cargo_dia_servico: ['id','dia_servico_id','cargo_id','quantidade','criado_em','atualizado_em'],
  necessidades_dia_servico: ['id','dia_servico_id','posto_id','quantidade','criado_em','atualizado_em'],
  necessidades_evento: ['id','evento_id','posto_id','quantidade'],
  notificacoes: ['id','voluntario_id','mensagem','lida','link','created_at'],
  postos: ['id','nome','funcao_id','ativo','criado_em'],
  regras_rodizio: ['id','funcao_id','ordem','data_inicio','criado_em'],
  servico_pontual_necessidades: ['id','servico_pontual_id','posto_id','cargo_id','quantidade','criado_em'],
  servicos_pontuais: ['id','comum_id','data','tipo_servico_id','hora_inicio','hora_fim','ativo','criado_em',
    'atualizado_em'],
  tipos_servico: ['id','nome','descricao','ativo','criado_em'],
  trocas: ['id','escala_origem_id','escala_destino_id','solicitante_id','destinatario_id','status',
    'data_solicitacao'],
  voluntario_posto: ['id','voluntario_id','posto_id','criado_em'],
  voluntarios: ['id','nome','telefone','email','data_ingresso','ativo','funcao_principal_id',
    'turno_disponivel','dias_semana_disponiveis','criado_em','cpf','role','is_admin','comum_id',
    'trabalha_sozinho','postos_selecionados','tipos_servico_ids','dias_semana_extra','servicos_padrao_ids',
    'dias_servico_padrao_ids','limite_convocacoes_mensal','indisponibilidade_recorrente'],
}
const portuguese = Object.fromEntries(Object.entries(restored).map(([name,fields]) =>
  [name,[...new Set([...fields,...(june[name] ?? [])])]]))
const english = {
  profiles: ['id','user_id','full_name','email','role','instrument','voice_type','avatar_url','created_at','updated_at'],
  events: ['id','title','description','event_date','start_time','end_time','location','event_type','created_by','created_at','updated_at'],
  event_assignments: ['id','event_id','user_id','role','status','notes','order_index','created_at','updated_at'],
  scale_templates: ['id','name','description','event_type','created_by','created_at','updated_at'],
  scale_positions: ['id','template_id','name','instrument','voice_type','required_count','order_index','created_at'],
  notifications: ['id','user_id','title','message','type','read','related_event_id','created_at'],
  availabilities: ['id','user_id','event_id','status','notes','created_at','updated_at'],
}
const expected = { ...portuguese, ...english }
const maxBytes = 128 * 1024 * 1024
const maxLine = 4 * 1024 * 1024
const valid = ok => { if (!ok) throw Error('Backup incompatível ou incompleto.') }
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const utf8 = new TextDecoder('utf-8', { fatal:true, ignoreBOM:true })

// A table count alone cannot identify a version, especially in partial JSON
// exports. Compare evidence against both definitions and report uncertainty.
function compare(stats, schema) {
  const entries = Object.entries(schema)
  const missing = Object.keys(schema).filter(t => !stats.has(t))
  return {
    tabelas_previstas:entries.length,
    tabelas_observadas:entries.length-missing.length,
    tabelas_ausentes:missing,
    campos_previstos:entries.reduce((sum,[,fields])=>sum+fields.length,0),
    campos_observados:entries.reduce((sum,[name,fields]) =>
      sum+fields.filter(f=>stats.get(name)?.fields.has(f)).length,0),
  }
}
function portugueseModel(stats) {
  const uniqueTo = (a,b) => Object.entries(a).some(([name,fields]) => stats.has(name) &&
    (!Object.hasOwn(b,name) || fields.some(f => !b[name].includes(f) && stats.get(name).fields.has(f))))
  const old = uniqueTo(june,restored)
  const current = uniqueTo(restored,june)
  return old && current ? 'misto' : current ? 'supabase_restaurado' : old ? 'relatorio_junho' : 'indeterminado'
}

// Only this module sees COPY data. The report never echoes names, IDs, free
// text, unknown column names, unknown tables, SQL commands or parser errors.
function tables(selection) {
  const stats = new Map()
  const rows = {}
  const typeLinks = []
  let retained = 0
  const known = table => Object.hasOwn(expected,table)

  function declare(table, fields) {
    if (!known(table)) return
    const current = stats.get(table)
    if (!current) stats.set(table,{ count:null, fields:new Set(fields) })
    else for (const f of fields) current.fields.add(f)
  }
  function begin(table, fields, emptyJSON = false) {
    if (!known(table)) return null
    valid(new Set(fields).size === fields.length)
    declare(table,fields)
    const stat = stats.get(table)
    valid(stat.count === null)
    stat.count = 0
    // Additional references restrict global candidates. Never project a
    // volunteer, schedule, note or assignment into the exported catalog.
    const guard = selection?.incluirAvulsos && ['dias_fixos','servicos_pontuais','escalas'].includes(table)
      && fields.includes('tipo_servico_id')
    const keep = selection && Object.hasOwn(projection,table) && (table !== 'eventos' || selection.incluirAvulsos)
    if (keep) {
      if (!emptyJSON && table !== 'eventos') valid(structure[table].every(f => fields.includes(f)))
      rows[table] = []
    }
    return get => {
      stat.count++
      if (guard) {
        const tipo = get('tipo_servico_id')
        if (tipo != null) {
          const comum = get('comum_id')
          valid(++retained <= 100000 && [comum,tipo].every(v => typeof v === 'string' && v.length <= 80 || Number.isSafeInteger(v)))
          typeLinks.push({comum_id:comum,tipo_servico_id:tipo})
        }
      }
      if (!keep) return
      valid(++retained <= 100000)
      const row = {}
      for (const f of projection[table]) {
        const value = get(f)
        if (value !== undefined) {
          valid(value === null || (['string','boolean','number'].includes(typeof value) && String(value).length <= 512))
          row[f] = value
        }
      }
      if (table !== 'eventos') valid(structure[table].every(f => Object.hasOwn(row,f)))
      rows[table].push(row)
    }
  }
  function finish() {
    valid(stats.size)
    const pt = Object.keys(portuguese).filter(t => stats.has(t)).length
    const en = Object.keys(english).filter(t => stats.has(t)).length
    const report = {
      esquema: pt && en ? 'misto' : pt ? 'português' : 'inglês',
      modelo_portugues: pt ? portugueseModel(stats) : null,
      referencias: {
        relatorio_junho:compare(stats,june),
        supabase_restaurado:compare(stats,restored),
        github_junho:compare(stats,english),
      },
      tabelas_portugues:pt, tabelas_ingles:en, tabelas:{},
    }
    for (const [name,fields] of Object.entries(expected)) {
      const entry = stats.get(name)
      if (!entry) continue
      const observed = fields.filter(f => entry.fields.has(f))
      const baseline = english[name] ?? (report.modelo_portugues==='relatorio_junho' ? june[name]
        : report.modelo_portugues==='supabase_restaurado' ? restored[name] : fields)
      report.tabelas[name] = {
        linhas: entry.count, campos:observed,
        campos_nao_observados: baseline.filter(f => !entry.fields.has(f)),
        campos_adicionais: entry.fields.size - observed.length,
      }
    }
    if (!selection) return { report }
    valid(Object.keys(structure).every(t => Array.isArray(rows[t])))
    if (typeLinks.length) rows.eventos = [...(rows.eventos ?? []),...typeLinks]
    return { report, catalog: catalog(rows,selection) }
  }
  return { begin, declare, finish }
}

function jsonData(text, sink) {
  const root = JSON.parse(text)
  const data = root?.public ?? root?.tables ?? root
  valid(object(data))
  for (const [key,list] of Object.entries(data)) {
    const table = key.replace(/^public\./,'')
    if (!Object.hasOwn(expected,table)) continue
    valid(Array.isArray(list))
    const fields = new Set()
    for (const row of list) {
      valid(object(row))
      for (const f of Object.keys(row)) fields.add(f)
      valid(fields.size <= 1600)
    }
    const accept = sink.begin(table,[...fields],!list.length)
    for (const row of list) accept(f => Object.hasOwn(row,f) ? row[f] : undefined)
  }
}

// PostgreSQL text COPY uses tabs, \N and backslash escapes, not CSV quotes.
function decode(copy) {
  if (copy === '\\N') return null
  if (!copy.includes('\\')) return copy
  const chars = { b:'\b', f:'\f', n:'\n', r:'\r', t:'\t', v:'\v' }
  const bytes = []
  for (const m of copy.matchAll(/[^\\]+|\\([0-7]{1,3}|x[\da-f]{1,2}|.)|\\$/giu)) {
    const token = m[1]
    if (!token) {
      valid(m[0] !== '\\' && m[0].length <= 512)
      bytes.push(...Buffer.from(m[0]))
    } else if (/^[0-7]/.test(token)) bytes.push(Number.parseInt(token,8))
    else if (/^x./i.test(token)) bytes.push(Number.parseInt(token.slice(1),16))
    else bytes.push(...Buffer.from(chars[token] ?? token))
    valid(bytes.length <= 2048)
  }
  return utf8.decode(Uint8Array.from(bytes))
}

function column(value) {
  const match = /^(?:"([a-z_][\w$]*)"|([a-z_][\w$]*))$/i.exec(value.trim())
  valid(match)
  return match[1] ?? match[2].toLowerCase()
}

const publicSchema = name => name === '"public"' || /^public$/i.test(name)

// pg_dump writes COPY headers on one line. Ignore procedural SQL and quoted
// strings, including embedded examples of COPY or INSERT. Never call a shell,
// psql, eval, a database client or SQL from the source.
function sqlData(text, sink) {
  let copy = null
  let quote = ''
  let comment = 0
  let ddl = ''
  let allowPublic = true
  for (let start=0; start < text.length;) {
    const end = text.indexOf('\n',start)
    const line = text.slice(start,end < 0 ? text.length : end).replace(/\r$/,'')
    start = end < 0 ? text.length : end + 1
    valid(line.length <= maxLine)
    if (copy) {
      if (line === '\\.') { copy = null; continue }
      if (!copy.accept) continue
      const values = line.split('\t',copy.fields.size+1)
      valid(values.length === copy.fields.size)
      copy.accept(f => copy.fields.has(f) ? decode(values[copy.fields.get(f)]) : undefined)
      continue
    }
    const header = !quote && !comment && /^\s*COPY\s/i.test(line)
    if (header) {
      valid(/\bFROM\s+stdin;\s*$/i.test(line))
      const m = /^\s*COPY\s+(?:(\S+?)\.)?([^\s(]+)\s*\(([^()]+)\)\s+FROM\s+stdin;\s*$/i.exec(line)
      valid(m)
      copy = {}
      if (m[1] ? !publicSchema(m[1]) : !allowPublic) continue
      const name = column(m[2])
      if (!Object.hasOwn(expected,name)) continue
      const fields = m[3].split(',').map(column)
      valid(fields.length <= 1600)
      copy.accept = sink.begin(name,fields)
      copy.fields = new Map(fields.map((f,i) => [f,i]))
      continue
    }
    if (!quote && !comment) {
      if (/^\s*SET\s+search_path\b/i.test(line)) {
        const path = /^\s*SET\s+search_path\s*(?:=|TO)\s*([^\s,;]+)/i.exec(line)
        allowPublic = !!path && publicSchema(path[1])
      }
      if (/^\s*SELECT\s+pg_catalog\.set_config\('search_path'/i.test(line)) allowPublic = false
      valid(!/^\s*INSERT\s+INTO\s/i.test(line))
      const create = /^\s*CREATE TABLE\s+(?:(\S+?)\.)?([^\s(]+)\s*\(\s*$/i.exec(line)
      if (create && (create[1] ? publicSchema(create[1]) : allowPublic)) {
        ddl = column(create[2])
        sink.declare(ddl,[])
      } else if (ddl && /^\s*\)/.test(line)) ddl = ''
      else if (ddl) {
        const field = /^\s*("[\w$]+"|[\w$]+)\s/.exec(line)
        if (field && !/^(CONSTRAINT|PRIMARY|FOREIGN|CHECK|UNIQUE)$/i.test(field[1])) sink.declare(ddl,[column(field[1])])
      }
    }
    if (!quote && !comment && line.startsWith('\\')) continue
    for (let i=0; i<line.length; i++) {
      if (quote) {
        if (line.startsWith(quote,i)) {
          i += quote.length - 1
          quote = ''
        }
        continue
      }
      if (line.startsWith('/*',i)) { comment++; i++; continue }
      if (comment) {
        if (line.startsWith('*/',i)) { comment--; i++ }
        continue
      }
      if (line.startsWith('--',i)) break
      if (line[i] === "'" || line[i] === '"') quote = line[i]
      if (line[i] === '$') {
        const dollar = /^\$(?:[a-z_]\w*)?\$/i.exec(line.slice(i))
        if (dollar) { quote = dollar[0]; i += quote.length - 1 }
      }
    }
  }
  valid(!quote && !comment && !copy && !ddl)
}

// Accept bytes so callers need no temporary decompression or database.
export function inspectBackup(input, selection) {
  try {
    valid(Buffer.isBuffer(input) && input.length <= maxBytes)
    const gzip = input[0] === 31 && input[1] === 139
    const bytes = gzip ? gunzipSync(input,{ maxOutputLength:maxBytes }) : input
    valid(!bytes.includes(0))
    const text = utf8.decode(bytes).replace(/^\uFEFF/,'')
    const json = /^\s*\{/.test(text)
    const sink = tables(selection)
    if (json) jsonData(text,sink)
    else sqlData(text,sink)
    const result = sink.finish()
    result.report.origem = json ? 'JSON' : 'SQL'
    result.report.gzip = gzip
    return result
  } catch {
    throw Error('Confira o formato, o tamanho e a integridade do backup' +
      (selection ? ', a comum selecionada e os vínculos do catálogo.' : '.'))
  }
}

async function main() {
  let args
  try {
    args = parseArgs({ allowPositionals:true, options:{
      comum:{ type:'string' }, destino:{ type:'string' }, exportar:{ type:'string' },
      'incluir-avulsos':{ type:'boolean' },
    } })
    valid(args.positionals.length === 1)
    const o = args.values
    if (Object.keys(o).length) valid(o.comum && o.destino && o.exportar?.toLowerCase().endsWith('.json'))
  } catch {
    throw Error('Uso: node tools/dyad/inventory.mjs ARQUIVO [--comum ID --destino ID --exportar NOVO.json [--incluir-avulsos]]')
  }
  const { comum, destino, exportar, 'incluir-avulsos':incluirAvulsos } = args.values
  let input
  try {
    const file = await open(args.positionals[0],'r')
    try {
      const stat = await file.stat()
      valid(stat.isFile() && stat.size <= maxBytes)
      input = await file.readFile()
    } finally { await file.close() }
  } catch { throw Error('Confira o arquivo de entrada e o limite de 128 MiB.') }
  const result = inspectBackup(input,exportar ? { comum,destino,incluirAvulsos } : undefined)
  if (exportar) {
    try {
      await writeFile(exportar,JSON.stringify(result.catalog,null,2) + '\n',{ flag:'wx',mode:0o600 })
    } catch { throw Error('Não foi possível criar o JSON. Escolha um arquivo novo numa pasta privada.') }
    result.report.exportado = true
    result.report.tipos_avulsos_para_revisao = result.catalog.tipos_servico.filter(t => t.avulso).length
  }
  process.stdout.write(JSON.stringify(result.report,null,2) + '\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  })
}
