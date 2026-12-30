import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { selectedPeople, applyPeople } from '../src/lib/servicePeople.ts'
import { serviceChoices } from '../src/lib/serviceAccess.ts'

const people = ['A', 'B', 'C']
const rules = {
  som: [{ name: 'A', rjm: false }, { name: 'B', rjm: true }],
  porta: [{ name: 'A', rjm: true, rehearsal: false }, { name: 'B', rjm: false, rehearsal: true }],
  porteiros: { month: '2027-01' },
}
const roster = team => ({ team, month: '2027-02', people, rows: [], reserve: '', blocks: [] })
const access = team => ({ team, custom: ['Batismo', 'Santa Ceia', 'Antigo'], inactive: ['Antigo'], members: [] })

test('habilitações por serviço mantêm vínculos fora do mês, arquivados e escolhas dos outros tipos', () => {
  const base = access('som')
  base.members.push({name:'A',services:['Culto','Santa Ceia','Antigo']}, {name:'D',services:['Batismo']})
  const current = roster('som')
  const before = structuredClone(base)
  assert.deepEqual(selectedPeople(base, rules, current, 'Batismo'), [])
  assert.equal(applyPeople(base, rules, current, 'Batismo', [], false), base)
  const next = applyPeople(base, rules, current, 'Batismo', ['A','B'], false)
  assert.deepEqual(selectedPeople(next, rules, current, 'Batismo'), ['A','B'])
  assert.deepEqual(next.members.find(m => m.name === 'A').services, ['Culto','Batismo','Santa Ceia','Antigo'])
  const choices = doc => serviceChoices('som','B',rules,doc).filter(c => c.service !== 'Batismo')
  assert.deepEqual(choices(next), choices(base))
  assert.deepEqual(next.members.find(m => m.name === 'D'), before.members[1])
  assert.ok(!next.members.some(m => m.name === 'C'))
  assert.equal(applyPeople(next, rules, current, 'Batismo', ['B','A'], false), next)
  const last = applyPeople(next, rules, current, 'Batismo', ['B'], false)
  assert.deepEqual(selectedPeople(last, rules, current, 'Batismo'), ['B'])
  assert.deepEqual(last.members.find(m => m.name === 'A').services, before.members[0].services)
  assert.deepEqual(base, before)
})

test('novas habilitações especiais exigem confirmação e as travas permanecem válidas', () => {
  for (const [team, service, oldName, newName] of [
    ['som','R.J.M.','B','A'], ['porta','R.J.M.','A','B'], ['porta','Ensaio local','B','A'],
  ]) {
    const original = access(team)
    const current = roster(team)
    assert.deepEqual(selectedPeople(original, rules, current, service), [oldName])
    assert.throws(() => applyPeople(original, rules, current, service, [newName], false), /Confirme/)
    assert.throws(() => applyPeople(original, rules, current, service, ['C'], true), /integrantes/)
    const next = applyPeople(original, rules, current, service, [newName], true)
    assert.deepEqual(selectedPeople(next, rules, current, service), [newName])
    const removed = applyPeople(next, rules, current, service, [], false)
    assert.deepEqual(selectedPeople(removed, rules, current, service), [])
    assert.deepEqual(original.members, [])
  }
})

test('a edição não apaga outra habilitação travada nem aceita outro grupo ou serviço inativo', () => {
  const original = access('som')
  const current = roster('som')
  original.members.push({name:'C',services:['R.J.M.','Antigo']})
  const next = applyPeople(original, rules, current, 'Santa Ceia', ['C'], false)
  assert.deepEqual(next.members[0].services, ['R.J.M.','Santa Ceia','Antigo'])
  assert.deepEqual(selectedPeople(next, rules, current, 'R.J.M.'), ['B'])
  assert.equal(applyPeople(next, rules, current, 'Antigo', [], false), next)
  assert.throws(() => applyPeople(next, rules, current, 'Antigo', ['B'], true), /integrantes/)
  assert.throws(() => applyPeople(next, rules, current, 'Batismo', ['D'], true), /integrantes/)
  assert.throws(() => selectedPeople(next, rules, roster('porta'), 'Batismo'), /equipe/)
})

test('Organistas e Porteiros permitem seleção independente para cada tipo adicional', () => {
  for (const team of ['organistas', 'porteiros']) {
    const current = roster(team)
    const initial = access(team)
    const next = applyPeople(initial, rules, current, 'Santa Ceia', ['B'], false)
    assert.deepEqual(selectedPeople(next, rules, current, 'Santa Ceia'), ['B'])
    assert.deepEqual(selectedPeople(next, rules, current, 'Batismo'), [])
    assert.deepEqual(selectedPeople(next, rules, current, 'Culto'), people)
  }
})

test('a seção de integrantes traz contagem, travas e confirmação sem criar outro formulário', async () => {
  const server = await createServer({
    cacheDir: 'node_modules/.vite-tests/servicePeople', envFile: false,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'error',
  })
  try {
    const { ServicePeople } = await server.ssrLoadModule('/src/components/ServicePeople.tsx')
    const html = (service, selected) => renderToStaticMarkup(createElement(ServicePeople, {
      rules, access: access('som'), roster: roster('som'), service, selected,
      onChange: () => {}, onConfirm: () => {}, confirm: false,
    }))
    const standard = html('Batismo', [])
    assert.match(standard, /Quem pode atender/)
    assert.match(standard, /0 de 3/)
    assert.match(standard, /todas as datas/)
    assert.doesNotMatch(standard, /<form|<button|Confirmo as novas habilitações/)
    const special = html('R.J.M.', ['A','B'])
    assert.match(special, /2 de 3/)
    assert.match(special, /A · R.J.M./)
    assert.doesNotMatch(special, /B · R.J.M./)
    assert.match(special, /disabled=""/)
    assert.match(special, /Confirmo as novas habilitações/)
  } finally {
    await server.close()
  }
})
