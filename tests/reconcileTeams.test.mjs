import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { reconcile } from '../tools/conciliacao/reconcile.mjs'

const script = fileURLToPath(new URL('../tools/conciliacao/reconcile.mjs',import.meta.url))
const month='2027-01'
const nobody='NAO_MOSTRAR'
const names=['Fictício A','Fictício B','Fictício C','Fictício D','Fictício E']
const [first,second,third,fourth,fixed]=names
const secret='reg-12345'
function originals() {
  const roster=(team,people)=>({
    team,month,people,rows:[{
      id:secret,date:month+'-07',time:'19:30',service:'Culto',slots:[{post:'Oficial',name:first}],
    }],reserve:'',blocks:[],
  })
  const cycle=()=>({order:names.slice(0,4),last:2})
  return {
    base:{som:roster('som',[first,second]),porta:roster('porta',[first]),porteiros:roster('porteiros',names.slice())},
    rotations:{
      som:[first,second].map((name,i)=>({
        name,weekdays:[0,1,4],rjm:i===0,skipEdges:i!==0,rehearsal:0,meeting:1,extra:2,
      })),
      porta:[{name:first,weekdays:[1,4],principal:true,lateral:true,solo:true,rjm:false,rehearsal:false,limit:4}],
      porteiros:{month,cycles:{0:{...cycle(),fixed},1:cycle(),4:{...cycle(),fixed}},
        pairs:[[first,second],[third,first]],lastPair:1,pairForMeeting:true},
    },
  }
}
const run=(text,args=[])=>spawnSync(process.execPath,[script,...args],{input:text,encoding:'utf8',windowsHide:true})
const safe=value=>assert.doesNotMatch(value,/Fictício|NAO_MOSTRAR|reg-12345|@|Error:|\\Users\\/iu)

test('janeiro sem legado verifica quatro seções sem inferir histórico, pessoas de outras equipes ou vínculos',()=>{
  const input=originals()
  const before=structuredClone(input)
  const result=reconcile(input)
  assert.deepEqual(input,before)
  const {som,porta,porteiros,organistas}=result.equipes
  assert.equal(som.totais.pessoas,2)
  assert.equal(som.totais.habilitacoes_rjm,1)
  assert.equal(porta.totais.habilitacoes_rjm,0)
  assert.equal(porteiros.totais.perfis_rotacao,5)
  assert.equal(porteiros.totais.duplas,2)
  for(const team of [som,porta,porteiros]) {
    assert.equal(team.historico,null)
    assert.ok(Object.values(team.pendencias).every(n=>n===0))
  }
  assert.equal(organistas.totais,null)
  assert.equal(organistas.pendencias.sem_base,1)
  const cli=run(JSON.stringify(input))
  assert.equal(cli.status,0)
  assert.equal(cli.stderr,'')
  assert.deepEqual(JSON.parse(cli.stdout),result)
  safe(cli.stdout)
})

test('a mesma grafia nunca confirma a identidade e só a ausência explícita permite contar ausentes',()=>{
  const input=originals()
  input.dyad={som:[{id:secret,nome:first,rjm:true},{id:'2',nome:nobody,ativo:false}],porta:[],
    organistas:[{id:'3',nome:nobody}]}
  const {som,porta,porteiros,organistas}=reconcile(input).equipes
  const h=som.historico
  assert.equal(h.perfis_comparados,0)
  assert.deepEqual(h.campos,{})
  assert.equal(h.pendencias.grafias_em_comum,1)
  assert.equal(h.pendencias.somente_na_base,1)
  assert.equal(h.pendencias.somente_no_historico,1)
  assert.equal(h.pendencias.base_sem_comparacao,2)
  assert.equal(h.inativos,1)
  assert.equal(porta.historico.pendencias.somente_na_base,1)
  assert.equal(porteiros.historico,null)
  assert.equal(organistas.historico.registros,1)
  assert.equal(organistas.historico.pendencias.somente_no_historico,null)
  safe(JSON.stringify(reconcile(input)))
})

test('as comparações exigem posição e ID explícitos e separam ausências de conflito real por atributo',()=>{
  const input=originals()
  input.dyad={
    som:[{id:secret,nome:first,rjm:false,dias_semana_disponiveis:[4,0,1]}],
    porta:[{id:secret,nome:nobody,ativo:false,principal:true,lateral:false,ensaio:false,
      trabalha_sozinho:false,limite_convocacoes_mensal:3,dias_semana_disponiveis:[1,1,4]}],
    porteiros:[{id:3,nome:fixed,dias_ordem:[],dias_reforco:[0],dupla:false}],
  }
  input.confirmados={som:[{posicao:1,id:secret}],porta:[{posicao:1,id:secret}],porteiros:[{posicao:5,id:3}]}
  const {som,porta,porteiros}=reconcile(input).equipes
  assert.equal(som.historico.campos.rjm.divergencias,1)
  assert.deepEqual(som.historico.campos.dias_semana_disponiveis,{comparados:1,divergencias:0,sem_informacao:0})
  assert.equal(som.historico.campos.pular_extremos.sem_informacao,1)
  assert.equal(porta.historico.pendencias.grafia_divergente_em_confirmacao,1)
  assert.equal(porta.historico.pendencias.confirmacoes_com_inativo,1)
  assert.equal(porta.historico.campos.dias_semana_disponiveis.sem_informacao,1)
  for (const key of ['trabalha_sozinho','lateral','limite_convocacoes_mensal']) assert.equal(porta.historico.campos[key].divergencias,1)
  assert.equal(porta.historico.campos.ensaio.divergencias,0)
  assert.equal(porteiros.historico.campos.dias_ordem.comparados,1)
  assert.equal(porteiros.historico.campos.dias_reforco.divergencias,1)
  assert.equal(porteiros.historico.campos.dupla.divergencias,0)
  safe(JSON.stringify(reconcile(input)))
})

