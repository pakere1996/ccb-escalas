import test from 'node:test'
import assert from 'node:assert/strict'
import { handleApi } from '../tools/private/worker.mjs'

const origin = 'https://teste.invalid'
const owner = { 'oai-authenticated-user-id': 'conta-ficticia' }
const json = { 'Content-Type': 'application/json; charset=utf-8' }
const initial = { ...json, 'X-CCB-Import': 'initial' }
const editor = { ...owner, ...json, Origin: origin, 'X-CCB-Editor': '1' }
const create = { ...editor, 'If-None-Match': '*' }
const path = '/api/draft/som/2027-01'
const teams = ['som', 'porta', 'porteiros']
const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

function roster(team = 'som', month = '2027-01') {
  return {
    team, month, people: ['Pessoa de teste'], reserve: '',
    rows: [{
      id: 'a', date: month + '-12', service: 'Serviço de teste', time: '17:00 / 19:30',
      slots: [{ post: 'Posto de teste', name: '' }, { post: 'Segundo posto', name: 'Pessoa de teste' }],
    }, {
      id: 'b', date: month + '-20', service: 'Sem horário', time: '', slots: [],
    }],
    blocks: [{ id: 'c', name: 'Pessoa de teste', start: month + '-01', end: month + '-05', shift: 'night', service: '' }],
  }
}
const base = () => Object.fromEntries(teams.map(team => [team, roster(team)]))

function mock() {
  const files = new Map()
  let revision = 0
  return {
    files,
    async get(key) {
      const file = files.get(key)
      if (!file) return null
      return { ...file, body: file.body.slice() }
    },
    async put(key, bytes, { onlyIf, httpMetadata }) {
      const previous = files.get(key)
      if (onlyIf.etagDoesNotMatch === '*') {
        if (previous) return null
      } else if (!previous || onlyIf.etagMatches !== previous.etag) return null
      const etag = 'revision-' + ++revision
      const file = { etag, httpEtag: '"' + etag + '"', body: bytes.slice(), httpMetadata }
      files.set(key, file)
      return file
    },
  }
}

async function call(bucket, pathname, method = 'GET', headers = {}, data) {
  const body = data === undefined || data instanceof Uint8Array || typeof data === 'string' ? data : JSON.stringify(data)
  const request = new Request(origin + pathname, { method, headers, body })
  const response = await handleApi(request, { BUCKET: bucket })
  assert.match(response.headers.get('Cache-Control'), /no-store/)
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false)
  return response
}

test('a base inicial é imutável e fica separada dos rascunhos de cada equipe', async () => {
  const bucket = mock()
  assert.equal((await call(bucket, '/api/base')).status, 404)
  const created = await call(bucket, '/api/import/base', 'POST', initial, base())
  assert.equal(created.status, 200)
  const changed = base()
  changed.som.reserve = 'Alteração'
  assert.equal((await call(bucket, '/api/import/base', 'POST', initial, changed)).status, 412)
  assert.equal((await call(bucket, '/api/base', 'PUT', create, changed)).status, 405)
  for (const headers of [owner, {}]) {
    const result = await call(bucket, '/api/base', 'GET', headers)
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('ETag'), created.headers.get('ETag'))
    assert.equal(result.headers.get('Content-Type'), 'application/json')
    assert.deepEqual(await result.json(), base())
  }
  assert.deepEqual([...bucket.files.keys()], ['base.json'])
})

test('o serviço pode importar uma vez cada PNG e fazer a leitura de volta', async () => {
  const bucket = mock()
  const headers = { ...initial, 'Content-Type': 'image/png' }
  assert.equal((await call(bucket, '/api/import/som', 'POST', initial, picture)).status, 415)
  assert.equal((await call(bucket, '/api/import/som', 'POST', headers, 'PNG')).status, 400)
  for (const team of teams) {
    const route = '/api/import/' + team
    const created = await call(bucket, route, 'POST', headers, picture)
    assert.equal(created.status, 200)
    assert.equal((await call(bucket, route, 'POST', headers, picture)).status, 412)
    const result = await call(bucket, '/api/image/' + team)
    assert.equal(result.headers.get('Content-Type'), 'image/png')
    assert.equal(result.headers.get('ETag'), created.headers.get('ETag'))
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), picture)
  }
})

