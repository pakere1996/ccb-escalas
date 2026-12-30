import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const teams = ['som','porta','porteiros','organistas']
const month = z.literal('2027-01')
const name = z.string().max(160).refine(s => /[\p{L}\p{N}]/u.test(s) && !s.includes('\0'))
const identity = z.union([z.string().regex(/^[a-z0-9_-]{1,80}$/i), z.number().int().nonnegative().safe()]).transform(String)
const days = z.array(z.number().int().min(0).max(6)).max(7)
const flag = z.boolean()
const index = z.number().int().min(1).max(128)
const weight = z.number().int().min(0).max(120)
const cycle = z.object({order:z.array(name).max(128),last:index,fixed:name.optional()}).strict()
const rotation = z.object({name,weekdays:days,rjm:flag})
const rotations = z.object({
  som:z.array(rotation.extend({skipEdges:flag,rehearsal:weight,meeting:weight,extra:weight}).strict()).max(128),
  porta:z.array(rotation.extend({principal:flag,lateral:flag,solo:flag,rehearsal:flag,limit:index.max(4)}).strict()).max(128),
  porteiros:z.object({
    month,cycles:z.object({0:cycle,1:cycle,4:cycle}).strict(),
    pairs:z.array(z.tuple([name,name])).max(128),lastPair:index,pairForMeeting:flag,
  }).strict(),
}).strict()

// Accept the private base directly. Keep only the fields required for counts.
// A monthly absence, an assignment or an empty slot grants no qualification.
const roster = team => z.object({
  team:z.literal(team),month,people:z.array(name).max(512),
  rows:z.array(z.object({slots:z.array(z.object({name:z.string().max(160)})).max(64)})).max(512),
})
const historical = z.object({
  id:identity,nome:name,comum_id:identity.optional(),
  ativo:flag,dias_semana_disponiveis:days,trabalha_sozinho:flag,
  limite_convocacoes_mensal:z.number().int().min(0).max(512),
  rjm:flag,principal:flag,lateral:flag,ensaio:flag,pular_extremos:flag,
  dias_ordem:days,dias_reforco:days,dupla:flag,
}).partial().required({id:true,nome:true}).strict()
const confirmed = z.object({posicao:z.number().int().min(1).max(512),id:identity}).strict()
const perTeam = item => z.object(Object.fromEntries(teams.map(t => [t,z.array(item).max(2048)]))).partial().strict()
const schema = z.object({
  base:z.object({som:roster('som'),porta:roster('porta'),porteiros:roster('porteiros')}).strict(),
  rotations,dyad:perTeam(historical).optional(),confirmados:perTeam(confirmed).optional(),
}).strict()

const fold = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').trim().replace(/\s+/gu,' ')
function counts(items) {
  const map = new Map()
  for (const item of items) map.set(item,(map.get(item)??0)+1)
  return map
}
const repeated = items => items.length - new Set(items).size
const collisions = map => [...map.values()].filter(n => n > 1).length
const different = (left,right) => [...left.keys()].filter(k => !right.has(k)).length

