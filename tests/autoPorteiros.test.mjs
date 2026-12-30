import test from 'node:test'
import assert from 'node:assert/strict'
import { fillPorteiros } from '../src/lib/autoPorteiros.ts'
import { newService, sundayMeeting } from '../src/lib/draft.ts'

function rules() {
  return {
    month: '2027-01',
    cycles: {
      0: { order: ['D1', 'D2', 'D3', 'D4'], last: 3, fixed: 'Fixo' },
      1: { order: ['S1', 'S2', 'S3', 'S4'], last: 2 },
      4: { order: ['Q1', 'Q2', 'Q3', 'Q4'], last: 2, fixed: 'Reforço' },
    },
    pairs: [['S1', 'Q1'], ['S2', 'D2'], ['D3', 'S4']],
    lastPair: 3, pairForMeeting: true,
  }
}

const worship = date => newService('porteiros', date)
const rjm = date => sundayMeeting('porteiros', date)
function roster(...rows) {
  const people = Object.values(rules().cycles).flatMap(c => [...c.order, c.fixed].filter(Boolean))
  return { team: 'porteiros', month: '2027-02', people, rows, reserve: '', blocks: [] }
}
const names = row => row.slots.map(s => s.name)

test('porteiros sem o serviço não entram no ciclo do dia, no reforço, no ensaio ou na dupla', () => {
  const team = 'porteiros'
  const rows = [worship('2027-02-01'),worship('2027-02-04'),
    {...worship('2027-02-07'),service:'Ensaio local + culto'}, rjm('2027-02-07'),
    newService(team,'2027-02-09',true),worship('2027-02-14')]
  const access = {team,custom:[],members:[
    {name:'S1',services:['R.J.M.']}, {name:'Q1',services:['Culto','Culto extra']},
    {name:'Reforço',services:[]},{name:'D2',services:['Culto']},
  ]}
  const draft = roster(...rows)
  const issues = fillPorteiros(draft,undefined,rules(),access)
  assert.deepEqual(names(rows[0]),['S3','S4','','S2'])
  assert.deepEqual(names(rows[1]),['Q3','Q4','Q1','Q2',''])
  assert.deepEqual(names(rows[2]),['D4','D1','','D3','Fixo'])
  assert.deepEqual(names(rows[4]),['','Q1'])
  assert.deepEqual(names(rows[5]),['D1','D2','D3','D4','Fixo'])
  assert.match(issues.join(), /S1 sem habilitação para Culto extra/)
  assert.match(issues.join(), /Q1 sem habilitação para R.J.M./)
  assert.equal(draft.reserve,'')
  draft.reserve = 'S1 e Q1'
  rows[0].slots[2].name='S1'
  assert.match(fillPorteiros(draft,undefined,rules(),access).join(), /S1 sem habilitação para Culto/)
  assert.equal(draft.reserve,'S1 e Q1')
  assert.equal(rows[0].slots[2].name,'S1')
})

test('a reserva de extras exige habilitação mesmo antes de haver serviço datado', () => {
  const draft = roster(rjm('2027-02-14'))
  const access = {team:'porteiros',custom:[],members:[{name:'S1',services:['R.J.M.']}]}
  const warnings = fillPorteiros(draft,undefined,rules(),access)
  assert.equal(draft.reserve,'')
  assert.match(warnings.join(), /S1 sem habilitação para Culto extra/)
})

test('os três ciclos avançam separadamente, sem usar as datas adjacentes do Excel duas vezes', () => {
  const previous = { ...roster(worship('2027-02-01'), worship('2027-02-04')), month: '2027-01' }
  const calendar = roster(worship('2027-02-14'), worship('2027-02-07'), worship('2027-02-01'), worship('2027-02-04'))
  assert.deepEqual(fillPorteiros(calendar, previous, rules()), [])
  assert.deepEqual(calendar.rows.map(names), [
    ['D1', 'D2', 'D3', 'D4', 'Fixo'],
    ['D4', 'D1', 'D2', 'D3', 'Fixo'],
    ['S3', 'S4', 'S1', 'S2'],
    ['Q3', 'Q4', 'Q1', 'Q2', 'Reforço'],
  ])
  const snapshot = structuredClone(calendar)
  fillPorteiros(calendar, previous, rules())
  assert.deepEqual(calendar, snapshot)
})

