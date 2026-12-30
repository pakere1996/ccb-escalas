import test from 'node:test'
import assert from 'node:assert/strict'
import { propose } from '../src/lib/autoRoster.ts'
import { newService, regularServices } from '../src/lib/draft.ts'

const people = Array.from({ length:7 },(_,i)=>'Exemplo '+i)
const rules = {
  som:people.map((name,i)=>({ name, weekdays:[0,1,4,6], rjm:i>1, skipEdges:false,
    meeting:0, rehearsal:0, extra:0 })),
  porteiros:{month:'2027-01'},
}
const base = {team:'som',month:'2027-02',people,rows:[],blocks:[],reserve:''}

test('as habilitações pertencem a uma única equipe e não alteram a escala de entrada', () => {
  const access = {team:'porta',custom:[],members:[]}
  const before = structuredClone(base)
  assert.throws(() => propose(base,undefined,rules,true,access), /outra equipe/)
  assert.deepEqual(base,before)
})

test('o Som não preenche Outro, serviços avulsos ou personalizados sem autorização individual', () => {
  const rows = ['Outro','Reunião avulsa','Reunião especial'].map((service,i) => ({
    ...newService('som',['2027-02-01','2027-02-04','2027-02-08'][i]),service,
  }))
  const access = {team:'som',custom:['Reunião especial'],members:[]}
  const result = propose({...base,rows},undefined,rules,false,access)
  assert.equal(result.assigned,0)
  assert.equal(result.vacancies,3)
  assert.equal(propose({...base,rows},undefined,rules,false).assigned,3)
})

test('o Som exige os dois serviços no bloco, respeita tipos personalizados e reserva apenas quem atende extras', () => {
  const special = 'Reunião especial'
  const rows = [
    ['01','Culto'],['02',special],['04','Culto extra'],['06','Reunião de encarregados'],
    ['07','R.J.M.'],['07','Ensaio local + culto'],['11','Mocidade'],
  ].map(([day,service]) => ({...newService('som','2027-02-'+day),service}))
  const services = [['Culto'],['Culto','Ensaio local'],['R.J.M.'],['Culto extra'],[special],[],[]]
  const access = {team:'som',custom:[special],members:people.map((name,i)=>({name,services:services[i]}))}
  const config = {...rules,som:rules.som.map(p=>({...p,weekdays:[0,1,2,3,4,5,6]}))}
  const {roster,vacancies} = propose({...base,rows},undefined,config,false,access)
  assert.deepEqual(roster.rows.slice(1).map(r=>r.slots[0].name),[people[4],people[3],'',people[2],people[1],''])
  assert.ok([people[0],people[1]].includes(roster.rows[0].slots[0].name))
  assert.equal(roster.reserve,people[3])
  assert.equal(vacancies,2)
  assert.ok(rows.every(row=>!row.slots[0].name))
  const saved = {...roster,reserve:people[0]}
  saved.rows[3].slots[0].name = people[5]
  const revised = propose(saved,undefined,config,false,access)
  assert.equal(revised.roster.rows[3].slots[0].name, people[5])
  assert.equal(revised.roster.reserve, people[0])
  assert.match(revised.warnings.join(),/Exemplo 5 sem habilitação/)
  assert.match(revised.warnings.join(),/Exemplo 0 sem habilitação para a reserva/)
})

test('organistas respeitam a seleção individual em serviços regulares e extras já cadastrados', () => {
  const team = 'organistas'
  const rows = [['01','Culto'],['02','Reunião especial'],['04','Culto extra'],['07','R.J.M.'],['08','Culto']]
    .map(([day,service])=>({...newService(team,'2027-02-'+day),service}))
  rows[4].slots[0].name = 'A'
  const input = {...base,team,rows,people:['A','B','C'],organServices:['Culto','R.J.M.']}
  const access = {team,custom:['Reunião especial'],members:[
    {name:'A',services:['Reunião especial']},{name:'B',services:['Culto']},{name:'C',services:['Culto extra']},
  ]}
  const result = propose(input,undefined,undefined,false,access)
  assert.deepEqual(result.roster.rows.map(r=>r.slots[0].name),['B','A','C','','A'])
  assert.equal(result.vacancies,1)
  assert.match(result.warnings.join(),/A sem habilitação para Culto/)
  assert.deepEqual(propose(input,undefined,undefined,false).roster.rows.map(r=>r.slots[0].name),['A','','','A','A'])
})

