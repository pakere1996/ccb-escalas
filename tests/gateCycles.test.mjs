import test from 'node:test'
import assert from 'node:assert/strict'
import { changeOrder, gateDraft, gateIssues } from '../src/lib/gateCycles.ts'
import { fillPorteiros } from '../src/lib/autoPorteiros.ts'
import { regularServices } from '../src/lib/draft.ts'
import { defaultSetup, rulesWithProfiles } from '../src/lib/teamSetup.ts'

const people = ['A','B','C','D','E','F']
const reference = {
  month:'2027-01',
  cycles:{
    0:{order:['A','B','C','D'],fixed:'E',last:1},
    1:{order:['B','C','D','A'],last:4},
    4:{order:['A','D','C','B'],fixed:'F',last:2},
  },
  pairs:[['A','C'],['B','F'],['D','C']],lastPair:2,pairForMeeting:true,
}

test('a ficha vazia permite iniciar o rodízio no mês anterior e não presume integrantes',()=>{
  const empty = gateDraft('2027-01',[])
  assert.equal(empty.month,'2026-12')
  assert.deepEqual(empty.cycles[0].order,['','','',''])
  assert.deepEqual(empty.pairs,[['','']])
  assert.deepEqual(Object.keys(gateIssues(empty,[])),['0','1','4','pairs'])
  assert.equal('fixed' in empty.cycles[1],false)
  assert.equal(empty.pairForMeeting,false)
  const started=gateDraft('2027-02',people,{month:'2027-01',cycles:{},pairs:[],lastPair:0})
  assert.equal(started.cycles[1].order.length,4)
  assert.equal(started.lastPair,0)
})

test('uma referência válida pode ser salva intacta, sem alterar a origem ou a configuração das outras equipes',()=>{
  const original=structuredClone(reference)
  const draft=gateDraft('2027-03',people,reference)
  assert.deepEqual(gateIssues(draft,people),{})
  assert.deepEqual(draft,reference)
  draft.pairs[1].reverse()
  draft.cycles[0].order.reverse()
  draft.pairForMeeting=false
  const base={porteiros:reference,porta:[],som:[]}
  const merged=rulesWithProfiles(base,{...defaultSetup('porteiros'),gate:draft})
  assert.deepEqual(merged.porteiros,draft)
  assert.deepEqual(base.porteiros,original)
  assert.equal(merged.som,base.som)
  assert.equal(merged.porta,base.porta)
})

test('impede reforço indevido, repetição, ambiguidade, índices inválidos e participantes fora do cadastro',()=>{
  for (const [section,change] of [
    ['month',d=>{d.month='2027-13'}],
    [0,d=>{d.cycles[0].fixed='A'}],
    [0,d=>{d.cycles[0].fixed=''}],
    [1,d=>{d.cycles[1].order[0]='E'}],
    [1,d=>{d.cycles[1].fixed='F'}],
    [4,d=>{d.cycles[4].order[0]='E'}],
    [4,d=>{d.cycles[4].order[0]='F'}],
    [4,d=>{d.cycles[4].order.pop()}],
    [4,d=>{d.cycles[4].order[1]='X'}],
    [4,d=>{d.cycles[4].order[1]='A'}],
    [4,d=>{d.cycles[4].last=0}],
    [0,d=>{d.cycles[0].last=5}],
    ['pairs',d=>{d.pairs[0]=['A','A']}],
    ['pairs',d=>{d.pairs[0]=['B','X']}],
    ['pairs',d=>{d.pairs=Array.from({length:129},()=>['A','B'])}],
    ['pairs',d=>{d.lastPair=4}],
  ]) {
    const draft=structuredClone(reference)
    change(draft)
    assert.ok(gateIssues(draft,people)[section])
  }
  assert.ok(gateIssues(reference,[...people,'Á'])[0])
  const renamed=gateDraft('2027-03',['Á',...people.slice(1)],reference)
  assert.equal(renamed.cycles[0].order[0],'Á')
  assert.ok(!gateIssues(renamed,['Á',...people.slice(1)])[0])
})

test('mover e remover preservam o marcador de referência ou pedem nova escolha',()=>{
  const order=['A','B','C']
  assert.deepEqual(changeOrder(order,2,0,1),{order:['B','A','C'],last:1})
  assert.deepEqual(changeOrder(order,2,1,1),{order:['A','C','B'],last:3})
  assert.deepEqual(changeOrder(order,2,0,0),{order:['B','C'],last:1})
  assert.deepEqual(changeOrder(order,2,1,0),{order:['A','C'],last:0})
  assert.deepEqual(changeOrder(order,2,0,-1),{order,last:2})
  assert.deepEqual(order,['A','B','C'])
  const changed=changeOrder(reference.pairs,2,1,-1)
  assert.deepEqual(changed.order[changed.last-1],['B','F'])
})

test('só o mês seguinte avança a Central e a dupla, e a opção da reunião é respeitada',()=>{
  function plan(month,pairForMeeting) {
    const roster={team:'porteiros',month,rows:regularServices('porteiros',month),people,blocks:[],reserve:''}
    const rules=gateDraft(month,people,{...reference,pairForMeeting})
    fillPorteiros(roster,undefined,rules)
    return roster
  }
  assert.ok(plan('2027-01',true).rows.every(r=>r.slots.every(s=>!s.name)))
  const feb=plan('2027-02',true)
  assert.equal(feb.rows.find(r=>r.date==='2027-02-01').slots[0].name,'B')
  assert.equal(feb.rows.find(r=>r.date==='2027-02-04').slots[0].name,'C')
  assert.equal(feb.reserve,'D e C')
  assert.ok(feb.rows.find(r=>r.date==='2027-02-06').slots.every(s=>s.name))
  assert.ok(plan('2027-02',false).rows.find(r=>r.date==='2027-02-06').slots.every(s=>!s.name))
})
