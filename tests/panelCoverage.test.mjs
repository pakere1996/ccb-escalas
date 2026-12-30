import assert from 'node:assert/strict'
import test from 'node:test'
import { fillPorteiros } from '../src/lib/autoPorteiros.ts'
import { draftWarnings, newService, sundayMeeting } from '../src/lib/draft.ts'
import { printTable } from '../src/lib/printTable.ts'
import { atLimit, defaultSetup, profileFor, rulesWithProfiles, setupWarnings } from '../src/lib/teamSetup.ts'

const roster = (team, rows) => ({
  team, month: '2027-02', people: ['A','B'], rows, blocks: [], reserve: team === 'porteiros' ? 'A e B' : '',
})
const rules = { month:'2027-01', cycles:{}, pairs:[['A','B']], lastPair:1 }

test('Porta mantém o teto de quatro no filtro manual e na validação com limite em branco', () => {
  const setup = defaultSetup('porta')
  const current = roster('porta',['01','04','07','08'].map(day => newService('porta','2027-02-'+day)))
  for (const row of current.rows) row.slots[0].name='A'
  const next = newService('porta','2027-02-11')
  next.slots[0].name = 'A'
  assert.equal(atLimit(setup,'A',current,next.id),true)
  setup.profiles=[{...profileFor(setup,'A'),limit:0}]
  assert.equal(rulesWithProfiles({porta:[]},setup).porta[0].limit,4)
  assert.equal(atLimit(setup,'A',current,next.id),true)
  assert.match(setupWarnings(setup,current,next).join(),/limite/)
  assert.equal(atLimit(setup,'A',current,current.rows[0].id),false)
  assert.deepEqual(setupWarnings(setup,current,current.rows[0]),[])
  setup.profiles[0].limit=2
  assert.equal(atLimit(setup,'A',current,current.rows[0].id),true)
  assert.equal(atLimit(defaultSetup('som'),'A',{...current,team:'som'}),false)
})

test('a lista avisa de bloqueio na dupla já salva, mesmo antes da próxima geração', () => {
  const meeting = sundayMeeting('porteiros','2027-02-07')
  const other = sundayMeeting('porteiros','2027-02-14')
  const current = roster('porteiros',[meeting,other])
  current.blocks=[{id:'block',name:'A',start:meeting.date,end:meeting.date,service:meeting.service,shift:'morning'}]
  const before = structuredClone(current)
  assert.match(draftWarnings(current,meeting).join(),/indisponibilidade de A/)
  assert.deepEqual(draftWarnings(current,other),[])
  assert.deepEqual(current,before)
  assert.doesNotMatch(JSON.stringify(printTable(current)),/indisponibilidade|block|morning/)
  current.blocks[0].shift='night'
  assert.deepEqual(draftWarnings(current,meeting),[])
  current.blocks[0].shift='all'
  meeting.slots=[{post:'Pátio',name:'B'}]
  assert.deepEqual(draftWarnings(current,meeting),[])
})

test('dupla identifica conflito de horário e restrições do perfil, sem inventar dois postos na escala', () => {
  const meeting = sundayMeeting('porteiros','2027-02-07')
  const extra = newService('porteiros',meeting.date,true)
  extra.time='10:00 / 19:30'
  extra.slots=[{post:'Pátio',name:'B'}]
  const current = roster('porteiros',[meeting,extra])
  for (const row of current.rows) assert.match(draftWarnings(current,row).join(),/Conflito de horário da dupla mensal · B/)
  extra.time='19:30'
  assert.deepEqual(draftWarnings(current,meeting),[])
  const setup=defaultSetup('porteiros')
  const member=profileFor(setup,'A')
  setup.profiles=[member]
  member.week[0]=[2]
  assert.match(setupWarnings(setup,current,meeting).join(),/disponibilidade de A/)
  member.week[0]=[0]
  member.solo=false
  assert.deepEqual(setupWarnings(setup,current,meeting),[])
  setup.profiles.push({...profileFor(setup,'B'),solo:false})
  assert.match(setupWarnings(setup,current,meeting).join(),/acompanhamento/)
  assert.deepEqual(meeting.slots,[])
})

test('o limite considera os postos com nomes, sem contar a dupla de reserva nas R.J.M.', () => {
  const meetings=['07','14','21','28'].map(day=>sundayMeeting('porteiros','2027-02-'+day))
  const current=roster('porteiros',[...meetings])
  const setup=defaultSetup('porteiros')
  setup.profiles=current.people.map(name=>({...profileFor(setup,name),limit:1}))
  assert.equal(atLimit(setup,'A',current),false)
  const extra=newService('porteiros','2027-02-02',true)
  extra.time='19:30'
  current.rows.unshift(extra)
  current.reserve=''
  assert.deepEqual(fillPorteiros(current,undefined,rules,undefined,setup),[])
  assert.equal(current.reserve,'A e B')
  assert.equal(atLimit(setup,'A',current),true)
  assert.deepEqual(fillPorteiros(current,undefined,rules,undefined,setup),[])
  for (const row of current.rows) assert.deepEqual(setupWarnings(setup,current,row),[])
  assert.equal(current.rows.flatMap(r=>r.slots).length,2)
})

test('a coluna da R.J.M. identifica os postos personalizados, inclusive com o culto na mesma linha', () => {
  for (const team of ['som','porta','organistas']) {
    const meeting=sundayMeeting(team,'2027-02-07')
    meeting.slots[0].name='A'
    meeting.slots.push({post:'Interpretação',name:'B'},{post:'Apoio local',name:''})
    const current=roster(team,[meeting])
    const expected='A\nInterpretação · B*\nApoio local · A definir'
    assert.equal(printTable(current,[],['B']).rows[0].cells.at(-1),expected)
    current.rows.push(newService(team,meeting.date))
    const combined=printTable(current,[],['B'])
    assert.equal(combined.rows.length,1)
    assert.equal(combined.rows[0].cells.at(-1),expected)
    assert.equal(combined.headings.at(-1),'R.J.M. · 10h')
  }
})
