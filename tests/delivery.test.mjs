import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ConnectionFailure, deliver, matchesChange, responseError } from '../src/lib/delivery.ts'

const block = {
  id: 'b1', org_id: 'o1', membership_id: 'm1', starts_on: '2027-02-12', ends_on: '2027-02-12',
  pattern: 'period', weekdays: [], excluded: [], shift: 'night', service: null,
  uncertain: false, cancelled: false, updated_at: '',
}
const insert = { table: 'blocks', row: block, create: true }
const empty = { blocks: [] }
const stored = { blocks: [{ ...block, updated_at: 'v1' }] }
const fail = async () => { throw new ConnectionFailure() }
const request = { command: insert, current: empty, ready: true, send: fail, refresh: async () => empty }

test('sem conexão ou com dados antigos o app aguarda uma nova ação e não envia', async () => {
  let calls = 0
  const attempt = { ...request, ready: false, send: async () => { calls++ }, refresh: async () => { calls++ } }
  assert.equal((await deliver(attempt)).saved, false)
  assert.equal(calls, 0)
})

test('falha antes da gravação permite repetir manualmente o mesmo formulário', async () => {
  let writes = 0
  const send = async () => { if (++writes === 1) throw new ConnectionFailure() }
  const refresh = async () => writes === 1 ? empty : stored
  const attempt = { ...request, send, refresh }
  assert.equal((await deliver(attempt)).saved, false)
  assert.equal(writes, 1)
  assert.equal((await deliver(attempt)).saved, true)
  assert.equal(writes, 2)
})

test('resposta perdida é conferida pela leitura e o reenvio não duplica uma gravação já visível', async () => {
  let calls = 0
  const send = async () => { calls++; throw new ConnectionFailure() }
  assert.equal((await deliver({ ...request, send, refresh: async () => stored })).saved, true)
  assert.equal((await deliver({ ...request, send, current: stored })).saved, true)
  assert.equal(calls, 1)
  for (const other of [{ org_id: 'o2' }, { id: 'b2' }, { shift: 'all' }, { membership_id: 'm2' }, { cancelled: true }]) {
    assert.equal(matchesChange(insert, { blocks: [{ ...block, ...other }] }), false)
  }
})

test('falha na releitura não anuncia sucesso incerto nem pede para repetir uma gravação confirmada', async () => {
  const lost = await deliver({ ...request, refresh: fail })
  assert.equal(lost.saved, false)
  assert.match(lost.message, /confirmar a gravação/)
  const ok = await deliver({ ...request, refresh: fail, send: async () => {} })
  assert.equal(ok.saved, true)
  assert.match(ok.message, /lista/)
})

test('mudança concorrente preserva a versão mais recente da restrição ou referência', async () => {
  let writes = 0
  for (const table of ['blocks', 'snapshots']) {
    const row = table === 'blocks' ? { ...block, updated_at: 'v1' } :
      { id: 's1', org_id: 'o1', team: 'som', month: '2027-02-01', version: 'teste', assignments: [], warnings: [], updated_at: 'v1' }
    const current = { [table]: [{ ...row, shift: 'all', version: 'revisão', updated_at: 'v2' }] }
    const result = await deliver({ ...request, command: { table, row }, current, send: async () => { writes++ } })
    assert.equal(result.saved, false)
    assert.match(result.message, /registro mudou/)
  }
  assert.equal(writes, 0)
})

test('conflito de versão ou chave só se resolve por uma leitura idêntica e permissão negada nunca vira sucesso', async () => {
  for (const code of ['23505', 'PGRST116', '42501']) {
    const send = async () => { throw { code } }
    assert.equal((await deliver({ ...request, send })).saved, false)
    const result = await deliver({ ...request, send, refresh: async () => stored })
    assert.equal(result.saved, code !== '42501')
  }
})

test('confirmação só vale para o vínculo e mês certos e sem pedido de revisão', () => {
  const row = { org_id: 'o1', membership_id: 'm1', month: '2027-02-01', confirmed_at: '2027-01-10', needs_review: false }
  const check = change => matchesChange({ table: 'confirmations', row }, { confirmations: [{ ...row, ...change }] })
  assert.equal(check({}), true)
  for (const change of [{ needs_review: true }, { month: '2027-03-01' }, { org_id: 'o2' }, { membership_id: 'm2' }]) {
    assert.equal(check(change), false)
  }
})

test('comunicado mantém autoria, grau e horário na conferência de um envio', () => {
  const row = { id: 'r1', org_id: 'o1', grade_id: 'g1', grade: 'ministerio', person_id: 'p1', time: '14:00', teams: ['porta'] }
  const check = change => matchesChange({ table: 'reports', row, create: true }, { reports: [{ ...row, ...change }] })
  assert.equal(check({ time: '14:00:00' }), true)
  for (const change of [{ time: '14:00:15' }, { grade: 'administracao' }, { person_id: 'p2' }, { teams: ['som'] }]) {
    assert.equal(check(change), false)
  }
})

test('campos JSON da referência aceitam reordenação das chaves e detectam outra designação', () => {
  const row = { id: 's1', org_id: 'o1', version: 'A', warnings: [], assignments: [{ post: 'Oficial', date: '2027-02-04' }] }
  const check = post => matchesChange({ table: 'snapshots', row }, {
    snapshots: [{ ...row, assignments: [{ date: '2027-02-04', post }] }],
  })
  assert.equal(check('Oficial'), true)
  assert.equal(check('Extra'), false)
})

test('somente erros transitórios de leitura preservam a tela anterior', () => {
  const error = { code: '42501' }
  for (const status of [401, 403, 404, 406]) assert.equal(responseError(error, status), error)
  for (const status of [0, 408, 429, 502, 503]) assert.ok(responseError({}, status) instanceof ConnectionFailure)
})

test('uma edição aberta antes da revogação não reativa acesso ao alterar só o nome', async () => {
  const original = { id: 'p', org_id: 'o', name: 'A', admin: true, active: true, user_id: 'u' }
  const command = { table: 'people', original, row: { ...original, name: 'B' } }
  let writes = 0
  const current = { people: [{ ...original, admin: false }] }
  const result = await deliver({ ...request, command, current, send: async () => { writes++ } })
  assert.equal(writes, 0)
  assert.equal(result.saved, false)
  assert.match(result.message, /registro mudou/)
})
