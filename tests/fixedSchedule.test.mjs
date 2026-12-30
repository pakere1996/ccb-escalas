import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredCalendar, conflictsWithRule, defaultFixedRules, fixedCoverage, fixedDates, fixedRule, onSingleDate,
  ruleIssue, setQuantity, singleDate } from '../src/lib/fixedSchedule.ts'
import { defaultSetup } from '../src/lib/teamSetup.ts'
import { regularServices } from '../src/lib/draft.ts'
import { organOptions } from '../src/types/draft.ts'

const base = {team:'som',month:'2027-02',rows:[],people:[],blocks:[],reserve:''}
const calendar = schedule => configuredCalendar(base,{...defaultSetup(base.team),schedule})
const withoutIds = rows => rows.map(({date,time,service,slots})=>({date,time,service,slots}))

test('os totais visíveis equivalem aos postos do calendário e à dupla mensal, mesmo antes de personalizar',()=>{
  for(const team of ['som','porta','porteiros','organistas']){
    const input={...base,team,organServices:organOptions}
    const setup=defaultSetup(team)
    for(const rule of [...defaultFixedRules(input),fixedRule('extra','Culto extra',0,'14:00'),fixedRule('moc','Mocidade',4,'20:00')]){
      const before=structuredClone(rule)
      const {posts,pair,total}=fixedCoverage(input.month,setup,rule)
      const rows=configuredCalendar(input,{...setup,schedule:[rule]})
      assert.ok(total>0)
      assert.equal(pair,team==='porteiros'&&rule.id==='rjm')
      const slots=posts.flatMap(p=>Array(p.count).fill(setup.roles[0].posts.find(q=>q.id===p.postId).name))
      for(const row of rows){
        assert.equal(total,pair?2:row.slots.length)
        assert.deepEqual(slots,row.slots.map(s=>s.post))
      }
      assert.deepEqual(rule,before)
    }
  }
  const setup=defaultSetup('porteiros')
  const totals=defaultFixedRules({...base,team:'porteiros'}).map(r=>fixedCoverage(base.month,setup,r).total)
  assert.deepEqual(totals,[2,5,5,4,5,2])
  assert.equal(fixedCoverage(base.month,setup,fixedRule('x','Culto',0,'19:30',5)).total,5)
})

test('ajustar só o pátio preserva os demais postos, os ciclos e a separação do ensaio',()=>{
  const input={...base,team:'porteiros'}
  const setup=defaultSetup(input.team)
  const rules=defaultFixedRules(input)
  const sunday=rules.find(r=>r.id==='culto-0')
  const {posts}=fixedCoverage(base.month,setup,sunday)
  const [central,,patio]=posts
  const changed=setQuantity(posts,patio.postId,4)
  assert.deepEqual(changed.map(p=>p.count),[1,1,4])
  assert.deepEqual(sunday.posts,[])
  assert.deepEqual(posts.map(p=>p.count),[1,1,3])
  assert.deepEqual(setQuantity(setQuantity(posts,central.postId,0),central.postId,1,posts),posts)
  const rows=()=>configuredCalendar(input,{...setup,schedule:rules}).filter(r=>r.date==='2027-02-07'&&r.time!=='10:00')
  assert.deepEqual(rows().map(r=>r.time),['17:00 / 19:30'])
  sunday.posts=changed
  assert.equal(fixedCoverage(input.month,setup,sunday).total,6)
  assert.deepEqual(rows().map(r=>r.slots.length),[5,6])
  sunday.posts=[]
  assert.deepEqual(rows().map(r=>r.time),['17:00 / 19:30'])
  const youth=rules.find(r=>r.id==='rjm')
  youth.posts=[{postId:patio.postId,count:1}]
  assert.deepEqual(fixedCoverage(input.month,setup,youth),{posts:youth.posts,total:1,pair:false})
})

test('uma data avulsa mantém o formato das recorrências, sem repetir no mês ou atravessar a virada do ano',()=>{
  const rule={...fixedRule('avulsa','Culto extra',0,'16:30'),posts:[{postId:'base-som-0',count:2}]}
  const single=onSingleDate(rule,'2027-12-31')
  assert.deepEqual(Object.keys(single),Object.keys(rule))
  assert.equal(single.weekday,5)
  assert.ok(singleDate(single))
  assert.equal(ruleIssue(single,defaultSetup('som')),'')
  assert.deepEqual(fixedDates('2027-12',single),['2027-12-31'])
  assert.deepEqual(fixedDates('2028-01',single),[])
  const moved=onSingleDate(single,'2028-02-29')
  assert.equal(moved.weekday,2)
  const rows=configuredCalendar({...base,month:'2028-02'},{...defaultSetup('som'),schedule:[moved]})
  assert.deepEqual(rows.map(r=>[r.date,r.time,r.slots.length]),[['2028-02-29','16:30',2]])
  assert.ok(!singleDate(onSingleDate(single,'')))
  assert.ok(!singleDate(onSingleDate(single,'2027-02-29')))
})