test('duplicidades, homônimos, nomes fora da base, índices e composição dos ciclos são pendências distintas',()=>{
  const input=originals()
  input.base.som.people.push(' FICTICIO  A ',second)
  input.base.som.rows[0].slots.push({name:nobody},{name:''})
  input.rotations.som[1].name='ficticio b'
  input.rotations.som.push({...input.rotations.som[0]})
  const gate=input.rotations.porteiros
  gate.cycles[1].order=[fixed,second,third,third]
  gate.pairs.push([second,first],[fourth,fourth])
  gate.lastPair=5
  input.dyad={som:[{id:secret,nome:first},{id:secret,nome:'FICTICIO A'}]}
  input.confirmados={som:[{posicao:1,id:secret}]}
  const {som,porteiros}=reconcile(input).equipes
  assert.equal(som.pendencias.homonimos_base,2)
  assert.equal(som.pendencias.repeticoes_base,1)
  assert.equal(som.pendencias.repeticoes_regras,1)
  assert.equal(som.pendencias.grafias_a_conferir,2)
  assert.equal(som.pendencias.escalados_fora_da_base,1)
  assert.equal(som.pendencias.postos_sem_nome,1)
  assert.equal(som.historico.pendencias.homonimos,1)
  assert.equal(som.historico.pendencias.ids_duplicados,1)
  assert.equal(som.historico.pendencias.confirmacoes_inconclusivas,1)
  assert.equal(som.historico.perfis_comparados,0)
  assert.equal(porteiros.totais.duplas_repetidas,1)
  for (const key of ['duplas_com_nome_repetido','indices_invalidos','ordens_repetidas','reforcos_incompativeis']) {
    assert.equal(porteiros.pendencias[key],1,key)
  }
})

test('Porteiros usa grafia única da própria base e registra a retomada da sequência sem inferir duplicação de cadastro',()=>{
  const input=originals()
  const gate=input.rotations.porteiros
  const variant='  FICTICIO  A '
  gate.pairs=[[variant,second],[third,fourth],[second,first],[third,fourth],[variant,second]]
  input.dyad={porteiros:[{id:secret,nome:first,dupla:true}]}
  const report=reconcile(input).equipes.porteiros
  assert.equal(report.totais.perfis_rotacao,5)
  assert.equal(report.totais.grafias_alternativas,1)
  assert.equal(report.totais.duplas,5)
  assert.equal(report.totais.duplas_distintas,2)
  assert.equal(report.totais.duplas_repetidas,3)
  assert.equal(report.totais.retomadas_em_sequencia,3)
  assert.ok(Object.values(report.pendencias).every(n=>n===0))
  assert.equal(report.historico.perfis_comparados,0)
  input.base.porteiros.people.push('FICTICIO A')
  const ambiguous=reconcile(input).equipes.porteiros
  assert.equal(ambiguous.totais.grafias_alternativas,0)
  assert.equal(ambiguous.pendencias.homonimos_base,1)
  assert.equal(ambiguous.pendencias.homonimos_regras,1)
  assert.equal(ambiguous.pendencias.sem_cadastro_exato,1)
})

test('uma confirmação duplicada, inexistente ou ambígua não produz equivalência',()=>{
  const input=originals()
  input.dyad={som:[{id:secret,nome:first},{id:2,nome:second}]}
  for(const matches of [
    [{posicao:1,id:secret},{posicao:1,id:2}],
    [{posicao:1,id:secret},{posicao:2,id:secret}],
    [{posicao:3,id:2},{posicao:1,id:33}],
  ]) {
    input.confirmados={som:matches}
    const h=reconcile(input).equipes.som.historico
    assert.equal(h.pendencias.confirmacoes_inconclusivas,2)
    assert.equal(h.perfis_comparados,0)
  }
})

test('a CLI recusa dados indevidos, competências incorretas e misturas de comuns ou equipes sem imprimir o conteúdo',()=>{
  for (const adjust of [
    x=>{ x.base.porta.month='2027-02' },
    x=>{ x.base.som.team='porta' },
    x=>{ x.confirmados={som:[{posicao:1,id:secret}]} },
    x=>{ x.dyad={som:[{nome:first,id:secret,cpf:nobody}]} },
    x=>{ x.dyad={som:[{nome:first,id:secret,comum_id:1}],porta:[{nome:first,id:secret,comum_id:2}]} },
  ]) {
    const input=originals()
    adjust(input)
    assert.throws(()=>reconcile(input),/Confira o formato/)
    const r=run(JSON.stringify(input))
    assert.equal(r.status,1)
    assert.equal(r.stdout,'')
    safe(r.stderr)
  }
  for (const r of [run('{"'+nobody+'":'),run('{}',[nobody])]) {
    assert.equal(r.status,1)
    assert.equal(r.stdout,'')
    safe(r.stderr)
  }
})
