import test from 'node:test'
import assert from 'node:assert/strict'
import { fillSound, pendingSound, soundRjmMembers, soundRjmWarning } from '../src/lib/autoSom.ts'
import { regularServices } from '../src/lib/draft.ts'

const name = 'Integrante nova'
const candidate = { name, weekdays: [], rjm: false, skipEdges: false, meeting: 0, extra: 0, rehearsal: 0 }
const entry = (date, assigned = '', service = 'Culto', time = '19:30', post = 'Oficial') => ({
  id: date + service, date, service, time, slots: [{ post, name: assigned }],
})
const roster = rows => ({ team: 'som', month: '2027-02', people: [name], rows, reserve: '', blocks: [] })
const prior = rows => ({ ...roster(rows), month: '2027-01' })
const history = prior([entry('2027-01-17', name), entry('2027-01-28', name)])
const dates = r => r.rows.filter(row => row.slots.some(s => s.name === name)).map(row => row.date)

test('todos os dias permitem culto, extras e especiais, sem liberar R.J.M. nem exigir confirmação', () => {
  const rules = [{ ...candidate, weekdays: [0,1,2,3,4,5,6] }]
  const r = roster([
    entry('2027-02-01'), entry('2027-02-02', '', 'Culto extra'),
    entry('2027-02-06', '', 'Reunião de encarregados', '14:00'),
    entry('2027-02-07', '', 'Ensaio local + culto', '17:00 / 19:30'),
    entry('2027-02-14', '', 'R.J.M.', '10:00', 'R.J.M.'), entry('2027-02-14'),
    entry('2027-02-18'),
  ])
  r.soundDays = [{ name, weekdays: [4] }]
  r.blocks.push({ name, start:'2027-02-18', end:'2027-02-18', shift:'night', service:'' })
  const warnings = fillSound(r, history, rules)
  assert.deepEqual(dates(r), ['2027-02-01','2027-02-02','2027-02-06','2027-02-07','2027-02-14'])
  assert.equal(r.rows[4].slots[0].name, '')
  assert.equal(r.reserve, name)
  assert.deepEqual(pendingSound(r, rules), [])
  assert.doesNotMatch(warnings.join(' '), /a confirmar/i)
})

test('na edição, só permite integrantes do mês com habilitação explícita para a R.J.M.', () => {
  const people = [name, 'Habilitada', 'Sem cadastro']
  const rules = [{ ...candidate, weekdays: [0,1,2,3,4,5,6] },
    { ...candidate, name:'Habilitada', rjm:true }, { ...candidate, name:'Fora do mês', rjm:true }]
  const allowed = soundRjmMembers(people, rules)
  assert.deepEqual(allowed, ['Habilitada'])
  assert.deepEqual(soundRjmMembers(people, undefined), [])
  const row = entry('2027-02-07', name, 'RJM')
  const original = structuredClone(row)
  assert.match(soundRjmWarning(row, allowed), /Integrante nova.*R\.J\.M\./)
  assert.deepEqual(row, original)
  assert.equal(soundRjmWarning(row, undefined), '')
  assert.equal(soundRjmWarning({ ...row, service: 'Culto' }, allowed), '')
  assert.ok(soundRjmWarning(entry(row.date, 'Sem cadastro', 'Reunião de Jovens e Menores'), allowed))
  assert.equal(soundRjmWarning(entry(row.date, '', 'R.J.M.'), allowed), '')
  assert.equal(soundRjmWarning(entry(row.date, 'Habilitada', 'R.J.M.'), allowed), '')
})

test('sugere apenas os dias já atendidos como oficial em culto regular e aponta datas pendentes', () => {
  const r = roster([
    entry('2027-02-01'), entry('2027-02-04'), entry('2027-02-11', '', 'Culto extra'),
    entry('2027-02-14', '', 'R.J.M.', '10:00', 'R.J.M.'), entry('2027-02-14'),
    entry('2027-02-18', '', 'Culto', '18:30'), entry('2027-02-21', '', 'Ensaio local + culto', '17:00 / 19:30'),
    entry('2027-02-25', '', 'Culto', '19:30', 'Apoio'),
  ])
  const original = structuredClone([history,candidate])
  const warnings = fillSound(r, history, [candidate])
  assert.deepEqual(dates(r), ['2027-02-04','2027-02-14'])
  assert.deepEqual(pendingSound(r, [candidate]), [name])
  assert.match(warnings.join(' '), /A confirmar.*Integrante nova.*04\/02, 14\/02/)
  assert.equal(r.reserve, '')
  assert.deepEqual([history,candidate], original)
})

