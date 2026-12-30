import test from 'node:test'
import assert from 'node:assert/strict'
import { coverage, parseReference } from '../src/lib/reference.ts'

const person = { id: 'p1', org_id: 'o1', name: 'Lúcia Exemplo', active: true }
const membership = {
  id: 'm1', org_id: 'o1', person_id: 'p1', team: 'som',
  starts_on: '2027-01-03', ends_on: '2027-01-31',
}
const row = { name: ' LUCIA   EXEMPLO ', date: '2027-01-03', service: 'Culto', shift: 'night', post: 'Oficial' }
const file = {
  format: 'ccb-escala/v1', team: 'som', month: '2027-01-01', version: 'janeiro 27 · abcdef123456',
  assignments: [row], warnings: ['Conferir o quadro adicional.'],
}
function parse(changes = {}, people = [person], memberships = [membership]) {
  return parseReference(JSON.stringify({ ...file, ...changes }), file.team, file.month, people, memberships)
}

test('o nome completo é vinculado sem gravar o nome original no resultado', () => {
  const result = parse()
  assert.deepEqual(result, {
    version: file.version,
    assignments: [{ membership_id: 'm1', date: row.date, service: row.service, shift: row.shift, post: row.post }],
    warnings: file.warnings,
  })
  assert.deepEqual(parse(), result)
  assert.equal(parse({ assignments: [{ ...row, date: '2027-01-31' }] }).assignments.length, 1)
})

test('referência de domingo aceita o nome completo e normaliza o turno sem perder exceções', () => {
  const meeting = { ...row, post: 'R.J.M.', service: 'REUNIÃO DE JOVENS E MENORES', shift: 'all' }
  const read = change => parse({ assignments: [{ ...meeting, ...change }] }).assignments[0]
  assert.equal(read({}).service, 'R.J.M.')
  assert.equal(read({}).shift, 'morning')
  assert.equal(read({ shift: 'afternoon' }).shift, 'afternoon')
  assert.equal(read({ date: '2027-01-04' }).shift, 'all')
  assert.throws(() => parse({ assignments: [meeting, { ...meeting, service: 'RJM', shift: 'morning' }] }), /duplicada/)
})

test('um arquivo inválido ou acima do limite de bytes não é importado', () => {
  const check = raw => parseReference(raw, file.team, file.month, [person], [membership])
  assert.throws(() => check('arquivo'), /JSON/)
  assert.throws(() => check('é'.repeat(524289)), /1 MiB/)
  assert.deepEqual(check('\uFEFF' + JSON.stringify(file)), parse())
  for (const change of [
    { format: 'ccb-escala/v2' }, { team: 'porta' }, { month: '2027-02-01' },
    { version: ' ' }, { version: 'x'.repeat(151) }, { assignments: [] }, { assignments: 'x' },
    { warnings: [null] }, { warnings: 'x' }, { extra: 'campo' },
  ]) assert.throws(() => parse(change))
})

test('cada designação deve usar data, turno, serviço e posto válidos para o arquivo', () => {
  for (const change of [
    { date: '2027-01-32' }, { date: '2027-02-01' }, { date: new Date() },
    { name: '' }, { shift: 'noite' }, { shift: 'constructor' },
    { service: 'música' }, { post: 'Pátio' }, { membership_id: 'm2' },
  ]) assert.throws(() => parse({ assignments: [row, { ...row, ...change }] }), /Designação 2/)
})

test('nome parcial, cadastro inativo, equipe diferente ou vínculo vencido exigem revisão', () => {
  assert.throws(() => parse({ assignments: [{ ...row, name: 'Lúcia' }] }), /vínculo ativo/)
  assert.throws(() => parse({}, [{ ...person, active: false }]), /vínculo ativo/)
  for (const change of [{ team: 'porta' }, { starts_on: '2027-01-04' }, { ends_on: '2027-01-02' }]) {
    assert.throws(() => parse({}, [person], [{ ...membership, ...change }]), /vínculo ativo/)
  }
  assert.throws(() => parse({}, [person], [{ ...membership, org_id: 'o2' }]), /congregação/)
})

test('homônimos ou vínculos simultâneos são ambíguos somente dentro da equipe e da vigência', () => {
  const people = [person, { ...person, id: 'p2', name: 'Lucia Exemplo' }]
  const other = { ...membership, id: 'm2', person_id: 'p2' }
  assert.throws(() => parse({}, people, [membership, other]), /ambíguo/)
  assert.throws(() => parse({}, people, [membership, { ...other, person_id: 'p1' }]), /ambíguo/)
  for (const change of [{ team: 'porta' }, { starts_on: '2027-01-04' }]) {
    assert.deepEqual(parse({}, people, [membership, { ...other, ...change }]), parse())
  }
})

