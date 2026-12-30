import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { propose } from '../../src/lib/autoRoster.ts'
import { rehearsalOwner } from '../../src/lib/autoPorta.ts'
import { meeting, normalizeRoster, rehearsal, serviceOrder } from '../../src/lib/draft.ts'
import { effectiveServices, selectedRules } from '../../src/lib/serviceAccess.ts'
import { RJM, serviceKey } from '../../src/lib/services.ts'
import { defaultSetup } from '../../src/lib/teamSetup.ts'

const january = '2027-01'
const month = '2027-02'
const skills = {som:'ccb-escala-som', porta:'ccb-escala-irmas-porta', porteiros:'ccb-escala-porteiros'}
const weekday = date => new Date(date+'T00:00:00Z').getUTCDay()
const weekdays = ['dom','seg','ter','qua','qui','sex','sab']
const names = row => row.slots.map(slot=>slot.name).filter(Boolean)
const pair = roster => roster.reserve ? roster.reserve.trim().split(/\s+e\s+/i) : []

// Agenda de referência de fevereiro de 2027, independente do gerador.
// Nenhum adiamento, serviço avulso ou impedimento de janeiro é transportado.
function calendar(team) {
  const rows = ['01','04','07','08','11','14','15','18','21','22','25','28'].map(day=>({
    date:month+'-'+day, service:day==='07'?rehearsal:'Culto', time:day==='07'?'17:00 / 19:30':'19:30',
  }))
  for(const day of ['07','14','21','28'])rows.push({date:month+'-'+day,service:RJM,time:'10:00'})
  if(team!=='porta')rows.push({date:month+'-06',service:meeting,time:'14:00'})
  return rows.sort(serviceOrder)
}

const event = row => [row.date,serviceKey(row.service),row.time].join('|')
function differences(expected,rows) {
  const missing = new Set(expected.map(event))
  const unexpected = rows.filter(r=>!missing.delete(event(r)))
  return missing.size+unexpected.length
}

function sound({roster,previous,rules}) {
  const last = previous.rows.filter(r=>['Culto',rehearsal].includes(r.service)).at(-1)
  const escala = roster.rows.filter(r=>r.service!==RJM).map(row=>[
    row.date,row.service,row.slots.find(s=>s.post==='Oficial')?.name||null,null,
  ])
  for(const row of roster.rows.filter(r=>r.service===RJM)){
    const person = row.slots.find(s=>s.post===RJM)?.name||null
    const same = escala.find(r=>r[0]===row.date&&r[3]===null)
    if(same)same[3]=person
    else escala.push([row.date,RJM,null,person])
  }
  return {
    mes:month, equipe:roster.people, extras:roster.reserve, escala,
    elegiveis:rules.som.filter(p=>p.rjm&&roster.people.includes(p.name)).map(p=>p.name),
    ultimo_culto:last?.slots.find(s=>s.post==='Oficial')?.name,
    vespera:previous.rows.filter(r=>r.date===january+'-31').flatMap(names),
  }
}

function doors({roster,previous,rules,access,expected}) {
  const equipe = Object.fromEntries(roster.people.map(name=>{
    const p = rules.porta.find(m=>m.name===name)
    if(!p)return [name,{}]
    // O domingo da ficha se refere ao culto da noite. A R.J.M. é independente.
    const excecoes = Object.fromEntries(expected.filter(r=>r.service===RJM).map(r=>[r.date,{rjm:p.rjm}]))
    return [name,{
      dias:Object.fromEntries(weekdays.map((day,i)=>[day,p.weekdays.includes(i)])),excecoes,
      principal:p.principal,lateral:p.lateral,sozinha:p.solo,rjm:p.rjm,ensaio:p.rehearsal,limite:p.limit,
    }]
  }))
  const anterior = {}
  const rjm = previous.rows.filter(r=>r.service===RJM).flatMap(names)
  if(rjm.length)anterior.rjm=rjm
  // As duas titulares de um culto não comprovam quem atendeu o ensaio anterior.
  const practice = previous.rows.flatMap(r=>r.service==='Ensaio local'?names(r):
    r.service===rehearsal?r.slots.filter(s=>serviceKey(s.post)==='Ensaio local'&&s.name).map(s=>s.name):[])
  if(practice.length)anterior.ensaio=practice
  const services = row => row.service===RJM?['rjm']:row.service===rehearsal?['culto','ensaio']:['culto']
  const block = row => ({data:row.date,turno:row.time,servicos:services(row)})
  const agenda = expected.map(block)
  const escala = roster.rows.map(row=>({
    ...block(row),
    principal:row.slots.filter(s=>s.post==='Principal'&&s.name).map(s=>s.name),
    lateral:row.slots.filter(s=>['Lateral','Lateral (apoio)'].includes(s.post)&&s.name).map(s=>s.name),
    rjm:row.slots.filter(s=>s.post===RJM&&s.name).map(s=>s.name),
    ensaio:rehearsalOwner(row,rules.porta,roster.blocks,access)||null,
  }))
  return {mes:month,equipe,anterior,agenda,escala}
}

