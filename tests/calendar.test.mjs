import test from 'node:test'
import assert from 'node:assert/strict'
import { activeInMonth, addMonth, applies, daysOf, isDate, matches, today, validateBlock } from '../src/lib/calendar.ts'

const block = {
  id: 'r1', org_id: 'o1', membership_id: 'm1',
  starts_on: '2026-12-30', ends_on: null, cancelled: false, uncertain: false,
  pattern: 'period', weekdays: [], excluded: [], shift: 'all', service: null,
  updated_at: '2026-12-29T16:00:00Z',
}
const assignment = {
  membership_id: 'm1', date: '2027-01-03', shift: 'night', service: 'Culto', post: 'Oficial',
}

function dates(month, changes) {
  return daysOf(month).filter(day => applies({ ...block, ...changes }, day))
}

test('a virada do ano segue a meia-noite de Goiânia, independentemente do aparelho', () => {
  assert.equal(today(new Date('2027-01-01T02:59:59.999Z')), '2026-12-31')
  assert.equal(today(new Date('2027-01-01T03:00:00Z')), '2027-01-01')
  assert.equal(addMonth('2026-12-01', 1), '2027-01-01')
  assert.equal(addMonth('2027-01-01', -1), '2026-12-01')
  assert.equal(addMonth('2027-01-01', 13), '2028-02-01')
})

test('meses reais, fevereiro bissexto e formatos inválidos', () => {
  assert.equal(daysOf('2027-02-01').length, 28)
  assert.equal(daysOf('2028-02-01').at(-1), '2028-02-29')
  assert.equal(daysOf('2100-02-01').length, 28)
  assert.equal(daysOf('2027-04-01').length, 30)
  assert.equal(daysOf('2027-12-01').length, 31)
  assert.deepEqual(daysOf('2027-02-02'), [])
  assert.throws(() => addMonth('2027-02-28', 1), RangeError)
  assert.equal(isDate('2028-02-29'), true)
  for (const bad of ['2027-02-29', '2027-04-31', '2027-1-02', '2027-13-01', '0000-02-01', '']) {
    assert.equal(isDate(bad), false)
    assert.equal(applies(block, bad), false)
  }
})

test('intervalo que atravessa o ano inclui os dois extremos, sem carregar o mês seguinte', () => {
  const span = { ends_on: '2027-01-02' }
  assert.deepEqual(dates('2026-12-01', span), ['2026-12-30', '2026-12-31'])
  assert.deepEqual(dates('2027-01-01', span), ['2027-01-01', '2027-01-02'])
  assert.deepEqual(dates('2027-02-01', span), [])
  assert.equal(applies(block, '2030-04-30'), true)
  assert.equal(matches({ ...block, ...span }, assignment), null)
})

test('vigência do vínculo respeita o primeiro e o último dia e o afastamento sem prazo', () => {
  const inMonth = (start, end) => activeInMonth({ starts_on: start, ends_on: end }, '2028-02-01')
  assert.equal(inMonth('2028-02-29', null), true)
  assert.equal(inMonth('2027-12-31', '2028-02-01'), true)
  assert.equal(inMonth('2027-12-31', '2028-01-31'), false)
  assert.equal(inMonth('2028-03-01', null), false)
  assert.equal(inMonth('2028-02-05', '2028-02-04'), false)
})

test('cancelar uma ocorrência preserva os demais domingos e segundas da série', () => {
  const weekly = {
    pattern: 'weekly', weekdays: [0, 1], excluded: ['2027-01-10'], ends_on: '2027-01-17',
  }
  assert.deepEqual(dates('2027-01-01', weekly), ['2027-01-03', '2027-01-04', '2027-01-11', '2027-01-17'])
  assert.deepEqual(dates('2027-01-01', { ...weekly, cancelled: true }), [])
  assert.equal(matches({ ...block, cancelled: true }, assignment), null)
})