test('carga exige o serviço já autenticado pelo Dispatch e rejeita origens e identidade do editor', async () => {
  const bucket = mock()
  for (const headers of [json, { ...initial, Origin: origin }, { ...initial, ...owner },
    { ...initial, Origin: 'null' }, { ...initial, 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await call(bucket, '/api/import/base', 'POST', headers, base())).status, 403)
  }
  assert.equal(bucket.files.size, 0)
})

test('somente o proprietário autenticado pode gravar a partir da mesma origem com versão explícita', async () => {
  const bucket = mock()
  for (const headers of [{ ...create, 'oai-authenticated-user-id': ' ' }, { ...create, Origin: origin + '.invalid' },
    { ...create, 'Sec-Fetch-Site': 'cross-site' }, { ...create, 'X-CCB-Editor': '2' }]) {
    assert.equal((await call(bucket, path, 'PUT', headers, roster())).status, 403)
  }
  for (const key of ['Origin', 'X-CCB-Editor', 'oai-authenticated-user-id']) {
    const headers = { ...create }
    delete headers[key]
    assert.equal((await call(bucket, path, 'PUT', headers, roster())).status, 403)
  }
  assert.equal((await call(bucket, path, 'PUT', editor, roster())).status, 428)
  for (const condition of [{ 'If-Match': '*' }, { 'If-Match': 'W/"v"' }, { 'If-Match': '"v1", "v2"' },
    { 'If-None-Match': '"v"' }, { 'If-Match': '"v"', 'If-None-Match': '*' }]) {
    assert.equal((await call(bucket, path, 'PUT', { ...editor, ...condition }, roster())).status, 400)
  }
  assert.equal((await call(bucket, path, 'PUT', { ...create, 'Content-Type': 'text/plain' }, roster())).status, 415)
  assert.equal((await call(bucket, path, 'PUT', { ...editor, 'If-Match': '"v1"' }, roster())).status, 412)
  assert.equal(bucket.files.size, 0)
})

test('o segundo editor recebe 412 em caso de conflito sem perder a versão salva', async () => {
  const bucket = mock()
  assert.equal((await call(bucket, path)).status, 404)
  const first = await call(bucket, path, 'PUT', create, roster())
  assert.equal(first.status, 200)
  assert.equal((await call(bucket, path, 'PUT', create, roster())).status, 412)
  const read = await call(bucket, path, 'GET', owner)
  const etag = read.headers.get('ETag')
  assert.match(etag, /^".+"$/)
  assert.equal(first.headers.get('ETag'), etag)
  assert.deepEqual(await read.json(), roster())
  const update = { ...editor, 'If-Match': etag }
  const edits = ['Reserva 1', 'Reserva 2'].map(reserve => ({ ...roster(), reserve }))
  const responses = await Promise.all(edits.map(data => call(bucket, path, 'PUT', update, data)))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 412])
  const winner = responses.findIndex(r => r.status === 200)
  const latest = await call(bucket, path)
  assert.notEqual(latest.headers.get('ETag'), etag)
  assert.equal(latest.headers.get('ETag'), responses[winner].headers.get('ETag'))
  assert.deepEqual(await latest.json(), edits[winner])
  assert.deepEqual([...bucket.files.keys()], ['drafts/som/2027-01.json'])
  for (const team of teams) {
    assert.equal((await call(bucket, '/api/draft/' + team + '/2028-02', 'PUT', create, roster(team, '2028-02'))).status, 200)
  }
})