function gates({roster,rules,expected}) {
  const {cycles,pairs,lastPair} = rules.porteiros
  const ciclos = {duplas:{ordem:pairs,ultimo:lastPair}}
  for(const i of [0,1,4])ciclos[weekdays[i]]={ordem:cycles[i].order,ultimo:cycles[i].last}
  const dupla = pair(roster)
  const block = row => ({
    data:row.date,turno:row.service===RJM?'manha':row.service===meeting?'tarde':'noite',
    tipo:row.service===RJM?'rjm':row.service===meeting?'encarregados':'culto',
  })
  const agenda = expected.map(row=>({
    ...block(row),ensaio:row.service===rehearsal,
    // Quinta tem dois postos regulares no pátio antes do reforço adicional.
    vagas:row.service===RJM?{dupla:2}:row.service===meeting?{patio:2}:
      {central:1,lateral:1,patio:weekday(row.date)===0?3:2},
  }))
  const escala = roster.rows.map(row=>{
    const at = post => row.slots.filter(s=>s.post===post&&s.name).map(s=>s.name)
    return {...block(row),postos:row.service===RJM?{dupla}:{
      central:at('Central'),lateral:at('Lateral/banheiro'),patio:at('Pátio'),
    }}
  })
  // Sem os avisos de fevereiro não afirmar indisponibilidades conferidas,
  // nem confirmar instrução de chegada antecipada a partir do horário do culto.
  return {mes:month,dupla,ciclos,agenda,escala}
}

const adapters = {som:sound,porta:doors,porteiros:gates}
function simulate(team,{base,rotations}) {
  const source = base[team]
  if(source.team!==team||source.month!==january||!source.rows.length||!source.people.length||
    source.rows.some(r=>!r.date.startsWith(january+'-')))throw Error()
  // O gerador privado usa o mês do ciclo como marco de calendário inclusive
  // nas outras equipes. Não carregar nomes ou permissões de outra equipe.
  const local = {som:[],porta:[],porteiros:{month:january},[team]:rotations[team]}
  if(local.porteiros.month!==january||!Array.isArray(local.som)||!Array.isArray(local.porta))throw Error()
  const previous = normalizeRoster(source,true)
  const input = {team,month,people:previous.people,rows:[],reserve:'',blocks:[]}
  const access = effectiveServices({team,custom:[],members:[]},input.people,local)
  const rules = selectedRules(local,access)
  const plan = propose(input,previous,rules,true,access,defaultSetup(team))
  const expected = calendar(team)
  return {plan,payload:adapters[team]({roster:plan.roster,previous,rules,access,expected}),expected}
}

function check(team,payload) {
  const cwd = join(process.env.CODEX_HOME||join(homedir(),'.codex'),'skills',skills[team])
  const args = ['-I','-B','-X','utf8','scripts/conferir.py']
  const options = {cwd,input:JSON.stringify(payload),encoding:'utf8',timeout:15000,windowsHide:true,stdio:'pipe'}
  let result = spawnSync('python',args,options)
  if(result.error?.code==='ENOENT')result=spawnSync('python3',args,options)
  if(result.error||result.status!==0)throw Error()
  return JSON.parse(result.stdout)
}

