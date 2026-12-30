import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { inspectBackup } from '../tools/dyad/inventory.mjs'
import { readCatalog } from '../src/lib/dyadCatalog.ts'

const script = fileURLToPath(new URL('../tools/dyad/inventory.mjs',import.meta.url))
const bytes = obj => Buffer.from(JSON.stringify(obj))
const selection = { comum:'1', destino:'00000000-0000-4000-8000-000000000001' }
const hidden = 'NAO_DIVULGAR'
function sample() {
  return {
    comum_congregacao: [{ id:1,nome:'Comum Modelo',ativo:true },{ id:2,nome:'Comum Modelo',ativo:true }],
    comum_cargo: [{ comum_id:1,cargo_id:10 },{ comum_id:1,cargo_id:11 },{ comum_id:2,cargo_id:12 }],
    funcoes: [{ id:10,nome:'Porta',ativo:true,descricao:hidden },{ id:11,nome:'Som',ativo:false,descricao:null },
      { id:12,nome:hidden,ativo:true,descricao:null }],
    postos: [{ id:20,funcao_id:10,nome:'Pátio',ativo:false },{ id:21,funcao_id:11,nome:'Mesa',ativo:true },
      { id:22,funcao_id:12,nome:hidden,ativo:true }],
    tipos_servico: [{ id:30,nome:'Culto',ativo:true },{ id:31,nome:'Ensaio',ativo:false },
      { id:32,nome:hidden,ativo:true },{ id:33,nome:'Avulso',ativo:false },{ id:34,nome:'Outro local',ativo:true }],
    dias_servico: [
      { id:40,comum_id:1,tipo_servico_id:30,dia_semana:0,ordinal:null,hora_inicio:'10:00:00',hora_fim:null,ativo:true },
      { id:41,comum_id:1,tipo_servico_id:31,dia_semana:6,ordinal:5,hora_inicio:null,hora_fim:'18:30',ativo:false },
      { id:42,comum_id:2,tipo_servico_id:32,dia_semana:1,ordinal:1,hora_inicio:'15:00',hora_fim:null,ativo:true },
    ],
    eventos: [{ id:50,comum_id:2,tipo:'Outro local',nome:hidden }],
    voluntarios: [{ id:60,nome:hidden,cpf:hidden,telefone:hidden,email:hidden,[hidden]:hidden }],
    necessidades_evento: [{ evento_id:50,posto_id:20,quantidade:1 }],
    escalas: [{ evento_id:50,voluntario_id:60 }],
    indisponibilidades: [{ justificativa:hidden }],
    trocas: [{ solicitante_id:60,status:hidden }],
    regras_rodizio: [{ ordem:hidden }],
    notificacoes: [{ mensagem:hidden,link:hidden }],
    avisos: [{ titulo:hidden,mensagem:hidden }],
    datas_bloqueadas: [{ motivo:hidden }],
  }
}

function dump(tables) {
  const encode = x => x === null ? '\\N' : x === true ? 't' : x === false ? 'f' : String(x)
  const sql = Object.entries(tables).map(([name,rows]) => {
    const fields = Object.keys(rows[0])
    return ['COPY "public"."' + name + '" (' + fields.map(f => '"' + f + '"').join(', ') + ') FROM stdin;',
      ...rows.map(r => fields.map(f => encode(r[f])).join('\t')), '\\.'].join('\r\n')
  })
  return Buffer.from(sql.join('\r\n') + '\r\n')
}

test('o inventário das 16 tabelas não exibe conteúdo, identificadores ou campos desconhecidos',() => {
  const result = inspectBackup(dump(sample()))
  assert.deepEqual(Object.keys(result),['report'])
  const report = result.report
  assert.equal(report.esquema,'português')
  assert.equal(report.tabelas_portugues,16)
  assert.equal(report.modelo_portugues,'relatorio_junho')
  assert.equal(report.referencias.relatorio_junho.campos_previstos,87)
  assert.equal(report.referencias.supabase_restaurado.tabelas_ausentes.length,7)
  assert.ok(!report.tabelas.escalas.campos_nao_observados.includes('hora_inicio_override'))
  assert.equal(report.tabelas.dias_servico.linhas,3)
  assert.equal(report.tabelas.voluntarios.campos_adicionais,1)
  assert.ok(report.tabelas.voluntarios.campos_nao_observados.includes('dias_semana_disponiveis'))
  assert.doesNotMatch(JSON.stringify(result),/NAO_DIVULGAR|Pátio|Comum Modelo|Avulso|Mesa|10:00/)
})