test('dupla do mês acompanha reunião autorizada sem criar vagas na R.J.M.', () => {
  const meeting = { date: '2027-02-06', service: 'Reunião de encarregados', time: '14:00',
    slots: [{post:'Pátio',name:''}, {post:'Pátio',name:''}] }
  const draft = roster(meeting, rjm('2027-02-07'))
  const config = rules()
  config.pairs[0][1] = 'q1'
  fillPorteiros(draft, undefined, config)
  assert.equal(draft.reserve, 'S1 e Q1')
  assert.deepEqual(names(meeting), ['S1','Q1'])
  assert.equal(draft.rows[1].slots.length, 0)
  meeting.slots[1].name = ''
  config.pairForMeeting = false
  assert.match(fillPorteiros(draft, undefined, config).join(), /Confirme os postos/)
  assert.deepEqual(names(meeting), ['S1',''])
})

test('indisponibilidade da manhã impede a dupla automática, sem inventar um substituto', () => {
  const draft = roster(rjm('2027-02-07'), worship('2027-02-07'))
  draft.blocks.push({ name:'S1', start:'2027-02-07', end:'2027-02-07', shift:'morning', service:'' })
  assert.match(fillPorteiros(draft, undefined, rules()).join(), /S1 está indisponível/)
  assert.equal(draft.reserve, '')
  draft.reserve = 'S1 e Q1'
  assert.match(fillPorteiros(draft, undefined, rules()).join(), /dupla mensal/)
  assert.equal(draft.reserve, 'S1 e Q1')
})

test('o ensaio usa a equipe do culto, respeita o turno e não desloca o ciclo seguinte', () => {
  const rehearsal = { ...worship('2027-02-07'), service: 'Ensaio local + culto', time: '17:00 / 19:30' }
  const draft = roster(rehearsal, worship('2027-02-14'))
  draft.blocks.push({ name:'D2', start:'2027-02-07', end:'2027-02-07', shift:'afternoon', service:'Ensaio local' })
  const warnings = fillPorteiros(draft, undefined, rules())
  assert.match(warnings.join(), /chegar mais cedo/)
  assert.match(warnings.join(), /D2 está indisponível/)
  assert.deepEqual(names(rehearsal), ['D4', 'D1', '', 'D3', 'Fixo'])
  assert.deepEqual(names(draft.rows[1]), ['D1', 'D2', 'D3', 'D4', 'Fixo'])
})

test('preserva uma inversão manual e não duplica a pessoa nem reinicia a série', () => {
  const draft = roster(worship('2027-02-01'), worship('2027-02-08'))
  draft.rows[0].slots[0].name = 'S4'
  draft.reserve = 'D2 e S2'
  fillPorteiros(draft, undefined, rules())
  assert.deepEqual(names(draft.rows[0]), ['S4','S3','S1','S2'])
  assert.deepEqual(names(draft.rows[1]), ['S4','S1','S2','S3'])
  assert.equal(draft.reserve, 'D2 e S2')
})

test('mês anterior com cancelamento avança por data, sem contar duplicatas nem datas de março', () => {
  const previous = roster(...['01','08','08','22'].map(d=>worship('2027-02-'+d)), worship('2027-03-01'))
  const draft = { ...roster(worship('2027-03-01')), month:'2027-03' }
  fillPorteiros(draft, previous, rules())
  assert.deepEqual(names(draft.rows[0]), ['S2','S3','S4','S1'])
  assert.equal(draft.reserve, 'S2 e D2')
})

test('não autoriza um posto fora do pátio para o fixo nem sobrescreve a edição', () => {
  const draft = roster(worship('2027-02-07'))
  draft.rows[0].slots[0].name = 'Fixo'
  assert.match(fillPorteiros(draft, undefined, rules()).join(), /só atende no pátio/)
  assert.equal(draft.rows[0].slots[0].name, 'Fixo')
  assert.equal(names(draft.rows[0]).filter(name=>name==='Fixo').length, 1)
})

test('uma troca manual das vagas de pátio não elimina o reforço nem cria vaga extra', () => {
  const draft = roster(worship('2027-02-04'), worship('2027-02-11'))
  draft.rows[0].slots[4].name = 'Q2'
  draft.rows[1].slots[2].name = 'Reforço'
  fillPorteiros(draft, undefined, rules())
  assert.deepEqual(names(draft.rows[0]), ['Q3','Q4','Q1','Reforço','Q2'])
  assert.deepEqual(names(draft.rows[1]), ['Q4','Q1','Reforço','Q3','Q2'])
})
