import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredCalendar, defaultFixedRules, fixedDates, fixedRule, ruleIssue } from '../src/lib/fixedSchedule.ts'
import { defaultSetup } from '../src/lib/teamSetup.ts'
import { regularServices } from '../src/lib/draft.ts'
import { organOptions } from '../src/types/draft.ts'

const base = {team:'som',month:'2027-02',rows:[],people:[],blocks:[],reserve:''}
const calendar = schedule => configuredCalendar(base,{...defaultSetup(base.team),schedule})
const withoutIds = rows => rows.map(({date,time,service,slots})=>({date,time,service,slots}))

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