test('o esquema restaurado reconhece 23 tabelas e 163 campos sem expor os valores das configurações',() => {
  const source = sample()
  const fields = labels => Object.fromEntries(labels.split(' ').map(k => [k,hidden]))
  source.escalas = [fields('id comum_id dia_servico_id data tipo_servico_id is_extra status hora_inicio_override hora_fim_override observacoes atualizado_em')]
  source.voluntarios = [fields('id nome telefone email data_ingresso ativo funcao_principal_id turno_disponivel dias_semana_disponiveis cpf role is_admin comum_id trabalha_sozinho postos_selecionados tipos_servico_ids dias_semana_extra servicos_padrao_ids dias_servico_padrao_ids limite_convocacoes_mensal indisponibilidade_recorrente')]
  const additions = {
    comum_cargo:'id', tipos_servico:'descricao', eventos:'data hora_inicio hora_fim recorrencia ativo',
    necessidades_evento:'id', indisponibilidades:'id voluntario_id data_inicio data_fim comum_id',
    trocas:'id escala_origem_id escala_destino_id destinatario_id data_solicitacao',
    regras_rodizio:'id funcao_id data_inicio', notificacoes:'id voluntario_id lida created_at',
    avisos:'id data_inicio data_fim ativo', datas_bloqueadas:'id data comum_id evento_extra_id',
    dias_fixos:'id comum_id dia_semana hora_inicio tipo_servico_id ativo',
    escala_posto:'id escala_id posto_id cargo_id voluntario_id is_extra_alocacao',
    necessidades_cargo_dia_servico:'id dia_servico_id cargo_id quantidade atualizado_em',
    necessidades_dia_servico:'id dia_servico_id posto_id quantidade atualizado_em',
    servico_pontual_necessidades:'id servico_pontual_id posto_id cargo_id quantidade',
    servicos_pontuais:'id comum_id data tipo_servico_id hora_inicio hora_fim ativo atualizado_em',
    voluntario_posto:'id voluntario_id posto_id',
  }
  for (const [table,labels] of Object.entries(additions)) {
    source[table] = (source[table] ?? [{}]).map(r => ({...r,...fields(labels)}))
  }
  for (const [name,list] of Object.entries(source)) {
    if (!['necessidades_evento','notificacoes','trocas'].includes(name)) for (const row of list) row.criado_em = hidden
  }
  for (const input of [gzipSync(dump(source)),bytes(source)]) {
    const {report} = inspectBackup(input)
    assert.equal(report.modelo_portugues,'supabase_restaurado')
    assert.equal(report.tabelas_portugues,23)
    assert.deepEqual(report.referencias.supabase_restaurado,{
      tabelas_previstas:23,tabelas_observadas:23,tabelas_ausentes:[],campos_previstos:163,campos_observados:163,
    })
    assert.equal(report.referencias.relatorio_junho.campos_observados,82)
    assert.equal(report.tabelas.voluntarios.campos.length,22)
    assert.ok(report.tabelas.escala_posto.campos.includes('voluntario_id'))
    assert.ok(report.tabelas.escalas.campos.includes('hora_fim_override'))
    assert.ok(Object.values(report.tabelas).every(t => !t.campos_nao_observados.length && !t.campos_adicionais))
    assert.doesNotMatch(JSON.stringify(report),/NAO_DIVULGAR|Comum Modelo|Avulso|Pátio/)
  }
})

test('o leitor sinaliza evidência parcial ou mista e considera vínculos de tipos da estrutura restaurada',() => {
  assert.equal(inspectBackup(bytes({voluntarios:[{id:3}]})).report.modelo_portugues,'indeterminado')
  const legacy = sample()
  assert.equal(inspectBackup(bytes({...legacy,escala_posto:[]})).report.modelo_portugues,'misto')
  for (const name of ['dias_fixos','escalas','servicos_pontuais']) {
    const obj = {...legacy,[name]:[{comum_id:2,tipo_servico_id:33,observacoes:hidden}]}
    const result = inspectBackup(dump(obj),{...selection,incluirAvulsos:true})
    assert.deepEqual(result.catalog.tipos_servico.map(t=>t.id),['30','31'])
    assert.doesNotMatch(JSON.stringify(result),/NAO_DIVULGAR|Avulso/)
  }
})