test('a API limita rotas, tamanho, competência, datas e campos de todos os níveis', async () => {
  const bucket = mock()
  for (const invalid of ['/api/image/x', '/api/image/som.png', '/api/import/base.json', '/api/draft/x/2027-01',
    '/api/draft/som/2027-13', '/api/draft/som/2027-00', '/api/draft/som/2027-1', '/api/draft/som/2027-01/extra']) {
    assert.equal((await call(bucket, invalid)).status, 404)
  }
  for (const invalid of ['{', new Uint8Array([255]), {}, roster('porta'), roster('som', '2027-02')]) {
    assert.equal((await call(bucket, path, 'PUT', create, invalid)).status, 400)
  }
  for (const change of [
    obj => obj.extra = true, obj => obj.people = [''], obj => obj.reserve = 'x'.repeat(513),
    obj => obj.rows[0].extra = 1, obj => obj.rows[0].date = '2027-02-01', obj => obj.rows[0].time = '24:10',
    obj => obj.rows[0].slots[0].x = true, obj => obj.rows[0].slots[0].name = false,
    obj => obj.blocks[0].extra = true, obj => obj.blocks[0].start = '2027-01-06',
    obj => obj.blocks[0].end = '2027-01-32', obj => obj.blocks[0].shift = 'bad',
  ]) {
    const value = roster()
    change(value)
    assert.equal((await call(bucket, path, 'PUT', create, value)).status, 400)
  }
  const feb = roster('porta', '2027-02')
  feb.rows[0].date = '2027-02-29'
  assert.equal((await call(bucket, '/api/draft/porta/2027-02', 'PUT', create, feb)).status, 400)
  for (const invalid of [{ ...base(), extra: 0 }, { som: roster() }, { ...base(), som: roster('som', '2028-01') }]) {
    assert.equal((await call(bucket, '/api/import/base', 'POST', initial, invalid)).status, 400)
  }
  assert.equal((await call(bucket, path, 'PUT', create, ' '.repeat(1024 * 1024 + 1))).status, 413)
  assert.equal((await call(bucket, path, 'PUT', { ...create, 'Content-Length': '9000000' }, roster())).status, 413)
  assert.equal(bucket.files.size, 0)
})

test('o editor usa a versão exata do arquivo mesmo que o transporte enfraqueça o ETag', async () => {
  const bucket = mock()
  const first = await call(bucket, path, 'PUT', create, roster())
  const original = first.headers.get('X-CCB-Version')
  assert.ok(original)
  assert.equal(original, first.headers.get('ETag'))
  const loaded = await call(bucket, path)
  loaded.headers.set('ETag', 'W/' + original)
  const version = loaded.headers.get('X-CCB-Version')
  assert.equal(version, original)
  const headers = {...editor,'If-Match':version}
  const updated = await call(bucket, path, 'PUT', headers, {...roster(),reserve:'Teste'})
  assert.equal(updated.status, 200)
  assert.notEqual(updated.headers.get('X-CCB-Version'), original)
  assert.equal((await call(bucket, path, 'PUT', headers, roster())).status, 412)
})

test('falhas de armazenamento não expõem detalhes do serviço', async () => {
  const fail = () => { throw Error('detalhe interno') }
  const bucket = { get: fail, put: fail }
  for (const result of [await call(bucket, path), await call(bucket, path, 'PUT', create, roster())]) {
    assert.equal(result.status, 503)
    assert.doesNotMatch(await result.text(), /detalhe interno/)
  }
})

test('regras de rodízio privadas são validadas e não substituem a base nem os rascunhos',async()=>{
  const bucket=mock()
  const url='/api/import/rotations'
  const c={order:['A','B','C','D'],last:2}
  const config={som:[],porta:[],porteiros:{month:'2027-01',cycles:{0:c,1:c,4:c},
    pairs:[['A','B']],lastPair:1,pairForMeeting:true}}
  assert.equal((await call(bucket,url,'POST',editor,config)).status,403)
  assert.equal((await call(bucket,url,'POST',initial,{...config,notes:'extra'})).status,400)
  assert.equal((await call(bucket,url,'POST',initial,config)).status,200)
  assert.equal((await call(bucket,url,'POST',initial,config)).status,412)
  assert.deepEqual(await (await call(bucket,'/api/rotations')).json(),config)
  assert.equal((await call(bucket,'/api/base')).status,404)
})