// A recurring person may appear in different cycles or pairs. Duplicates
// within one cycle or one pair are a different issue from repeated service.
function gate(input,people) {
  // Mirror fillPorteiros only within the original team. A name that differs
  // by accents/case/spacing is a spelling variant only with ONE local match.
  const source = new Map()
  for (const person of people) {
    const key = fold(person)
    source.set(key,source.has(key) ? null : person)
  }
  const variants = new Set()
  const records = new Map()
  const get = raw => {
    const person = source.get(fold(raw)) || raw
    if (person!==raw) variants.add(raw)
    if (!records.has(person)) records.set(person,{name:person,dias_ordem:[],dias_reforco:[],dupla:false})
    return records.get(person)
  }
  const pairs = input.pairs.filter(p=>fold(p[0])!==fold(p[1])).map(p=>JSON.stringify(p.map(fold).sort()))
  const period = pairs.findIndex((_,i)=>i>0 && pairs.slice(i).every((pair,j)=>pair===pairs[j]))
  const pending = {
    ordens_repetidas:0,reforcos_incompativeis:0,ordens_fora_do_padrao:0,
    indices_invalidos:Number(input.lastPair>input.pairs.length),
    duplas_com_nome_repetido:input.pairs.length-pairs.length,
  }
  const patio = input.cycles[0].fixed
  for (const day of [0,1,4]) {
    const c = input.cycles[day]
    const order = c.order.map(fold)
    pending.ordens_repetidas += repeated(order)
    pending.ordens_fora_do_padrao += Number(order.length!==4)
    pending.indices_invalidos += Number(c.last>order.length)
    if ((day===1 ? !!c.fixed : !c.fixed) || c.fixed && order.includes(fold(c.fixed))
        || patio && order.includes(fold(patio))) pending.reforcos_incompativeis++
    for (const profile of new Set(c.order.map(get))) profile.dias_ordem.push(day)
    if (c.fixed) get(c.fixed).dias_reforco.push(day)
  }
  for (const pair of input.pairs) for (const person of pair) get(person).dupla=true
  return {rules:[...records.values()],pending,totals:{
    grafias_alternativas:variants.size,duplas:input.pairs.length,duplas_distintas:new Set(pairs).size,
    duplas_repetidas:repeated(pairs),retomadas_em_sequencia:period>0 && pairs.length===input.pairs.length ? pairs.length-period : 0,
  }}
}

function ruleData(team,input,people) {
  if (team==='porteiros') return gate(input,people)
  const rules = input.map(p=>({
    name:p.name,dias_semana_disponiveis:p.weekdays,rjm:p.rjm,
    ...(team==='som' ? {pular_extremos:p.skipEdges} : {
      trabalha_sozinho:p.solo,limite_convocacoes_mensal:p.limit,principal:p.principal,lateral:p.lateral,ensaio:p.rehearsal,
    }),
  }))
  return {rules,pending:{
    dias_repetidos:input.filter(p=>repeated(p.weekdays)).length,
    sem_dias_nem_rjm:input.filter(p=>!p.weekdays.length && !p.rjm).length,
    ...(team==='porta'?{sem_posto_nem_rjm:input.filter(p=>!p.rjm && !p.lateral && !(p.principal && p.solo)).length}:{}),
  }}
}

const equal = (a,b) => Array.isArray(a) ? a.slice().sort().join(',')===b.slice().sort().join(',') : a===b

function history(people,rules,old,review) {
  if (!old) {
    if (review.length) throw Error()
    return null
  }
  const byId = counts(old.map(p=>p.id))
  const oldNames = counts(old.map(p=>fold(p.nome)))
  const known = people && counts(people.map(fold))
  const ruleNames = counts(rules.map(p=>fold(p.name)))
  const positions = counts(review.map(r=>r.posicao))
  const selected = counts(review.map(r=>r.id))
  const result = {
    registros:old.length,ativos:old.filter(p=>p.ativo===true).length,inativos:old.filter(p=>p.ativo===false).length,
    confirmacoes_recebidas:review.length,perfis_comparados:0,
    pendencias:{
      homonimos:collisions(oldNames),ids_duplicados:old.length-byId.size,
      sem_estado:old.filter(p=>p.ativo===undefined).length,
      somente_na_base:known?different(known,oldNames):null,
      somente_no_historico:known?different(oldNames,known):null,
      grafias_em_comum:known?known.size-different(known,oldNames):null,
      confirmacoes_inconclusivas:0,grafia_divergente_em_confirmacao:0,confirmacoes_com_inativo:0,
      dias_repetidos:old.filter(p=>[p.dias_semana_disponiveis,p.dias_ordem,p.dias_reforco].some(v=>v && repeated(v))).length,
    },
    campos:{},
  }
  // No implicit matching, even if there is exactly one identical name.
  // Match only an explicitly supplied base position and an unambiguous old ID.
  for (const {posicao,id} of review) {
    const person = people?.[posicao-1]
    const row = old.find(p=>p.id===id)
    const rule = rules.find(p=>p.name===person)
    if (!person || !row || !rule || positions.get(posicao)!==1 || selected.get(id)!==1 || byId.get(id)!==1
      || known.get(fold(person))!==1 || ruleNames.get(fold(person))!==1) {
      result.pendencias.confirmacoes_inconclusivas++
      continue
    }
    result.perfis_comparados++
    if (fold(row.nome)!==fold(person)) result.pendencias.grafia_divergente_em_confirmacao++
    if (row.ativo===false) result.pendencias.confirmacoes_com_inativo++
    for (const [field,value] of Object.entries(rule)) {
      if (field==='name') continue
      const totals = result.campos[field] ??= {comparados:0,divergencias:0,sem_informacao:0}
      if (row[field]===undefined || Array.isArray(value) && (repeated(value)||repeated(row[field]))) totals.sem_informacao++
      else {
        totals.comparados++
        if (!equal(value,row[field])) totals.divergencias++
      }
    }
  }
  result.pendencias.historico_sem_comparacao=old.length-result.perfis_comparados
  result.pendencias.base_sem_comparacao=people ? people.length-result.perfis_comparados : null
  return result
}