test('primeiro e último fins de semana incluem somente o par ou a parte que cabe no mês', () => {
  const first = { pattern: 'firstWeekend' }
  const last = { pattern: 'lastWeekend' }
  assert.deepEqual(dates('2027-01-01', first), ['2027-01-02', '2027-01-03'])
  assert.deepEqual(dates('2027-01-01', last), ['2027-01-30', '2027-01-31'])
  assert.deepEqual(dates('2027-05-01', first), ['2027-05-01', '2027-05-02'])
  assert.deepEqual(dates('2027-07-01', last), ['2027-07-31'])
  assert.deepEqual(dates('2027-08-01', first), ['2027-08-01'])
  assert.deepEqual(dates('2027-02-01', first), ['2027-02-06', '2027-02-07'])
  assert.deepEqual(dates('2027-02-01', { ...first, starts_on: '2027-02-08' }), [])
  assert.deepEqual(dates('2027-04-01', last), ['2027-04-24', '2027-04-25'])
})

test('a validação aceita um único dia e uma vigência sem fim, rejeita datas e repetições inválidas', () => {
  assert.equal(validateBlock(block), null)
  assert.equal(validateBlock({ ...block, ends_on: block.starts_on }), null)
  assert.equal(validateBlock({ ...block, pattern: 'weekly', weekdays: [0, 6] }), null)
  for (const invalid of [
    { starts_on: '' }, { ends_on: '2026-12-29' }, { ends_on: '2027-02-29' },
    { pattern: 'weekly' }, { weekdays: [-1] }, { weekdays: [7] }, { weekdays: [1.5] },
    { pattern: 'monthly' }, { excluded: ['2027-01-32'] }, { shift: 'invalid' },
    { service: '  ' }, { service: 'a'.repeat(101) }, { uncertain: null }, { cancelled: 'false' },
  ]) assert.ok(validateBlock({ ...block, ...invalid }))
})

test('bloqueio pertence ao vínculo e uma dúvida só gera revisão se o turno for compatível', () => {
  assert.equal(matches(block, assignment), 'conflict')
  assert.equal(matches(block, { ...assignment, membership_id: 'm2' }), null)
  assert.equal(matches({ ...block, shift: 'night', uncertain: true }, assignment), 'check')
  assert.equal(matches({ ...block, shift: 'afternoon', uncertain: true }, assignment), null)
  assert.equal(matches({ ...block, service: 'Mocidade' }, assignment), null)
  assert.equal(matches({ ...block, service: 'Culto extra' }, assignment), null)
})

test('a R.J.M. de domingo tem turno próprio mesmo nas referências antigas', () => {
  const rjm = { ...assignment, shift: 'all', service: 'R.J.M.' }
  assert.equal(matches({ ...block, service: 'Culto', shift: 'night' }, rjm), null)
  assert.equal(matches({ ...block, shift: 'night' }, rjm), null)
  assert.equal(matches({ ...block, shift: 'morning' }, rjm), 'conflict')
  assert.equal(matches({ ...block, shift: 'night' }, { ...rjm, date: '2027-01-04' }), 'check')
  assert.equal(matches({ ...block, shift: 'afternoon' }, { ...rjm, shift: 'afternoon' }), 'conflict')
  assert.equal(matches({ ...block, service: 'R.J.M.' }, rjm), 'conflict')
  assert.equal(matches({ ...block, service: 'R.J.M.' }, assignment), null)
})

test('o bloco combinado cobre o ensaio à tarde e o culto à noite', () => {
  const combined = { ...assignment, service: 'Ensaio local + culto' }
  const result = changes => matches({ ...block, ...changes }, combined)
  assert.equal(result({ shift: 'afternoon' }), 'conflict')
  assert.equal(result({ shift: 'night' }), 'conflict')
  assert.equal(result({ shift: 'morning' }), null)
  assert.equal(result({ service: 'R.J.M.' }), null)
  assert.equal(result({ service: 'Ensaio local' }), 'conflict')
  assert.equal(result({ service: 'Culto', shift: 'afternoon' }), null)
  assert.equal(result({ service: 'Culto', shift: 'night', uncertain: true }), 'check')
})
