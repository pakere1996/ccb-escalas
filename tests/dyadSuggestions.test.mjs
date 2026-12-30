import test from 'node:test'
import assert from 'node:assert/strict'
import {historicalTeam,historicalDays,serviceSuggestions,applySuggestions,withHistoricalServices} from '../src/lib/dyadSuggestions.ts'
import {allowsService,serviceCatalog} from '../src/lib/serviceAccess.ts'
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

test('a projeção das 12 opções antigas acrescenta as três omitidas sem copiar a habilitação de nomes parecidos',()=>{
  const sameAsBefore=['Reunião de encarregados','Mocidade','Culto extra']
  const missing=['Reunião de encarregados e instrutores da música','Reunião para mocidade','Serviço extra']
  for(const team of Object.keys(historicalTeam)){
    const access={team,custom:[],members:[{name:'Exemplo',services:sameAsBefore}]}
    access.custom=serviceSuggestions(access).filter(s=>!s.similar).map(s=>s.name)
    assert.equal(access.custom.length,12)
    const original=structuredClone(access)
    const updated=withHistoricalServices(access)
    assert.deepEqual(access,original)
    assert.deepEqual(updated.custom,[...original.custom,...missing])
    assert.equal(serviceCatalog(updated).length,21)
    assert.deepEqual(updated.members,original.members)
    for(const type of sameAsBefore)assert.ok(allowsService(updated,'Exemplo',type))
    for(const type of missing)assert.ok(!allowsService(updated,'Exemplo',type))
    assert.equal(withHistoricalServices(updated),updated)
  }
})

test('a projeção preserva a grafia, as seleções individuais e os serviços arquivados',()=>{
  const access={team:'som',custom:['SANTA-CEIA','Culto para jovens','Servico extra','Local'],
    inactive:['Servico extra'],members:[{name:'Exemplo',services:['Local','SANTA-CEIA','Servico extra']}]}
  const old=structuredClone(access)
  const updated=withHistoricalServices(access)
  assert.deepEqual(access,old)
  assert.deepEqual(updated.inactive,old.inactive)
  assert.deepEqual(updated.members,old.members)
  assert.deepEqual(updated.custom.slice(0,old.custom.length),old.custom)
  assert.equal(updated.custom.length,16)
  assert.ok(!updated.custom.includes('Santa Ceia')&&!updated.custom.includes('Serviço extra'))
  assert.ok(!allowsService(updated,'Exemplo','Serviço extra'))
  assert.equal(withHistoricalServices(updated),updated)
})

test('a leitura preserva os demais tipos mesmo no limite ou com uma configuração inválida',()=>{
  const custom=Array.from({length:47},(_,i)=>'Tipo '+i)
  const access={team:'porta',custom,members:[]}
  const updated=withHistoricalServices(access)
  assert.deepEqual(updated.custom,[...custom,'Batismo'])
  assert.equal(withHistoricalServices(updated),updated)
  for(const malformed of [{custom:null},{custom:[null]},{inactive:42},{inactive:[false]}]){
    const doc={...access,...malformed}
    assert.equal(withHistoricalServices(doc),doc)
  }
})
