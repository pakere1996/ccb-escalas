import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canManage, conflicts, current, describe, fmt, label, monthOf, roster, scope, similar, stamp, statusFor,
} from '../src/lib/logic.ts'
import { mutation } from '../src/lib/mutation.ts'

const month = '2027-01-01'
const updated_at = '2027-01-01T02:45:00Z'
const person = { id: 'p1', org_id: 'o1', name: 'Exemplo', user_id: null, admin: false, active: true }
const membership = {
  id: 'm1', org_id: 'o1', person_id: 'p1', team: 'som', manager: false, starts_on: month, ends_on: null,
}
const block = {
  id: 'b1', org_id: 'o1', membership_id: 'm1', starts_on: month, ends_on: null,
  pattern: 'period', weekdays: [], excluded: [], shift: 'all', service: null,
  uncertain: false, cancelled: false, updated_at,
}
const confirmation = {
  id: 'c1', org_id: 'o1', membership_id: 'm1', month, confirmed_at: updated_at, needs_review: false,
}
const assignment = { membership_id: 'm1', date: '2027-01-03', shift: 'night', service: 'Culto', post: 'Oficial' }
const snapshot = {
  id: 's1', org_id: 'o1', team: 'som', month, version: 'v1', assignments: [assignment], warnings: [], updated_at,
}
const report = {
  id: 'r1', org_id: 'o1', grade_id: 'g1', grade: 'ministerio', person_id: 'p1', date: '2027-01-10',
  time: null, service: 'Mocidade', location: 'Local A', teams_known: false, teams: [], details: '',
  status: 'pending', updated_at,
}
const data = {
  people: [person], memberships: [membership], blocks: [], confirmations: [confirmation],
  snapshots: [snapshot], grades: [], audit: [], reports: [],
}

test('datas civis preservam o mês e o histórico usa o horário de Goiânia', () => {
  assert.equal(monthOf('2027-01-31'), month)
  assert.equal(fmt(month), '01/01/2027')
  assert.equal(label(month), 'janeiro de 2027')
  assert.match(stamp(updated_at), /^31\/12\/(?:20)?26\D+23:45$/)
})

test('o resumo distingue datas avulsas, períodos e regras semanais sem prazo', () => {
  assert.equal(describe({ ...block, ends_on: month }), '01/01/2027')
  assert.equal(describe({ ...block, ends_on: '2027-01-03' }), '01/01/2027 a 03/01/2027')
  assert.equal(describe({ ...block, pattern: 'weekly', weekdays: [0, 4] }), 'Dom, Qui · Desde 01/01/2027')
  assert.equal(scope(block), 'Todos os serviços · Dia inteiro')
  assert.equal(scope({ ...block, service: 'Culto', shift: 'night', uncertain: true }), 'Culto · Noite · A confirmar')
})

test('pendência e revisão da confirmação têm precedência sobre as restrições cadastradas', () => {
  const status = confirmations => statusFor({ ...data, blocks: [block], confirmations }, membership, month)
  assert.equal(status([{ ...confirmation, month: '2027-02-01' }, { ...confirmation, membership_id: 'm2' }]), 'pending')
  assert.equal(status([{ ...confirmation, needs_review: true }]), 'review')
  assert.equal(status([confirmation]), 'limited')
})

test('a resposta mensal considera apenas ocorrências dentro da vigência do vínculo', () => {
  const member = { ...membership, starts_on: '2027-01-10', ends_on: '2027-01-17' }
  const status = blocks => statusFor({ ...data, blocks }, member, month)
  const sundays = { ...block, pattern: 'weekly', weekdays: [0], uncertain: true }
  assert.equal(status([
    { ...block, cancelled: true }, { ...block, membership_id: 'm2' },
    { ...sundays, excluded: ['2027-01-10', '2027-01-17'] },
  ]), 'free')
  assert.equal(status([block, { ...sundays, id: 'b2', excluded: ['2027-01-10'] }]), 'maybe')
})

test('a equipe mensal inclui os extremos da vigência e exclui cadastros inativos e outras equipes', () => {
  const last = { ...membership, ends_on: month }
  const first = { ...membership, id: 'm2', person_id: 'p2', starts_on: '2027-01-31' }
  const people = [person, { ...person, id: 'p2' }, { ...person, id: 'p3', active: false }]
  const memberships = [last, first, { ...membership, id: 'm3', person_id: 'p3' },
    { ...membership, id: 'm4', team: 'porta' }, { ...membership, id: 'm5', starts_on: '2027-02-01' }]
  assert.equal(current(last, month), true)
  assert.equal(current(last, '2027-01-02'), false)
  assert.deepEqual(roster({ ...data, people, memberships }, 'som', month), [last, first])
})