test('correção permanente no Som muda só os dias, preservando as habilitações e demais cadastros', async () => {
  const bucket = mock()
  const url = '/api/rotations/som/weekdays'
  const person = {name:'Integrante A', weekdays:[], rjm:false, skipEdges:false, meeting:2, rehearsal:3, extra:1}
  const cycle = {order:['A','B'],last:1}
  const config = {som:[person, {...person,name:'Integrante B',rjm:true,weekdays:[0]}],porta:[],
    porteiros:{month:'2027-01',cycles:{0:cycle,1:cycle,4:cycle},pairs:[['A','B']],lastPair:1,pairForMeeting:true}}
  const saved = await call(bucket, '/api/import/rotations', 'POST', initial, config)
  const service = {...json, 'X-CCB-Import':'weekdays'}
  const headers = {...service, 'If-Match':saved.headers.get('etag')}
  const patch = {name:person.name, weekdays:[0,1,2,3,4,5,6]}
  const update = (h, data = patch) => call(bucket, url, 'PATCH', h, data)
  assert.equal((await call(bucket, url, 'PUT', headers, patch)).status, 405)
  for (const h of [initial, {...headers,...owner}, {...headers, Origin:origin}, {...headers,'Sec-Fetch-Site':'cross-site'}]) {
    assert.equal((await update(h)).status, 403)
  }
  assert.equal((await update(service)).status, 428)
  assert.equal((await update({...headers,'If-Match':'*'})).status, 400)
  assert.equal((await update({...headers,'If-None-Match':'*'})).status, 400)
  assert.equal((await update(headers,{...patch,name:'Ausente'})).status, 409)
  for (const value of ['{', {...patch,rjm:true}, {...patch,extra:0}, ...[[],[7],[0,0],['1']].map(weekdays=>({...patch,weekdays}))]) {
    assert.equal((await update(headers,value)).status, 400)
  }
  assert.deepEqual(await (await call(bucket, '/api/rotations')).json(), config)
  assert.equal((await update(headers)).status, 200)
  assert.equal((await update(headers,{...patch,weekdays:[4]})).status, 412)
  person.weekdays = patch.weekdays
  assert.deepEqual(await (await call(bucket, '/api/rotations')).json(), config)
  assert.deepEqual([...bucket.files.keys()], ['rotations-v1.json'])
})

test('o cadastro de organistas fica em documentos separados por mês',async()=>{
  const bucket=mock()
  const route='/api/draft/organistas/2027-01'
  const data={...roster('organistas'),organServices:['Culto','R.J.M.'],generated:true}
  assert.equal((await call(bucket,route,'PUT',create,{...data,organServices:['desconhecido']})).status,400)
  assert.equal((await call(bucket,route,'PUT',create,data)).status,200)
  assert.deepEqual(await (await call(bucket,route)).json(),data)
  assert.equal((await call(bucket,path)).status,404)
})

test('dias confirmados no Som exigem o cadastro correto e não afetam a base ou outras equipes',async()=>{
  const bucket=mock()
  const data=roster()
  const name=data.people[0]
  for(const entry of [{name,weekdays:[0,0]}, {name,weekdays:[6]}, {name:'Ausente',weekdays:[4]}, {name,weekdays:[0],motivo:'x'}]){
    assert.equal((await call(bucket,path,'PUT',create,{...data,soundDays:[entry]})).status,400)
  }
  const soundDays=[{name,weekdays:[0,4]}]
  assert.equal((await call(bucket,path,'PUT',create,{...data,soundDays})).status,200)
  assert.deepEqual((await (await call(bucket,path)).json()).soundDays,soundDays)
  assert.equal((await call(bucket,'/api/draft/porta/2027-01','PUT',create,{...roster('porta'),soundDays})).status,400)
})

const serviceDefaults = ['Culto', 'R.J.M.', 'Ensaio local', 'Reunião de encarregados', 'Mocidade', 'Culto extra']
const settings = team => ({
  team, custom: ['Reunião de oração'],
  members: [{name:'Pessoa Á', services:[...serviceDefaults, 'Reunião de oração']}, {name:'Pessoa B', services:[]}],
})

test('tipos de serviço e escolhas individuais persistem por equipe, fora dos rascunhos', async () => {
  const bucket = mock()
  const saved = await call(bucket, path, 'PUT', create, roster())
  for (const team of [...teams, 'organistas']) {
    const url = '/api/services/' + team
    assert.equal((await call(bucket, url)).status, 404)
    const data = settings(team)
    const first = await call(bucket, url, 'PUT', create, data)
    assert.equal(first.status, 200)
    const read = await call(bucket, url, 'GET', owner)
    const revision = read.headers.get('X-CCB-Version')
    assert.ok(revision)
    assert.equal(revision, first.headers.get('ETag'))
    assert.deepEqual(await read.json(), data)
    assert.equal((await call(bucket, url, 'PUT', create, data)).status, 412)
    const headers = {...editor, 'If-Match':revision}
    const edited = {...data, members:[{name:'Pessoa Á', services:[data.custom[0]]}]}
    const second = await call(bucket, url, 'PUT', headers, edited)
    assert.equal(second.status, 200)
    assert.notEqual(second.headers.get('X-CCB-Version'), revision)
    assert.equal((await call(bucket, url, 'PUT', headers, data)).status, 412)
    assert.deepEqual(await (await call(bucket, url)).json(), edited)
  }
  const original = await call(bucket, path)
  assert.equal(original.headers.get('ETag'), saved.headers.get('ETag'))
  assert.deepEqual(await original.json(), roster())
  assert.equal((await call(bucket, '/api/base')).status, 404)
  assert.equal((await call(bucket, '/api/rotations')).status, 404)
})