test('inglês, misto, DDL sem dados, campos públicos e conteúdos SQL que não devem ser executados',() => {
  const english = readFileSync(new URL('../supabase/schema.sql',import.meta.url))
  const report = inspectBackup(english).report
  assert.equal(report.esquema,'inglês')
  assert.equal(report.modelo_portugues,null)
  assert.equal(report.referencias.github_junho.campos_observados,60)
  assert.equal(report.tabelas_ingles,7)
  assert.equal(Object.values(report.tabelas).reduce((sum,t) => sum+t.campos.length,0),60)
  assert.ok(Object.values(report.tabelas).every(t => t.linhas === null && !t.campos_adicionais && !t.campos_nao_observados.length))
  assert.equal(report.tabelas.profiles.linhas,null)
  const mixed = Buffer.concat([english,Buffer.from('\n' + [
    'CREATE FUNCTION demo() RETURNS void AS $f$',
    'COPY public.funcoes (nome) FROM stdin;',hidden,'\\.','$f$ LANGUAGE sql;',
    '/*','COPY public.funcoes (nome) FROM stdin;','*/',
    'COPY auth.users (id,secret) FROM stdin;','7\t'+hidden,'\\.',
    'COPY outro_schema.voluntarios (id) FROM stdin;','9','\\.',
    'COPY public.profiles (id,full_name) FROM stdin;','7\t'+hidden,'\\.',
    'DELETE FROM public.profiles;', '',
  ].join('\n')),dump(sample())])
  const result = inspectBackup(mixed)
  assert.equal(result.report.esquema,'misto')
  assert.equal(result.report.tabelas.profiles.linhas,1)
  assert.equal(result.report.tabelas.voluntarios.linhas,1)
  assert.equal(Object.keys(result.report.tabelas).length,23)
  assert.doesNotMatch(JSON.stringify(result),/NAO_DIVULGAR|secret/)
  assert.throws(() => inspectBackup(english,selection))
})

test('o relatório suprime metadados livres e distingue o esquema public de outros nomes',() => {
  const sql = [
    'COPY "PUBLIC".profiles (id) FROM stdin;','1','\\.',
    'SET search_path TO outro, public;', 'COPY voluntarios (nome) FROM stdin;',hidden,'\\.',
    'SET search_path=public;', 'COPY voluntarios (nome) FROM stdin;',hidden,'','\\.',
    'COPY public.'+hidden+' (id) FROM stdin;','1','\\.',
  ].join('\n')
  const result = inspectBackup(Buffer.from(sql))
  assert.deepEqual(Object.keys(result.report.tabelas),['voluntarios'])
  assert.equal(result.report.tabelas.voluntarios.linhas,2)
  const data = { [hidden]:[{[hidden]:hidden}], voluntarios:[{nome:hidden,[hidden]:hidden}] }
  const json = inspectBackup(bytes(data))
  assert.equal(json.report.tabelas.voluntarios.campos_adicionais,1)
  assert.doesNotMatch(JSON.stringify([result,json]),/NAO_DIVULGAR/)
})

test('COPY, gzip e JSON geram o mesmo catálogo de uma comum, sem descrever pessoas ou outra comum',() => {
  const source = sample()
  const data = dump(source)
  const sql = Buffer.from(data.toString().replace('Pátio','P\\303\\241tio'))
  const expected = inspectBackup(bytes(source),selection).catalog
  for (const input of [data, gzipSync(sql),bytes({ tables:source }),gzipSync(bytes({ public:source }))]) {
    const { catalog,report } = inspectBackup(input,selection)
    assert.deepEqual(catalog,expected)
    assert.equal(report.gzip,input[0] === 31)
    assert.equal(catalog.formato,'ccb-catalogo/v1')
    assert.equal(catalog.destino,selection.destino)
    assert.deepEqual(catalog.comum,{ id:'1',nome:'Comum Modelo',ativo:true })
    assert.equal(catalog.cargos.length,2)
    assert.equal(catalog.cargos[1].ativo,false)
    assert.deepEqual(catalog.cargos[0].postos,[{ id:'20',nome:'Pátio',ativo:false }])
    assert.deepEqual(catalog.tipos_servico.map(t => [t.id,t.ativo,t.avulso]),[['30',true,false],['31',false,false]])
    assert.deepEqual(catalog.dias_servico[0],{ id:'40',tipo_servico_id:'30',dia_semana:0,ordinal:null,
      hora_inicio:'10:00',hora_fim:null,ativo:true })
    assert.equal(catalog.dias_servico[1].ordinal,5)
    assert.equal(catalog.dias_servico[1].hora_inicio,null)
    assert.equal(catalog.dias_servico[1].ativo,false)
    assert.doesNotMatch(JSON.stringify(catalog),/NAO_DIVULGAR|Avulso|Outro local|telefone|descricao|voluntarios/)
  }
})

