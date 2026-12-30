import test from 'node:test'
import assert from 'node:assert/strict'
import { assignmentLabel, RJM, serviceKey, serviceLabel } from '../src/lib/services.ts'
import { draftWarnings, isBlocked, normalizeRoster, regularServices } from '../src/lib/draft.ts'

test('calendário separa serviços regulares, reunião, ensaio e reforços sem transferir nomes', () => {
  const som=regularServices('som','2027-01')
  const porta=regularServices('porta','2027-01')
  const porteiros=regularServices('porteiros','2027-01')
  for (const rows of [som,porta,porteiros]) {
    assert.equal(rows.length,rows===porta?18:19)
    const meetings=rows.filter(r=>r.service===RJM)
    assert.deepEqual(meetings.map(r=>r.date.slice(-2)),['03','10','17','24','31'])
    assert.ok(meetings.every(r=>r.time==='10:00'))
    assert.ok(rows.filter(r=>r.service==='Culto').every(r=>r.time==='19:30'))
  }
  assert.equal(som[0].date,'2027-01-02')
  assert.equal(som[0].service,'Reunião de encarregados')
  assert.equal(som[1].date,'2027-01-03')
  assert.deepEqual(som[1].slots.map(s=>s.post),[RJM])
  assert.deepEqual(som[2].slots.map(s=>s.post),['Oficial'])
  assert.deepEqual(porta[0].slots.map(s=>s.post),[RJM])
  assert.deepEqual(porta[1].slots.map(s=>s.post),['Principal','Lateral'])
  assert.deepEqual(porteiros.slice(1,5).map(r=>r.slots.length),[0,5,4,5])
  assert.ok([...som,...porta,...porteiros].every(r=>r.slots.every(s=>s.name==='')))
  assert.equal(regularServices('som','2027-02').length,17)
})

test('o aviso distingue o horário do ensaio, o do culto e o da R.J.M. às 10h',()=>{
  const row={date:'2027-01-03',service:'ENSAIO LOCAL / CULTO',time:'17:00 / 19:30'}
  const slot={post:'Oficial',name:'Teste'}
  const b={name:'Teste',start:row.date,end:row.date,shift:'night',service:'Culto'}
  assert.ok(isBlocked(row,slot,[b]))
  assert.equal(isBlocked(row,slot,[{...b,shift:'morning'}]),false)
  assert.ok(isBlocked(row,slot,[{...b,service:'Ensaio local',shift:'afternoon'}]))
  assert.equal(isBlocked(row,{...slot,post:'R.J.M.'},[b]),false)
  assert.ok(isBlocked(row,{...slot,post:'R.J.M.'},[{...b,service:'R.J.M.',shift:'morning'}]))
  for(const service of ['',RJM,'RJM','Reunião de Jovens e Menores']) {
    assert.ok(isBlocked(row,{...slot,post:RJM},[{...b,service,shift:'morning'}]))
    assert.equal(isBlocked(row,{...slot,post:RJM},[{...b,service,shift:'night'}]),false)
  }
  assert.ok(isBlocked(row,slot,[{...b,service:'Ensaio local + culto'}]))
  assert.equal(isBlocked(row,slot,[{...b,end:'2027-01-02'}]),false)
})

test('avisos de vagas e repetições não alteram a escala',()=>{
  const row=regularServices('porta','2027-01')[1]
  row.slots[0].name=row.slots[1].name='Pessoa fictícia'
  row.slots.push({post:'Lateral (apoio)',name:''})
  const saved=structuredClone(row)
  const issues=draftWarnings({rows:[row],blocks:[]},row)
  assert.deepEqual(issues,['Pessoa fictícia aparece em dois postos','Vaga em aberto'])
  assert.deepEqual(row,saved)
})

test('os serviços usam uma grafia única, inclusive nos registros vindos do Excel',()=>{
  for (const [raw,expected] of [
    ['  CULTO  ','Culto'],['culTO EXTRA','Culto extra'],['ENSAIO LOCAL / CULTO','Ensaio local + culto'],
    ['Ensaio local + Culto','Ensaio local + culto'],['REUNIÃO ENCARREGADOS','Reunião de encarregados'],
    ['REUNIAO DE ENCARREGADOS','Reunião de encarregados'],['CULTO ESPECIAL NA CCB','Culto especial na CCB'],
  ]) assert.equal(serviceLabel(raw),expected)
  const label='Reunião de Jovens e Menores (R.J.M.)'
  for (const raw of ['rjm','R. J. M.',RJM,'reuniao de jovens e menores',label]) {
    assert.equal(serviceKey(raw),RJM)
    assert.equal(serviceLabel(raw),label)
  }
  assert.equal(assignmentLabel({service:RJM,post:RJM,date:'2027-01-10',shift:'all'}),label+' · 10:00')
})

test('separar as colunas de domingo conserva os postos, exceções e nomes sem editar a base',()=>{
  for (const team of ['som','porta']) {
    const slots = [{post:team==='som'?'Oficial':'Principal',name:'Exemplo A'},{post:RJM,name:'EXEMPLO B'}]
    const base={team,month:'2027-01',rows:[
      {id:'rjm-2027-01-03',date:'2027-01-03',service:'ENSAIO LOCAL / CULTO',time:'17:00 / 19:30',slots},
      {id:'moved',date:'2027-01-10',service:'RJM',time:'15:00',slots:[slots[1]]},
    ],blocks:[{name:'EXEMPLO B',start:'2027-01-03',end:'2027-01-10',shift:'morning',service:'RJM'}]}
    const original=structuredClone(base)
    const next=normalizeRoster(base,true)
    assert.deepEqual(base,original)
    assert.deepEqual(normalizeRoster(next),next)
    const [morning,evening,moved]=next.rows
    assert.notEqual(morning.id,evening.id)
    assert.deepEqual(morning.slots,[slots[1]])
    assert.deepEqual(evening.slots,[slots[0]])
    assert.equal(morning.time,'10:00')
    assert.equal(evening.time,'17:00 / 19:30')
    assert.equal(evening.service,'Ensaio local + culto')
    assert.equal(moved.time,'15:00')
    assert.ok(isBlocked(morning,slots[1],next.blocks))
    assert.equal(isBlocked(moved,slots[1],next.blocks),false)
    assert.equal(isBlocked(morning,slots[1],[{...next.blocks[0],service:'',shift:'night'}]),false)
  }
})

test('a dupla mensal não infla a contagem e remover uma reunião do rascunho não a recria',()=>{
  const base={team:'porteiros',month:'2027-01',rows:[],blocks:[],reserve:'Dupla de exemplo'}
  const next=normalizeRoster(base,true)
  assert.equal(next.rows.length,5)
  assert.ok(next.rows.every(row=>!row.slots.length && !draftWarnings(next,row).length))
  assert.deepEqual(normalizeRoster(next,true),next)
  const draft={...next,rows:next.rows.slice(1)}
  assert.deepEqual(normalizeRoster(draft),draft)
})

test('som sinaliza a mesma irmã na R.J.M. e no culto da noite',()=>{
  const [a,b]=regularServices('som','2027-01').filter(r=>r.date==='2027-01-03')
  a.slots[0].name=b.slots[0].name='Exemplo A'
  const roster={team:'som',rows:[a,b],blocks:[]}
  for (const row of roster.rows) assert.match(draftWarnings(roster,row).join(),/mesma irmã/)
  b.slots[0].name='Exemplo B'
  assert.deepEqual(draftWarnings(roster,a),[])
})
