import test from 'node:test'
import assert from 'node:assert/strict'
import {historicalTeam,historicalDays,serviceSuggestions,applySuggestions} from '../src/lib/dyadSuggestions.ts'
import {allowsService} from '../src/lib/serviceAccess.ts'
import {serviceLabel} from '../src/lib/services.ts'

test('o catálogo de consulta não modifica as fichas ou os serviços ao abrir',()=>{
  assert.equal(Object.keys(historicalTeam).length,4)
  assert.match(historicalTeam.organistas.posts,/Meia Hora e Culto/)
  for(const team of Object.keys(historicalTeam)){
    const access={team,custom:['Batismo','Ensaio regional'],inactive:['Ensaio regional'],members:[{name:'Exemplo',services:['Culto']}]}
    const options=serviceSuggestions(access)
    assert.equal(options.length+historicalDays.length,18)
    assert.equal(options.filter(s=>s.exists).length,1)
    assert.equal(options.filter(s=>s.archived).length,1)
    for(const name of ['Batismo','Ensaio regional','Inexistente']) assert.throws(()=>applySuggestions(access,[name]))
    const chosen=options.filter(s=>!s.exists&&!s.archived).map(s=>s.name)
    const result=applySuggestions(access,chosen)
    assert.equal(access.custom.length,2)
    assert.equal(result.custom.length,15)
    assert.deepEqual(result.members,access.members)
    assert.deepEqual(result.inactive,access.inactive)
    for(const name of chosen)assert.equal(allowsService(result,'Exemplo',name),false)
  }
})
test('as siglas e os nomes próprios continuam legíveis no calendário e no PNG',()=>{
  assert.equal(serviceLabel('rma - reunião ministerial administrativa'),'RMA - Reunião ministerial administrativa')
  assert.equal(serviceLabel('RMG - REUNIÃO MINISTERIAL GERAL'),'RMG - Reunião ministerial geral')
  assert.equal(serviceLabel('santa ceia'),'Santa Ceia')
})