test('o cadastro de serviços exige identificação, origem, editor e versão como o rascunho', async () => {
  const bucket = mock()
  const data = settings('som')
  const url = '/api/services/som'
  for (const invalid of ['/api/services', '/api/services/x', url + '/2027-01', url + '.json']) {
    assert.equal((await call(bucket, invalid, 'PUT', create, data)).status, 404)
  }
  for (const method of ['POST', 'PATCH', 'DELETE']) {
    assert.equal((await call(bucket, url, method, create, data)).status, 405)
  }
  for (const headers of [initial, {...create, Origin:'null'}, {...create, 'X-CCB-Editor':'0'},
    {...create, 'oai-authenticated-user-id':''}, {...create, 'Sec-Fetch-Site':'cross-site'}]) {
    assert.equal((await call(bucket, url, 'PUT', headers, data)).status, 403)
  }
  assert.equal((await call(bucket, url, 'PUT', editor, data)).status, 428)
  assert.equal((await call(bucket, url, 'PUT', {...editor, 'If-Match':'*'}, data)).status, 400)
  assert.equal((await call(bucket, url, 'PUT', {...create, 'Content-Type':'text/plain'}, data)).status, 415)
  assert.equal((await call(bucket, url, 'PUT', create, ' '.repeat(1024*1024 + 1))).status, 413)
  assert.equal(bucket.files.size, 0)
})

test('o cadastro recusa aliases, combinações, duplicações e habilitações fora do catálogo', async () => {
  const bucket = mock()
  const url = '/api/services/porta'
  const data = {team:'porta', custom:[], members:[]}
  const first = await call(bucket, url, 'PUT', create, data)
  assert.equal(first.status, 200)
  const update = {...editor, 'If-Match':first.headers.get('X-CCB-Version')}
  const who = {name:'Pessoa Á', services:[]}
  const limit = Array.from({length:48}, (_,i) => 'Tipo ' + i)
  limit[0] = 'Á'.repeat(80)
  const reserved = [...serviceDefaults, 'RJM', 'r. j. m.', 'Reuniao de Jovens e Menores (R.J.M.)',
    'Ensaio local + culto', 'Ensaio/Culto Oficial', 'Ensaio local e culto', 'CULTO OFICIAL', 'Outro',
    'REUNIÃO DOS ENCARREGADOS', 'ENCARREGADOS', 'Reunião de mocidade', 'Ensaio']
  for (const invalid of [
    'not JSON', roster('porta'), settings('som'), {...data,month:'2027-03'}, {team:'porta', custom:[]},
    ...reserved.map(name => ({...data, custom:[name]})),
    ...[null, [''], ['  '], ['\u0000'], ['Visita + culto'], ['Visita\nlocal'], ['X'.repeat(81)],
      ['Oração', 'oracao'], ['Visita', 'VISITA'], [...limit, 'Mais']].map(custom => ({...data, custom})),
    ...[null, [null], [{...who,name:''}], [{...who,name:'X'.repeat(161)}], [{...who,role:'admin'}],
      [who, {...who, name:'pessoa a'}], [{...who,services:null}], [{...who,services:['RJM']}],
      [{...who,services:['Culto','Culto']}], [{...who,services:['Visita']}]].map(members => ({...data, members})),
  ]) assert.equal((await call(bucket, url, 'PUT', update, invalid)).status, 400)
  assert.deepEqual(await (await call(bucket, url)).json(), data)
  const max = {...data, custom:limit, members:[{name:'N'.repeat(160), services:[...serviceDefaults, ...limit]}]}
  assert.equal((await call(bucket, url, 'PUT', update, max)).status, 200)
  assert.deepEqual(await (await call(bucket, url)).json(), max)
})

