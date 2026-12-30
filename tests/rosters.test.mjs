import test from 'node:test'
import assert from 'node:assert/strict'
import { draftWarnings, isBlocked, regularServices } from '../src/lib/draft.ts'

test('calendário manual separa postos, domingos e reforço e não transfere nomes ou especiais', () => {
  const som=regularServices('som','2027-01')
  const porta=regularServices('porta','2027-01')
  const porteiros=regularServices('porteiros','2027-01')
  assert.equal(som.length,13)
  assert.equal(som[0].date,'2027-01-03')
  assert.deepEqual(som[0].slots.map(s=>s.post),['Oficial','R.J.M.'])
  assert.deepEqual(porta[0].slots.map(s=>s.post),['Principal','Lateral','R.J.M.'])
  assert.deepEqual(porteiros.slice(0,3).map(r=>r.slots.length),[5,4,5])
  assert.ok([...som,...porta,...porteiros].every(r=>r.slots.every(s=>s.name==='')))
  assert.equal(regularServices('som','2027-02').length,12)
})

test('o aviso distingue o horário do ensaio, o do culto e o da R.J.M. sem hora confirmada',()=>{
  const row={date:'2027-01-03',service:'ENSAIO LOCAL / CULTO',time:'17:00 / 19:30'}
  const slot={post:'Oficial',name:'Teste'}
  const b={name:'Teste',start:row.date,end:row.date,shift:'night',service:'Culto'}
  assert.ok(isBlocked(row,slot,[b]))
  assert.equal(isBlocked(row,slot,[{...b,shift:'morning'}]),false)
  assert.ok(isBlocked(row,slot,[{...b,service:'Ensaio local',shift:'afternoon'}]))
  assert.equal(isBlocked(row,{...slot,post:'R.J.M.'},[b]),false)
  assert.ok(isBlocked(row,{...slot,post:'R.J.M.'},[{...b,service:'R.J.M.',shift:'morning'}]))
  assert.equal(isBlocked(row,slot,[{...b,end:'2027-01-02'}]),false)
})

test('avisos de vagas e repetições não alteram a escala',()=>{
  const row=regularServices('porta','2027-01')[0]
  row.slots[0].name=row.slots[1].name='Pessoa fictícia'
  const saved=structuredClone(row)
  const issues=draftWarnings({rows:[row],blocks:[]},row)
  assert.equal(issues.length,2)
  assert.deepEqual(row,saved)
})