test('o histórico não concede autorização fora do mês anterior, da equipe ou do posto e horário', () => {
  const wrongServices = prior([
    entry('2027-01-03', name, 'Ensaio local + culto', '17:00 / 19:30'),
    entry('2027-01-04', name, 'Culto extra'), entry('2027-01-07', name, 'Culto', '14:00'),
    entry('2027-01-10', name, 'R.J.M.', '10:00', 'R.J.M.'), entry('2027-01-14', name, 'Culto', '19:30', 'Apoio'),
    entry('2026-12-14', name), entry('2027-01-16', name), entry('2027-01-17', name, 'Culto de feriado'),
  ])
  for (const p of [undefined, { ...history, team: 'porta' }, { ...history, month: '2026-12' }, wrongServices]) {
    const r = roster(regularServices('som', '2027-02'))
    const warnings = fillSound(r, p, [candidate])
    assert.deepEqual(dates(r), [])
    assert.deepEqual(pendingSound(r, [candidate]), [])
    assert.ok(warnings.some(s => s.includes(name)))
  }
  const blank = roster([entry('2027-02-04')])
  fillSound(blank, history, [])
  assert.deepEqual(dates(blank), [])
})

test('respeita bloqueio do mês, preserva escolha manual e retira o aviso após confirmação', () => {
  const r = roster([entry('2027-02-04'),entry('2027-02-14',name)])
  r.blocks.push({ name, start: '2027-02-04', end: '2027-02-04', shift: 'night', service: '' })
  fillSound(r, history, [candidate])
  assert.deepEqual(dates(r), ['2027-02-14'])
  assert.deepEqual(pendingSound(r, [candidate]), [name])
  assert.deepEqual(pendingSound(r, [{ ...candidate, weekdays: [0] }]), [])
  assert.deepEqual(pendingSound({ ...r, team:'porta' }, [candidate]), [])
})

test('a distribuição inclui a participante provisória sem usá-la como reserva ou em especiais', () => {
  const rules = [candidate, ...Array.from({ length: 7 }, (_,i) => ({
    ...candidate, name: 'Participante ' + i, weekdays: [0,1,4,6], rjm: i < 5,
  }))]
  const r = roster(regularServices('som','2027-02'))
  r.people = rules.map(p => p.name)
  fillSound(r, history, rules)
  const loads = r.people.map(person => r.rows.filter(row => row.slots.some(s => s.name === person)).length)
  assert.equal(loads.reduce((a,b) => a+b), 17)
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 1)
  assert.ok(r.reserve && r.reserve !== name)
  assert.ok(r.rows.filter(row => row.slots.some(s => s.name === name)).every(row =>
    row.service === 'Culto' && [0,4].includes(new Date(row.date).getUTCDay())))
})

test('dias confirmados para o mês substituem o histórico sem liberar R.J.M., extras ou ensaio',()=>{
  const r=roster([entry('2027-02-01'),entry('2027-02-04'),entry('2027-02-07','','Ensaio local + culto','17:00 / 19:30'),
    entry('2027-02-08','','Culto extra'),entry('2027-02-14','','R.J.M.','10:00','R.J.M.')])
  r.soundDays=[{name,weekdays:[1]}]
  fillSound(r,history,[candidate])
  assert.deepEqual(dates(r),['2027-02-01'])
  assert.deepEqual(pendingSound(r,[candidate]),[])
  assert.equal(r.reserve,'')
  r.rows[1].slots[0].name=name
  assert.deepEqual(pendingSound(r,[candidate]),[name])
  const later=roster([entry('2027-02-01')])
  fillSound(later,history,[candidate])
  assert.deepEqual(dates(later),[])
})