function setup(team = 'som') {
  return {
    team,
    roles: [
      {id:'base-one', name:'Função 1', active:true, posts:[
        {id:'posto_a', name:'Área 1', active:true}, {id:'posto_b', name:'Área 2', active:false},
      ]},
      {id:'role-2', name:'Função 2', active:false, posts:[{id:'posto_c', name:'Área 3', active:true}]},
    ],
    profiles: [{
      name:'Pessoa Á', active:true, posts:['posto_a','posto_b'], week:[[0,1,2],[],[2],[],[0,1],[],[1]],
      solo:false, limit:0, start:'', end:'2028-02-29', skipFirst:false, skipLast:true,
    }],
    schedule: [
      {id:'semanal', service:'Culto', weekday:0, ordinal:0, time:'19:30', active:true, start:'2027-03-07',
        end:'', interval:2, excluded:['2027-03-21'], posts:[{postId:'posto_a',count:2}]},
      {id:'ultimo', service:'Ensaio local', weekday:6, ordinal:-1, time:'00:00', active:false, start:'',
        end:'', interval:1, excluded:[], posts:[]},
    ],
  }
}

test('cargos, postos e perfis são independentes por equipe e diferenciam calendário padrão de vazio', async () => {
  const bucket = mock()
  await call(bucket, path, 'PUT', create, roster())
  await call(bucket, '/api/services/som', 'PUT', create, settings('som'))
  for (const team of [...teams, 'organistas']) {
    const url = '/api/setup/' + team
    const missing = await call(bucket, url)
    assert.equal(missing.status, 404)
    assert.equal((await missing.json()).error, 'Arquivo não encontrado.')
    const data = setup(team)
    const first = await call(bucket, url, 'PUT', create, data)
    assert.equal(first.status, 200)
    const read = await call(bucket, url, 'GET', owner)
    const version = read.headers.get('X-CCB-Version')
    assert.ok(version)
    assert.equal(version, first.headers.get('ETag'))
    assert.deepEqual(await read.json(), data)
    assert.equal((await call(bucket, url, 'PUT', create, data)).status, 412)
    const headers = {...editor,'If-Match':version}
    const saved = await call(bucket, url, 'PUT', headers, {...data,schedule:null})
    assert.equal(saved.status, 200)
    assert.equal((await call(bucket, url, 'PUT', headers, data)).status, 412)
    assert.equal((await (await call(bucket, url)).json()).schedule, null)
    const next = {...editor,'If-Match':saved.headers.get('X-CCB-Version')}
    assert.equal((await call(bucket, url, 'PUT', next, {...data,schedule:[]})).status, 200)
    assert.deepEqual((await (await call(bucket, url)).json()).schedule, [])
  }
  assert.deepEqual(await (await call(bucket, path)).json(), roster())
  assert.deepEqual(await (await call(bucket, '/api/services/som')).json(), settings('som'))
})

test('a configuração da equipe exige origem, identidade, versão, tipo e escopo válidos', async () => {
  const url = '/api/setup/som'
  const bucket = mock()
  const data = setup()
  for (const other of ['/api/setup', url + '/2027-01', '/api/setup/x', url + '.json']) {
    assert.equal((await call(bucket, other, 'PUT', create, data)).status, 404)
  }
  for (const method of ['POST','PATCH','DELETE']) {
    assert.equal((await call(bucket, url, method, create, data)).status, 405)
  }
  for (const headers of [initial, {...create, Origin:'null'}, {...create,'Sec-Fetch-Site':'cross-site'},
    {...create,'oai-authenticated-user-id':''}, {...create,'X-CCB-Editor':'0'}]) {
    assert.equal((await call(bucket, url, 'PUT', headers, data)).status, 403)
  }
  assert.equal((await call(bucket, url, 'PUT', editor, data)).status, 428)
  assert.equal((await call(bucket, url, 'PUT', {...editor,'If-Match':'*'}, data)).status, 400)
  assert.equal((await call(bucket, url, 'PUT', {...create,'Content-Type':'text/plain'}, data)).status, 415)
  assert.equal((await call(bucket, url, 'PUT', create, ' '.repeat(1024*1024+1))).status, 413)
  assert.equal(bucket.files.size, 0)
})