function inspectTeam(team,data) {
  const base = data.base[team]
  const old = data.dyad?.[team]
  const review = data.confirmados?.[team] ?? []
  if (!base) return {totais:null,pendencias:{sem_base:1},historico:history(null,[],old,review)}
  const {rules,pending,totals:gateTotals} = ruleData(team,data.rotations[team],base.people)
  const people = new Set(base.people)
  const order = new Set(rules.map(p=>p.name))
  const all = base.rows.flatMap(r=>r.slots.map(s=>s.name))
  const assigned = new Set(all.filter(s=>s.trim()))
  const groups = counts(base.people.map(fold))
  const planned = counts(rules.map(p=>fold(p.name)))
  const totals = {
    pessoas:base.people.length,perfis_rotacao:rules.length,
    servicos:base.rows.length,designacoes:all.filter(n=>n.trim()).length,
    ...(team==='porteiros'?gateTotals:
      {habilitacoes_rjm:rules.filter(r=>r.rjm).length}),
  }
  return {
    totais:totals,
    pendencias:{
      repeticoes_base:base.people.length-people.size,homonimos_base:collisions(groups),
      repeticoes_regras:rules.length-order.size,homonimos_regras:collisions(planned),
      sem_regra_exata:different(people,order),sem_cadastro_exato:different(order,people),
      grafias_a_conferir:[...people].filter(n=>!order.has(n)&&planned.has(fold(n))).length,
      escalados_fora_da_base:different(assigned,people),escalados_sem_regra:different(assigned,order),
      postos_sem_nome:all.filter(n=>!n.trim()).length,
      ...pending,
    },
    historico:history(base.people,rules,old,review),
  }
}

export function reconcile(input) {
  try {
    const data = schema.parse(input)
    const rows = Object.values(data.dyad??{}).flat()
    if (new Set(rows.map(r=>r.comum_id)).size>1) throw Error()
    return {formato:'ccb-conciliacao/v1',mes:'2027-01',
      equipes:Object.fromEntries(teams.map(team=>[team,inspectTeam(team,data)]))}
  } catch {
    // Neither validation details nor a source value can reach the terminal.
    throw Error('Confira o formato, a comum e a referência de janeiro de 2027.')
  }
}

async function main() {
  if (process.argv.length!==2) throw Error()
  const chunks=[]
  let bytes=0
  for await (const chunk of process.stdin) {
    bytes+=chunk.length
    if (bytes>8*1024*1024) throw Error()
    chunks.push(chunk)
  }
  const text = new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks))
  const result = reconcile(JSON.parse(text))
  process.stdout.write(JSON.stringify(result)+'\n')
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(()=>{
    process.stderr.write('Entrada inválida. Confira os objetos de janeiro e a projeção opcional.\n')
    process.exitCode=1
  })
}