test('uma data avulsa conflita só com o mesmo serviço ativo no mesmo dia e horário',()=>{
  const single=onSingleDate(fixedRule('a','Culto',0,'19:30'),'2027-02-21')
  const sunday=fixedRule('b','Culto oficial',0,'19:30')
  assert.ok(conflictsWithRule(single,[sunday]))
  assert.ok(conflictsWithRule(sunday,[single]))
  assert.ok(conflictsWithRule(single,[{...single,id:'c'}]))
  for(const rule of [single,{...sunday,ordinal:2},{...sunday,active:false},{...sunday,excluded:['2027-02-21']},
    {...sunday,start:'2027-02-22'},{...sunday,service:'Mocidade'},{...sunday,time:'20:30'},
    {...sunday,start:'2027-02-14',interval:2},onSingleDate(sunday,'2027-02-28')]){
    assert.ok(!conflictsWithRule(single,[rule]))
  }
})

test('abrir e salvar os padrões preserva cultos, R.J.M., postos, ensaios e encarregados das quatro equipes',()=>{
  for (const team of ['som','porta','porteiros','organistas']) {
    for (const month of ['2027-01','2027-02','2028-02']) {
      const input = {...base,team,month,organServices:organOptions}
      const setup = defaultSetup(team)
      const expected = withoutIds(regularServices(team,month,input.organServices))
      assert.deepEqual(withoutIds(configuredCalendar(input,setup)),expected)
      const custom = {...setup,schedule:defaultFixedRules(input)}
      const result = configuredCalendar(input,custom)
      assert.deepEqual(withoutIds(result),expected)
      assert.deepEqual(configuredCalendar(input,custom),result)
      assert.equal(new Set(result.map(r=>r.id)).size,result.length)
    }
  }
  const organ = {...base,team:'organistas',organServices:['R.J.M.']}
  assert.deepEqual(defaultFixedRules(organ).map(r=>r.service),['R.J.M.'])
  assert.throws(()=>configuredCalendar(base,defaultSetup('porta')),/outra equipe/)
  assert.deepEqual(calendar([]),[])
})

test('o último e o quinto dia da semana seguem o mês civil e não se deslocam com exclusão',()=>{
  const rule = fixedRule('special','Encontro',0,'10:00',5)
  assert.deepEqual(fixedDates('2027-01',rule),['2027-01-31'])
  assert.deepEqual(fixedDates('2027-02',rule),[])
  const last = {...rule,ordinal:-1}
  assert.deepEqual(fixedDates('2027-02',last),['2027-02-28'])
  assert.deepEqual(fixedDates('2027-02',{...last,excluded:['2027-02-28']}),[])
  assert.deepEqual(fixedDates('2028-02',{...last,weekday:2}),['2028-02-29'])
  assert.deepEqual(fixedDates('2027-02',{...last,ordinal:1,start:'2027-02-08'}),[])
})

test('intervalos de semanas seguem a primeira ocorrência e atravessam meses, anos e exceções',()=>{
  const rule={...fixedRule('special','Encontro',0,'15:00'),interval:2,start:'2026-12-24',end:'2027-02-21'}
  assert.deepEqual(fixedDates('2026-12',rule),['2026-12-27'])
  assert.deepEqual(fixedDates('2027-01',rule),['2027-01-10','2027-01-24'])
  assert.deepEqual(fixedDates('2027-02',{...rule,excluded:['2027-02-07']}),['2027-02-21'])
  assert.deepEqual(fixedDates('2027-03',rule),[])
  assert.match(ruleIssue({...rule,start:''},defaultSetup(base.team)),/início/)
})

test('o calendário preserva horários personalizados ao unir ensaio e culto e não duplica coincidências',()=>{
  const a=fixedRule('a','Ensaio local',0,'16:30',1)
  const b=fixedRule('b','Culto',0,'18:00',1)
  const c=fixedRule('c','Culto',0,'20:00',1)
  const rows=calendar([a,b,c,{...c,id:'d'},{...a,id:'e',active:false}])
  assert.deepEqual(rows.map(r=>[r.id,r.service,r.time]),[
    ['fixed-a-2027-02-07','Ensaio local + culto','16:30 / 18:00'],
    ['fixed-c-2027-02-07','Culto','20:00'],
  ])
  assert.equal(calendar([{...a,excluded:['2027-02-07']},b])[0].service,'Culto')
  assert.equal(calendar([a,{...b,active:false}])[0].service,'Ensaio local')
})

test('quantidades usam os IDs dos postos ativos e rejeitam misturas de R.J.M. ou calendários conflitantes',()=>{
  const rule={...fixedRule('x','Reunião especial',2,'16:00',3),posts:[{postId:'base-som-0',count:2}]}
  const [result]=calendar([rule])
  assert.equal(result.date,'2027-02-16')
  assert.deepEqual(result.slots,[{post:'Oficial',name:''},{post:'Oficial',name:''}])
  assert.notEqual(result.slots[0],result.slots[1])
  assert.throws(()=>calendar([rule,{...rule,id:'y',posts:[]}]),/postos diferentes/)
  assert.throws(()=>calendar([{...rule,posts:[{postId:'base-som-1',count:1}]}]),/R.J.M./)
  assert.throws(()=>calendar([{...rule,posts:[{postId:'base-som-0',count:13}]}]),/12 pessoas/)
  const setup=defaultSetup('som')
  setup.roles[0].active=false
  assert.throws(()=>configuredCalendar(base,{...setup,schedule:[rule]}),/inativo/)
})