test('recusa campos desconhecidos, nomes ambíguos, referências ausentes e turnos inválidos sem substituir a versão anterior', async () => {
  const bucket = mock()
  const url = '/api/setup/som'
  const data = setup()
  const saved = await call(bucket, url, 'PUT', create, data)
  const headers = {...editor,'If-Match':saved.headers.get('X-CCB-Version')}
  const [role, other] = data.roles
  const [post] = role.posts
  const [profile] = data.profiles
  const changeRole = change => ({...data,roles:[{...role,...change},other]})
  const changePost = change => changeRole({posts:[{...post,...change},role.posts[1]]})
  const changeProfile = change => ({...data,profiles:[{...profile,...change}]})
  const badPost = [{id:'posto_c'}, {id:''}, {id:'a b'}, {name:'area 3'}, {name:'Á'.repeat(65)}, {active:'yes'}, {extra:1}]
  const invalid = [
    '{', null, setup('porta'), settings('som'), {...data,author:'Outro'}, {...data,roles:null},
    ...[{id:other.id},{id:'x'.repeat(81)},{id:'a/b'},{name:'FUNCAO   2'},{name:'X\nY'},{active:1},{extra:1}].map(changeRole),
    ...badPost.map(changePost),
    {...data,profiles:[profile,{...profile,name:'pessoa a'}]},
    ...[{name:' '},{name:'x'.repeat(161)},{name:'A\u200bB'},{note:'texto'}, {active:0}, {solo:'false'}, {skipFirst:1}, {skipLast:null},
      {posts:['posto_a','posto_a']},{posts:['inexistente']},{week:profile.week.slice(1)}, {week:[...profile.week,[]]},
      ...[[1,1],[0,3],[-1],[1.5],['2'],null].map(row=>({week:[row,...profile.week.slice(1)]})),
      {limit:63},{limit:-1},{limit:1.5},{start:'2027-02-29'},{end:'0000-01-01'},{end:'2027-12-01',start:'2028-01-01'},
    ].map(changeProfile),
  ]
  for (const item of invalid) assert.equal((await call(bucket, url, 'PUT', headers, item)).status, 400)
  const read = await call(bucket, url)
  assert.equal(read.headers.get('ETag'),saved.headers.get('ETag'))
  assert.deepEqual(await read.json(), data)
})

test('os dias fixos validam ordinais, horários, intervalos, exceções e totais de postos', async () => {
  const bucket = mock()
  const url = '/api/setup/som'
  const data = setup()
  const [rule, last] = data.schedule
  const full = ['posto_a','posto_b','posto_c'].map((postId,i)=>({postId,count:i===2 ? 8 : 12}))
  const dates = Array.from({length:100},(_,i)=>new Date(Date.UTC(2027,0,i+1)).toISOString().slice(0,10))
  for (const change of [
    {id:last.id},{id:'invalid!'},{active:1},{service:'\t'},{service:'x'.repeat(81)},{service:'A\u2028B'},{extra:1},
    {weekday:-1},{weekday:7},{weekday:0.5},{ordinal:-2},{ordinal:6},{ordinal:1},{interval:0},{interval:13},{interval:'2'},
    {time:''},{time:'7:00'},{time:'24:00'},{time:'12:60'},{time:'10:00 / 17:00'}, {start:''},
    {start:'2027-04-31'},{end:'2027-03-06'},{excluded:['2027-02-29']},{excluded:['']},{excluded:[dates[0],dates[0]]},
    {excluded:[...dates,'2027-12-31']},{posts:[{postId:'x',count:1}]},{posts:[...rule.posts,...rule.posts]},
    {posts:[{...full[0],other:0}]}, {posts:[full[0],full[1],{...full[2],count:9}]},
    ...[0,13,0.5,'2'].map(count=>({posts:[{postId:'posto_a',count}]})),
  ]) {
    const value = {...data,schedule:[{...rule,...change},last]}
    assert.equal((await call(bucket,url,'PUT',create,value)).status,400,JSON.stringify(change))
  }
  const accepted = {...data,schedule:[{...rule,interval:12,excluded:dates,posts:full},
    {...last,weekday:6,ordinal:5,time:'23:59',service:'S'.repeat(80)}]}
  assert.equal((await call(bucket,url,'PUT',create,accepted)).status,200)
  assert.deepEqual(await (await call(bucket,url)).json(),accepted)
})
