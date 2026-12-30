import test from 'node:test'
import assert from 'node:assert/strict'
import { fillPorta, rehearsalOwner } from '../src/lib/autoPorta.ts'
import { regularServices } from '../src/lib/draft.ts'

function rule(name, extra={}) {
  return { name, weekdays:[0,1,4], principal:true, lateral:true, solo:true,
    rjm:false, rehearsal:false, limit:4, ...extra }
}
function row(date, service, ...posts) {
  return { id:date+service, date, service, time:service==='R.J.M.'?'10:00':'19:30',
    slots:posts.map(post=>({ post, name:'' })) }
}
function roster(rows, rules, blocks=[]) {
  return { team:'porta', people:rules.map(p=>p.name), month:'2027-02', rows, blocks, reserve:'' }
}
const history = { team:'porta', rows:[], blocks:[] }
const names = r => r.slots.map(s=>s.name)

test('na Porta, o culto admite duas titulares, mas só quem atende ensaio recebe o bloco especial',()=>{
  const rules=[rule('A',{rehearsal:true,lateral:false,rjm:true}),rule('B',{principal:false,rehearsal:true}),
    rule('C',{solo:false}),rule('D',{rjm:true})]
  const combined=row('2027-02-07','Ensaio local + culto','Principal','Lateral')
  const morning=row('2027-02-14','R.J.M.','R.J.M.')
  const access={team:'porta',custom:[],members:[
    {name:'A',services:['Culto']},{name:'B',services:['Culto','Ensaio local']},
    {name:'C',services:[]},{name:'D',services:['R.J.M.']},
  ]}
  const r=roster([combined,morning],rules)
  fillPorta(r,history,rules,access)
  assert.deepEqual(names(combined),['A','B'])
  assert.deepEqual(names(morning),['D'])
  assert.equal(rehearsalOwner(combined,rules,[],access),'B')
  access.members[1].services=['Culto']
  const warnings=fillPorta(r,history,rules,access)
  assert.equal(rehearsalOwner(combined,rules,[],access),'')
  assert.match(warnings.join(),/titular habilitada para o ensaio/)
  assert.deepEqual(names(combined),['A','B'])
})

test('um serviço novo na Porta usa somente as titulares habilitadas para cada posto na data',()=>{
  const rules=[rule('A',{lateral:false}),rule('B',{principal:false}),rule('C')]
  const service='Reunião de estudos'
  const special=row('2027-02-04',service,'Principal','Lateral')
  const other=row('2027-02-05',service,'Principal','Lateral')
  const access={team:'porta',custom:[service],members:[
    {name:'A',services:[service]}, {name:'B',services:[service]}, {name:'C',services:['Culto']},
  ]}
  fillPorta(roster([special,other],rules),history,rules,access)
  assert.deepEqual(names(special),['A','B'])
  assert.deepEqual(names(other),['',''])
})

test('reserva titulares para as duas portas, limita cargas e alterna o ensaio',()=>{
  const rules=Array.from({length:10},(_,i)=>rule('Pessoa '+i,{rjm:i>2,rehearsal:i<2}))
  rules.push(rule('Acompanhada',{weekdays:[0],solo:false}))
  rules.push(rule('Titular',{weekdays:[1],lateral:false,limit:2}))
  const rows=regularServices('porta','2027-02')
  const combined=rows.find(r=>r.date==='2027-02-07' && r.service==='Ensaio local + culto')
  assert.equal(combined.time,'17:00 / 19:30')
  const past=row('2027-01-03',combined.service,'Principal')
  past.slots[0].name=rules[0].name
  const prev={ ...history, rows:[past] }
  const r=roster(rows,rules)
  const before=structuredClone(prev)
  assert.deepEqual(fillPorta(r,prev,rules),[])
  assert.equal(rehearsalOwner(combined,rules,[]),rules[1].name)
  assert.deepEqual(prev,before)
  const duties=rows.flatMap(r=>r.slots)
  assert.ok(duties.every(s=>s.name))
  for (const p of rules) {
    const posts=duties.filter(s=>s.name===p.name).map(s=>s.post)
    assert.ok(posts.length<=p.limit)
    if(p.solo&&p.principal&&p.lateral) {
      assert.ok(Math.abs(posts.filter(v=>v==='Principal').length-posts.filter(v=>v==='Lateral').length)<=1)
    }
  }
  const assisted=rows.filter(r=>names(r).includes('Acompanhada'))
  assert.ok(assisted.length)
  for(const meeting of assisted) {
    assert.equal(meeting.slots.find(s=>s.post==='Lateral (apoio)').name,'Acompanhada')
    assert.ok(meeting.slots.find(s=>s.post==='Lateral').name)
    assert.equal(new Set(names(meeting)).size,3)
  }
  const ready=structuredClone(r)
  fillPorta(r,prev,rules)
  assert.deepEqual(r,ready)
})

test('a R.J.M. usa habilitação própria e reserva repetições para o fim do mês',()=>{
  const rules=['A','B','C','D'].map(n=>rule(n,{weekdays:[],rjm:true}))
  const old=row('2027-01-03','R.J.M.','R.J.M.')
  old.slots[0].name='A'
  const rows=regularServices('porta','2027-02').filter(r=>r.service==='R.J.M.')
  const r=roster(rows,rules,[{name:'B',start:'2027-02-07',end:'2027-02-28',shift:'night',service:''}])
  assert.deepEqual(fillPorta(r,{...history,rows:[old]},rules),[])
  assert.equal(new Set(rows.flatMap(names)).size,4)
  assert.equal(rows.at(-1).slots[0].name,'A')
})

test('mantém escolhas do responsável e deixa vagas diante de impedimentos',()=>{
  const rules=[rule('A',{limit:1}),rule('B',{principal:false}),rule('C',{solo:false})]
  const first=row('2027-02-01','Culto','Principal','Lateral')
  first.slots[0].name='A'
  const second=row('2027-02-04','Culto','Principal','Lateral')
  const r=roster([first,second],rules,[{name:'B',start:first.date,end:first.date,shift:'night',service:'Culto'}])
  r.people.push('Sem perfil')
  const issues=fillPorta(r,history,rules)
  assert.match(issues.join(' '),/habilitações/)
  assert.match(issues.join(' '),/01\/02 · Lateral/)
  assert.match(issues.join(' '),/04\/02 · Principal/)
  assert.deepEqual(names(first),['A',''])
  assert.deepEqual(names(second),['','B','C'])
})

test('não cria um posto extra de ensaio nem presume habilitação',()=>{
  const rules=[rule('A'),rule('B')]
  const s=row('2027-02-07','Ensaio local + culto','Principal','Lateral')
  const r=roster([s],rules)
  assert.match(fillPorta(r,history,rules).join(' '),/ensaio/)
  assert.equal(rehearsalOwner(s,rules,[]),'')
  assert.equal(s.slots.length,2)
})
