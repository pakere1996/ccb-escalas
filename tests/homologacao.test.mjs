import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homologar, homologarColetivo } from '../tools/homologacao/conferencia.mjs'
import { propose } from '../src/lib/autoRoster.ts'
import { defaultSetup, profileFor } from '../src/lib/teamSetup.ts'
import { organistPostPlan } from '../src/lib/fixedSchedule.ts'

const cli=fileURLToPath(new URL('../tools/homologacao/fevereiro.mjs',import.meta.url))
const captured = {erros:[],avisos:['Exemplo privado'],pendencias:[],lacunas:[],resumo:{'Cadastro privado':true}}
const run=(input,args=[],env=process.env)=>spawnSync(process.execPath,[cli,...args],{
  env,input,encoding:'utf8',windowsHide:true,timeout:45000,
})

test('a conferência coletiva lê apenas a prévia de fevereiro da equipe com referência de janeiro',()=>{
  const {base,rotations}=fixture()
  const previous=base.som
  const ctx={previous,rules:rotations,access:{team:'som',custom:[],members:[]}}
  const plan=propose({team:'som',month:'2027-02',people:previous.people,rows:[],reserve:'',blocks:[]},
    previous,rotations,true,ctx.access,defaultSetup('som'))
  const inputs={som:{ctx,plan},porta:{ctx,plan}}
  const called=[]
  const totals=homologarColetivo(inputs,team=>{called.push(team);return captured},true)
  assert.deepEqual(called,['som'])
  assert.equal(totals.som.servicos,17)
  assert.equal(totals.som.divergenciasAgenda,0)
  assert.equal(totals.som.erros,0)
  assert.equal(totals.porta.erros,null)
  assert.equal(totals.porteiros.erros,null)
  assert.doesNotMatch(JSON.stringify(totals),/Fictício|privado|2027-/)
  ctx.previous={...previous,month:'2026-12'}
  assert.equal(homologarColetivo(inputs,()=>captured).som.erros,null)
})

function fixture() {
  const entry=(team,size)=>{
    const people=Array.from({length:size},(_,i)=>'Fictício '+team+' '+(i+1))
    const slots=team==='som'?[{post:'Oficial',name:people[0]}]:
      team==='porta'?[{post:'Principal',name:people[0]},{post:'Lateral',name:people[1]}]:
        [{post:'Central',name:people[0]}]
    if(team!=='porteiros')slots.push({post:'R.J.M.',name:people[2]})
    return {team,month:'2027-01',people,reserve:'',generated:true,
      rows:[{id:'jan',service:'Culto oficial',date:'2027-01-31',time:'19:30',slots}],
      blocks:[{id:'old',name:people[0],service:'',start:'2027-01-01',end:'2027-01-31',shift:'all'}]}
  }
  const base={som:entry('som',8),porta:entry('porta',12),porteiros:entry('porteiros',6)}
  base.porta.rows.push({id:'jan03',date:'2027-01-03',service:'Ensaio local + culto',time:'17:00 / 19:30',
    slots:base.porta.rows[0].slots.slice(0,2)})
  const pool=base.porteiros.people
  const gate={order:pool.slice(0,4),last:4}
  const rotations={
    som:base.som.people.map((name,i)=>({name,rjm:i<5,skipEdges:false,weekdays:[0,1,4,6],rehearsal:0,extra:0,meeting:0})),
    porta:base.porta.people.map((name,i)=>({name,rjm:i<6,weekdays:i===0?[1]:[0,1,4],principal:i!==11,
      lateral:true,solo:i!==11,rehearsal:i<8,limit:4})),
    porteiros:{month:'2027-01',cycles:{0:{...gate,fixed:pool[4]},1:gate,4:{...gate,fixed:pool[5]}},
      pairs:[pool.slice(0,2),pool.slice(2,4)],lastPair:1,pairForMeeting:true},
  }
  return {base,rotations}
}

test('fevereiro usa o histórico correto, datas independentes e não transfere bloqueios pontuais',()=>{
  const input=fixture()
  const before=structuredClone(input)
  const requests={}
  const totals=homologar(input,(team,request)=>{requests[team]=request;return captured})
  assert.deepEqual(input,before)
  assert.deepEqual(Object.keys(requests),['som','porta','porteiros'])
  assert.doesNotMatch(JSON.stringify(totals),/Fictício|privado|2027-/)
  for(const counts of Object.values(totals)){
    assert.equal(counts.divergenciasAgenda,0)
    assert.equal(counts.vagas,0)
    assert.equal(counts.erros,0)
    assert.equal(counts.alertas,1)
    assert.ok(Object.values(counts).every(Number.isInteger))
  }
  const {som,porta,porteiros}=requests
  assert.equal(totals.som.servicos,17)
  assert.equal(totals.som.designacoes,17)
  assert.equal(som.escala.length,13)
  assert.equal(som.escala.filter(line=>line[3]).length,4)
  assert.equal(som.ultimo_culto,input.base.som.people[0])
  assert.deepEqual(som.vespera,[input.base.som.people[2],input.base.som.people[0]])
  assert.equal(som.elegiveis.length,5)
  assert.equal(porta.agenda.length,16)
  assert.ok(porta.agenda.every(r=>r.data.startsWith('2027-02-')))
  assert.deepEqual(porta.anterior,{rjm:[input.base.porta.people[2]]})
  assert.equal(porta.equipe[input.base.porta.people[0]].dias.dom,false)
  assert.equal(porta.equipe[input.base.porta.people[0]].excecoes['2027-02-07'].rjm,true)
  assert.ok(porta.escala.some(r=>r.lateral.length===2))
  const practice=porta.escala.find(r=>r.servicos.includes('ensaio'))
  assert.ok([...practice.principal,...practice.lateral].includes(practice.ensaio))
  assert.equal(porteiros.agenda.length,17)
  assert.equal(porteiros.agenda.filter(r=>r.ensaio).length,1)
  assert.equal(porteiros.agenda.find(r=>r.data==='2027-02-04').vagas.patio,2)
  assert.equal(porteiros.agenda.find(r=>r.data==='2027-02-07'&&r.tipo==='culto').vagas.patio,3)
  assert.equal(porteiros.escala.find(r=>r.data==='2027-02-04').postos.patio.length,3)
  assert.deepEqual(porteiros.dupla,input.rotations.porteiros.pairs[1])
  assert.deepEqual(porteiros.ciclos.dom.ordem,input.rotations.porteiros.cycles[0].order)
  assert.deepEqual(porteiros.escala.filter(r=>r.tipo==='rjm').map(r=>r.postos.dupla),Array(4).fill(porteiros.dupla))
  assert.ok(!('indisponiveis' in porteiros))
  assert.equal(totals.porteiros.designacoes,58)
})