test('avulsos globais exigem opção específica e não revelam tipos ligados apenas a outra comum',() => {
  const data = sample()
  data.tipos_servico.push({ id:35,nome:hidden,ativo:true,comum_id:2 })
  const { catalog } = inspectBackup(bytes(data),{ ...selection,incluirAvulsos:true })
  assert.equal(catalog.tipos_servico.length,3)
  assert.deepEqual(readCatalog(JSON.stringify(catalog),selection.destino,'Comum Modelo'),catalog)
  assert.deepEqual(catalog.tipos_servico[2],{ id:'33',nome:'Avulso',ativo:false,avulso:true })
  assert.doesNotMatch(JSON.stringify(catalog),/NAO_DIVULGAR|Outro local/)
  const empty = sample()
  empty.dias_servico = []
  empty.postos = []
  const minimal = inspectBackup(bytes(empty),selection).catalog
  assert.deepEqual(minimal.tipos_servico,[])
  assert.deepEqual(minimal.cargos[0].postos,[])
})

test('o catálogo falha com dados incompletos, vínculos inconsistentes, horários inexatos ou campos sensíveis',() => {
  for (const change of [
    d => { delete d.funcoes },
    d => { d.funcoes[0].comum_id = 2 },
    d => { d.tipos_servico[0].comum_id = 2 },
    d => { delete d.postos[1].ativo },
    d => { d.postos[0].nome = hidden + '@example.invalid' },
    d => { d.funcoes[0].nome = '000.000.000-00' },
    d => { d.postos[0].nome = 'Turno (00) 00000-0000' },
    d => { d.funcoes[0].nome = 'Som:sb_secret_' + hidden },
    d => { d.tipos_servico[0].nome = 'Chave:token=' + hidden },
    d => { d.comum_congregacao[0].nome = hidden + '＠example.invalid' },
    d => { d.dias_servico[0].tipo_servico_id = 99 },
    d => { d.comum_cargo.push(d.comum_cargo[0]) },
    d => { d.funcoes.push(d.funcoes[0]) },
    d => { d.dias_servico[0].dia_semana = 7 },
    d => { d.dias_servico[0].ordinal = 0 },
    d => { d.dias_servico[0].hora_inicio = '19:30:07' },
    d => { d.dias_servico[0].hora_fim = '24:30:00' },
  ]) {
    const data = sample()
    change(data)
    assert.throws(() => inspectBackup(bytes(data),selection),e => !e.message.includes(hidden))
  }
  assert.throws(() => inspectBackup(bytes(sample()),{ ...selection,comum:'99' }))
})

test('arquivo inválido, gzip truncado, INSERT, CSV ou COPY incompleto não vazam trechos do arquivo',() => {
  for (const input of [
    '{ "cpf": ' + hidden, 'PGDMP' + hidden, 'INSERT INTO public.postos VALUES (' + hidden + ');',
    'COPY public.profiles (id) FROM stdin WITH CSV;\n' + hidden + '\n\\.',
    'COPY public.profiles (id) FROM stdin;\n' + hidden,
    'COPY public.profiles (id, email) FROM stdin;\n' + hidden + '\n\\.',
    gzipSync(dump(sample())).subarray(0,-2),
  ]) assert.throws(() => inspectBackup(Buffer.from(input)),e => !e.message.includes(hidden))
})

test('a CLI só cria um JSON novo sob comando completo e não sobrescreve arquivos',t => {
  const dir = mkdtempSync(join(tmpdir(),'ccb-dyad-fixture-'))
  t.after(() => rmSync(dir,{ recursive:true,force:true }))
  const input = join(dir,hidden + '.gz')
  const output = join(dir,'catalog.json')
  writeFileSync(input,gzipSync(dump(sample())))
  const run = (...args) => {
    const result = spawnSync(process.execPath,[script,input,...args],{ encoding:'utf8',windowsHide:true })
    assert.doesNotMatch(result.stdout + result.stderr,/NAO_DIVULGAR|Pátio|Comum Modelo|Outro local/)
    return result
  }
  assert.equal(run().status,0)
  assert.equal(run('--exportar',output).status,1)
  assert.equal(run('--incluir-avulsos').status,1)
  const args = ['--comum',selection.comum,'--destino',selection.destino,'--exportar',output,'--incluir-avulsos']
  const done = run(...args)
  assert.equal(done.status,0,done.stderr)
  assert.equal(JSON.parse(done.stdout).tipos_avulsos_para_revisao,1)
  const before = readFileSync(output,'utf8')
  assert.equal(JSON.parse(before).comum.id,selection.comum)
  assert.equal(run(...args).status,1)
  assert.equal(readFileSync(output,'utf8'),before)
})