test('rejeita uma designação repetida inclusive se uma das linhas não identifica o turno', () => {
  for (const shift of ['night', 'all']) {
    assert.throws(() => parse({ assignments: [row, { ...row, name: person.name, shift }] }), /duplicada/)
  }
  assert.equal(parse({ assignments: [row, { ...row, shift: 'morning' }] }).assignments.length, 2)
})

const report = {
  org_id: 'o1', service: 'Culto', date: row.date, time: '19:30',
  status: 'approved', teams: ['som', 'porta', 'porteiros'], updated_at: '2027-01-01T13:00:00Z',
}
const ref = {
  org_id: 'o1', team: 'som', month: file.month,
  ...parse({ warnings: [] }), updated_at: '2027-01-01T11:00:00-03:00',
}

test('um serviço gera avaliações separadas apenas nas equipes solicitadas após confirmação', () => {
  assert.equal(coverage(report, 'som', ref), '')
  assert.match(coverage(report, 'porta', ref), /não verificada/)
  assert.match(coverage(report, 'porteiros', undefined), /não verificada/)
  assert.equal(coverage({ ...report, teams: ['som'] }, 'porta', undefined), '')
  for (const status of ['pending', 'adjust', 'cancelled', 'duplicate']) {
    assert.equal(coverage({ ...report, status }, 'som', undefined), '')
  }
})

test('comparação desconsidera outra congregação ou mês e sinaliza alterações posteriores à leitura', () => {
  assert.match(coverage(report, 'som', { ...ref, org_id: 'o2' }), /não verificada/)
  assert.match(coverage(report, 'som', { ...ref, month: '2026-12-01' }), /não verificada/)
  assert.match(coverage({ ...report, updated_at: '2027-01-01T14:01:00Z' }, 'som', ref), /última alteração/)
  assert.equal(coverage({ ...report, updated_at: '2027-01-01T14:00:00Z' }, 'som', ref), '')
})

test('serviço, data, turno e horário a confirmar são casos diferentes', () => {
  assert.match(coverage({ ...report, date: '2027-01-04' }, 'som', ref), /Sem designação/)
  assert.match(coverage({ ...report, service: 'Culto extra' }, 'som', ref), /Sem designação/)
  assert.match(coverage({ ...report, time: null }, 'som', ref), /Horário/)
  assert.match(coverage({ ...report, time: '17:59' }, 'som', ref), /outro turno/)
  assert.equal(coverage({ ...report, time: '18:00' }, 'som', ref), '')
  const combined = { ...ref.assignments[0], service: 'Ensaio local + culto', shift: 'all' }
  assert.match(coverage(report, 'som', { ...ref, assignments: [combined] }), /Confira o turno/)
})

test('mocidade exige quatro porteiros distintos antes de reforços e R.J.M. exige a dupla', () => {
  const service = 'Mocidade'
  const rows = [1, 2, 3, 4].map(id => ({ ...ref.assignments[0], membership_id: 'm' + id, service, post: 'Pátio' }))
  const count = assignments => coverage({ ...report, service }, 'porteiros', { ...ref, team: 'porteiros', assignments })
  assert.match(count([rows[0], rows[1], rows[2], rows[2]]), /3 de 4/)
  assert.match(count([...rows.slice(0, 3), { ...rows[3], shift: 'afternoon' }]), /3 de 4/)
  assert.equal(count(rows), '')
  const rjm = { ...rows[0], service: 'R.J.M.', shift: 'all' }
  assert.match(coverage({ ...report, service: rjm.service, time: '10:00' }, 'porteiros',
    { ...ref, team: 'porteiros', assignments: [rjm] }), /Dupla incompleta/)
})

test('a presença de apoio na lateral não substitui a titular ou a outra porta', () => {
  const entry = { ...ref.assignments[0], post: 'Lateral (apoio)' }
  const check = assignments => coverage(report, 'porta', { ...ref, team: 'porta', assignments })
  assert.match(check([entry]), /principal/)
  const principal = { ...entry, membership_id: 'm2', post: 'Principal' }
  assert.match(check([entry, principal]), /lateral/)
  assert.equal(check([entry, principal, { ...entry, membership_id: 'm3', post: 'Lateral' }]), '')
})

test('no Som, o culto da noite e a R.J.M. no mesmo dia precisam de pessoas distintas', () => {
  const rjm = { ...ref.assignments[0], post: 'R.J.M.', service: 'R.J.M.', shift: 'all' }
  const check = row => coverage(report, 'som', { ...ref, assignments: [row, ...ref.assignments] })
  assert.match(check(rjm), /mesma irmã/)
  assert.equal(check({ ...rjm, membership_id: 'm2' }), '')
})