test('completa um calendário de doze cultos sem sobrescrever o rascunho, os extras ou nomes manuais',()=>{
  const rows=regularServices('som',base.month).filter(r=>r.service.includes('ulto')).map(r=>newService('som',r.date))
  assert.equal(rows.length,12)
  rows[0].slots[0].name=people[0]
  rows[1].slots[0].name=people[1]
  const input={...base,rows}
  const initial=structuredClone(input)
  const result=propose(input,undefined,rules)
  assert.deepEqual(initial,input)
  assert.equal(result.assigned,15)
  assert.equal(result.added,5)
  assert.equal(result.vacancies,0)
  const plan=result.roster
  assert.ok(plan.reserve)
  for(const r of rows.slice(0,2)) assert.deepEqual(plan.rows.find(o=>o.id===r.id).slots,r.slots)
  assert.deepEqual(plan.rows.filter(r=>r.date==='2027-02-07').map(r=>[r.service,r.time]),[
    ['R.J.M.','10:00'],['Ensaio local + culto','17:00 / 19:30'],
  ])
  assert.equal(plan.rows.find(r=>r.date==='2027-02-06').time,'14:00')
  assert.deepEqual(propose(plan,undefined,rules).roster,plan)
  const changed={...plan,rows:plan.rows.filter(r=>r.date!=='2027-02-06')}
  assert.deepEqual(propose(changed,undefined,rules).roster,changed)
})

test('gera também quando o domingo é o primeiro dia e respeita uma reunião já remarcada',()=>{
  for(const month of ['2027-08','2028-01','2028-02','2028-12']) {
    const rows=regularServices('som',month)
    const first=rows.find(r=>r.service==='Ensaio local + culto')
    const meeting=rows.find(r=>r.service==='Reunião de encarregados')
    assert.ok(first.date.slice(-2)<='07' && meeting.date.slice(-2)<='07')
    assert.equal(new Date(first.date).getUTCDay(),0)
    assert.equal(new Date(meeting.date).getUTCDay(),6)
  }
  const special={...newService('som','2027-02-13'),service:'Reunião de encarregados',time:'15:00'}
  const result=propose({...base,rows:[special]},undefined,rules).roster
  assert.deepEqual(result.rows.filter(r=>r.service===special.service).map(r=>r.time),['15:00'])
})

test('som respeita habilitações, espaçamento, restrições e reserva sem data',()=>{
  const blocks=people.slice(2,6).map(name=>({name,start:'2027-02-07',end:'2027-02-07',service:'',shift:'morning'}))
  const {roster}=propose({...base,blocks},undefined,rules)
  const morning=roster.rows.filter(r=>r.service==='R.J.M.')
  assert.equal(morning[0].slots[0].name,people[6])
  assert.equal(new Set(morning.map(r=>r.slots[0].name)).size,4)
  for(const r of morning) {
    assert.notEqual(roster.rows.find(other=>other.date===r.date&&other!==r).slots[0].name,r.slots[0].name)
  }
  const loads=people.map(p=>roster.rows.filter(r=>r.slots[0].name===p).length)
  assert.ok(Math.max(...loads)-Math.min(...loads)<=1)
  const blocked=propose({...base,blocks:people.map(name=>({...blocks[0],name}))},undefined,rules)
  assert.ok(blocked.vacancies>0)
  assert.ok(blocked.warnings.some(m=>m.includes('vaga')))
  assert.throws(()=>propose({...base,month:'2027-01'},undefined,rules))
})

test('organistas têm lista, serviços e rodízios próprios, com continuidade e indisponibilidades',()=>{
  const org={...base,team:'organistas',people:['Pessoa A','Pessoa B','Pessoa C'],organServices:['R.J.M.','Ensaio local']}
  assert.throws(()=>propose({...org,people:[]}))
  const first=propose(org).roster
  assert.equal(first.rows.length,5)
  assert.ok(first.rows.every(row=>row.slots[0].post==='Organista'))
  assert.equal(first.rows.at(-1).slots[0].name,'Pessoa A')
  const next=propose({...org,month:'2027-03'},first).roster
  assert.equal(next.rows[0].slots[0].name,'Pessoa B')
  const blocked=propose({...org,blocks:[{name:'Pessoa A',start:'2027-02-07',end:'2027-02-07',service:'R.J.M.',shift:'all'}]}).roster
  assert.equal(blocked.rows[0].slots[0].name,'Pessoa B')
  assert.equal(blocked.rows[1].slots[0].name,'Pessoa A')
})