// Só emitir chaves literais desta lista, nunca pedaços de texto, datas ou nomes
// capturados dos relatórios privados. Somar uma categoria por mensagem.
const topics = [
  ['historicoEnsaio', /Falta histórico de ensaio do mês anterior/i],
  ['historicoRjm', /Falta histórico de rjm do mês anterior/i],
  ['ensaioSemTitular', /falta identificar quem atende ensaio|titular habilitada para o ensaio/i],
  ['repeticaoRjm', /rjm de .+ repete o mês anterior|atendeu a R\.J\.M\. no mês anterior/i],
  ['repeticaoEnsaio', /ensaio de .+ repete o mês anterior/i],
  ['chegadaAntecipada', /registrar chegada antecipada para o ensaio|chegar mais cedo para o ensaio/i],
  ['indisponibilidades', /indisponibilidades não informadas/i],
  ['disponibilidade', /confirmar disponibilidade|disponibilidade a confirmar|^a confirmar ·/i],
  ['acompanhamento', /confirmar se pode ficar sozinha|acompanhante/i],
  ['habilitacao', /confirmar habilitação|sem habilitação|confira a habilitação/i],
  ['agenda', /agenda independente|fora da agenda|fora do mês|serviços e postos previstos manualmente/i],
  ['escalaAusente', /sem escala|escala vazia/i],
  ['grafia', /grafia/i],
  ['cultosSucessivos', /em dois cultos sucessivos/i],
  ['diasConsecutivos', /em dias consecutivos/i],
  ['equilibrio', /diferença maior que um dia entre as cargas/i],
  ['reservaExtras', /responsável pelos extras|reserva de extras/i],
  ['distribuicaoRjm', /contemplar todas as elegíveis/i],
  ['duplaMensal', /dupla mensal|sequência de duplas/i],
  ['ciclos', /sem ordem e índice|previsto para .+ conferir troca|rotação do pátio|rodízio deste dia/i],
  ['mocidade', /exceção registrada para a mocidade/i],
  ['cobertura', /equipe além do previsto|vagas? |confirmar cobertura|tamanho da equipe regular|confirme os postos/i],
]
function classify(messages) {
  const counts={}
  for(const message of messages){
    const key=typeof message==='string'&&topics.find(([,pattern])=>pattern.test(message))?.[0]||'outros'
    counts[key]=(counts[key]??0)+1
  }
  return counts
}

// Nunca retransmitir a saída bruta, os argumentos, caminhos ou exceções.
// null diferencia uma conferência incompleta de uma contagem igual a zero.
export function homologar(input,checker=check,describe=false) {
  return summarise(team=>simulate(team,input),checker,describe)
}

// As prévias vêm da mesma geração exibida no aplicativo coletivo. Reusar
// os adaptadores sem substituir as regras da equipe pelas do painel privado.
export function homologarColetivo(previews,checker=check,describe=false) {
  return summarise(team=>{
    const {plan,ctx:{previous,rules,access}}=previews[team]
    if(plan.roster.team!==team||plan.roster.month!==month||
       previous.team!==team||previous.month!==january||!previous.rows.length)throw Error()
    const expected=calendar(team)
    const payload=adapters[team]({roster:plan.roster,previous,rules,access,expected})
    return {plan,payload,expected}
  },checker,describe)
}

function summarise(simulation,checker,describe) {
  const result = {}
  for(const team of Object.keys(skills)){
    const counts = result[team] = {servicos:null,designacoes:null,vagas:null,divergenciasAgenda:null,
      alertasApp:null,erros:null,alertas:null,pendencias:null}
    try {
      const {plan,payload,expected} = simulation(team)
      const {rows} = plan.roster
      counts.servicos=rows.length
      counts.designacoes=plan.assigned
      counts.vagas=plan.vacancies
      counts.divergenciasAgenda=differences(expected,rows)
      counts.alertasApp=plan.warnings.length
      const report=checker(team,payload)
      const missing=team==='porta'?report.pendencias:team==='porteiros'?report.lacunas:[]
      if(report.incompleto||![report.erros,report.avisos,missing].every(Array.isArray))continue
      counts.erros=report.erros.length
      counts.alertas=report.avisos.length
      counts.pendencias=missing.length
      if(describe)counts.assuntos={
        alertas:classify(report.avisos),pendencias:classify(missing),alertasApp:classify(plan.warnings),
      }
    } catch {
      // Prosseguir com as demais equipes sem imprimir dados do relatório.
    }
  }
  return result
}