test('falhas de uma equipe não anulam as outras nem imprimem conteúdo privado',()=>{
  const input=fixture()
  input.base.som.month='2027-02'
  const totals=homologar(input,team=>team==='porta'?{incompleto:true,erros:['privado']}:
    {...captured,erros:['privado'],lacunas:['privado','privado']})
  assert.equal(totals.som.servicos,null)
  assert.equal(totals.porta.servicos,16)
  assert.equal(totals.porta.erros,null)
  assert.equal(totals.porteiros.erros,1)
  assert.equal(totals.porteiros.pendencias,2)
  assert.doesNotMatch(JSON.stringify(totals),/privado|Fictício/)
  delete input.rotations.porteiros
  const incomplete=homologar(input,()=>captured)
  assert.equal(incomplete.porteiros.erros,null)
  assert.equal(incomplete.porta.erros,0)
})

test('JSON inválido e caminhos ausentes fecham sem eco, detalhes de exceção ou falsa aprovação',()=>{
  for(const r of [run('{"conteudo":"privado",'),run('', ['--base','privado.json','--rotations','ausente.json'])]){
    assert.equal(r.status,2)
    assert.doesNotMatch(r.stdout+r.stderr,/conteudo|privado|ausente|SyntaxError|ENOENT/)
    for(const counts of Object.values(JSON.parse(r.stdout)))assert.ok(Object.values(counts).every(n=>n===null))
  }
})

test('assuntos são contagens por categoria fechada e não contêm fragmentos dos avisos',()=>{
  const totals=homologar(fixture(),()=>({
    erros:[],avisos:['2027-02-07 rjm de Nome privado repete o mês anterior.','privado','outro conteúdo privado'],
    pendencias:['Falta histórico de ensaio do mês anterior.'],lacunas:['Indisponibilidades não informadas.'],
  }),true)
  assert.deepEqual(totals.porta.assuntos.alertas,{repeticaoRjm:1,outros:2})
  assert.deepEqual(totals.porta.assuntos.pendencias,{historicoEnsaio:1})
  assert.deepEqual(totals.porteiros.assuntos.pendencias,{indisponibilidades:1})
  assert.doesNotMatch(JSON.stringify(totals),/privado|Fictício|2027-/)
})

const root=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'skills')
const available=['som','irmas-porta','porteiros'].every(t=>existsSync(join(root,'ccb-escala-'+t,'scripts','conferir.py')))
test('stdin executa os três conferidores locais sem refletir os nomes nem o relatório Python',
  {skip:available?false:'Instale os três conferidores operacionais para testar a integração local.'},()=>{
    const result=run('\uFEFF'+JSON.stringify(fixture()),['--assuntos'])
    // O conferidor de porteiros exige o titular fixo real dos domingos.
    // A equipe desta simulação é deliberadamente fictícia.
    assert.equal(result.status,1)
    assert.equal(result.stderr,'')
    assert.doesNotMatch(result.stdout,/Fictício|2027-|privado|\.py|Traceback/)
    const {som,porta,porteiros}=JSON.parse(result.stdout)
    assert.equal(som.erros,0)
    assert.equal(porta.erros,0)
    assert.equal(porta.pendencias,1)
    assert.equal(porteiros.pendencias,1)
    assert.equal(porta.assuntos.pendencias.historicoEnsaio,1)
    assert.equal(porteiros.assuntos.pendencias.indisponibilidades,1)
    assert.equal(porteiros.assuntos.alertas.chegadaAntecipada,1)
    assert.equal(porteiros.assuntos.alertasApp.chegadaAntecipada,1)
    assert.ok(porteiros.erros>=4)
  })

test('Organistas usa apenas fichas fictícias e duas habilitações separadas, sem interferir nos três conferidores',()=>{
  const input={team:'organistas',month:'2027-02',people:['Teste A','Teste B'],rows:[],blocks:[],reserve:'',organServices:['Culto','R.J.M.']}
  const {next}=organistPostPlan(input,defaultSetup('organistas'),true)
  next.profiles=input.people.map((name,i)=>({...profileFor(next,name),
    posts:['base-organistas-0',next.roles[0].posts[i+1].id]}))
  const {roster,vacancies}=propose(input,undefined,undefined,true,undefined,next)
  assert.equal(vacancies,0)
  assert.equal(roster.rows.length,16)
  for(const row of roster.rows.filter(r=>r.service==='Culto')){
    assert.deepEqual(row.slots,[{post:'Meia Hora',name:'Teste A'},{post:'Culto',name:'Teste B'}])
  }
  assert.equal(roster.rows.filter(r=>r.service==='R.J.M.'&&r.time==='10:00').length,4)
})