test('graus de Ministério e Administração não concedem gestão de equipes', () => {
  const grades = ['ministerio', 'administracao'].map(grade =>
    ({ id: grade, grade, org_id: 'o1', person_id: 'p1', active: true }))
  const manager = { ...membership, manager: true, starts_on: '2000-01-01' }
  const access = m => canManage({ ...data, grades, memberships: [m] }, person, 'som')
  assert.equal(access(membership), false)
  assert.equal(access(manager), true)
  assert.equal(access({ ...manager, org_id: 'o2' }), false)
  assert.equal(canManage(data, { ...person, active: false, admin: true }, 'porteiros'), false)
  assert.equal(access({ ...manager, person_id: 'p2' }), false)
  assert.equal(access({ ...manager, team: 'porta' }), false)
  assert.equal(access({ ...manager, ends_on: '2000-12-31' }), false)
  assert.equal(access({ ...manager, starts_on: '9999-01-01' }), false)
  assert.equal(canManage(data, { ...person, admin: true }, 'porteiros'), true)
})

test('conflitos usam somente a referência do mês e da equipe e priorizam restrições confirmadas', () => {
  const maybe = { ...block, id: 'b2', uncertain: true }
  const check = blocks => conflicts({ ...data, blocks }, 'som', month)
  assert.deepEqual(check([]), [])
  assert.deepEqual(check([maybe]), [{ ...assignment, name: person.name, reason: 'Conferir turno ou resposta' }])
  assert.deepEqual(check([maybe, block]), [{ ...assignment, name: person.name, reason: 'Indisponível' }])
  assert.deepEqual(conflicts({ ...data, blocks: [block] }, 'porta', month), [])
  assert.deepEqual(conflicts({ ...data, blocks: [block] }, 'som', '2027-02-01'), [])
})

test('vínculos inválidos na data da escala exigem revisão mesmo quando há uma restrição', () => {
  for (const change of [
    { memberships: [] }, { people: [{ ...person, active: false }] },
    { memberships: [{ ...membership, team: 'porta' }] }, { memberships: [{ ...membership, ends_on: month }] },
  ]) {
    const result = conflicts({ ...data, ...change, blocks: [block] }, 'som', month)
    assert.deepEqual(result.map(a => a.reason), ['Vínculo a conferir'])
  }
})

test('avisos dos dois graus podem coincidir no mesmo dia ou no mesmo local em até sete dias', () => {
  const other = { ...report, id: 'r2', grade: 'administracao', grade_id: 'g2', location: 'Local B' }
  const earlier = { ...report, id: 'r3', date: '2027-01-03', location: ' LOCAL a ' }
  const later = { ...report, id: 'r4', date: '2027-01-17', status: 'approved' }
  const ignored = [
    { date: '2027-01-18' }, { date: '2027-01-11', location: 'Local B' }, { org_id: 'o2' },
    { service: 'Culto extra' }, { status: 'cancelled' }, { status: 'duplicate' },
  ].map((change, i) => ({ ...report, id: 'ignore' + i, ...change }))
  assert.deepEqual(similar([report, other, earlier, later, ...ignored], report), [other, earlier, later])
})

test('confirmações usam a chave mensal e referências protegem a versão exibida na prévia', () => {
  assert.deepEqual(mutation({ table: 'confirmations', row: { ...confirmation, needs_review: true } }), {
    kind: 'upsert', table: 'confirmations', conflict: 'membership_id,month',
    payload: { org_id: 'o1', membership_id: 'm1', month },
  })
  assert.deepEqual(mutation({ table: 'snapshots', row: snapshot }), {
    kind: 'update', table: 'snapshots', id: snapshot.id, version: snapshot.updated_at,
    payload: { version: 'v1', assignments: [assignment], warnings: [] },
  })
  const { updated_at, ...payload } = snapshot
  assert.deepEqual(mutation({ table: 'snapshots', row: snapshot, create: true }), {
    kind: 'insert', table: 'snapshots', payload,
  })
})

test('alterações de avisos preservam autoria, grau e congregação e usam a versão lida', () => {
  const { id, org_id, grade_id, grade, person_id, updated_at: version, ...payload } = report
  assert.deepEqual(mutation({ table: 'reports', row: report }), {
    kind: 'update', table: 'reports', id, version, payload,
  })
  const create = mutation({ table: 'reports', row: report, create: true })
  assert.equal(create.kind, 'insert')
  assert.deepEqual(create.payload, { id, org_id, grade_id, grade, person_id, ...payload })
  assert.equal(report.updated_at, updated_at)
})

test('editar vínculos e graus só permite alterar os campos de gestão', () => {
  const degree = { id: 'g1', org_id: 'o1', person_id: 'p1', grade: 'ministerio', active: false }
  assert.deepEqual(mutation({ table: 'grades', row: degree }).payload, { active: false })
  assert.deepEqual(mutation({ table: 'memberships', row: membership }).payload,
    { starts_on: month, ends_on: null, manager: false })
  const edit = mutation({ table: 'blocks', row: block })
  assert.equal(edit.version, updated_at)
  assert.ok(!('membership_id' in edit.payload))
  assert.ok(!('org_id' in edit.payload))
})
