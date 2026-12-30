import test from 'node:test'
import assert from 'node:assert/strict'
import { addServiceType, allowsService, effectiveServices, newQualifications, reserveWarning, selectedRules,
  serviceCatalog, serviceChoices, serviceTitle, serviceWarning, setMemberServices } from '../src/lib/serviceAccess.ts'
import { readServices, writeServices } from '../src/lib/panelServices.ts'
import { handleApi } from '../tools/private/worker.mjs'
import { propose } from '../src/lib/autoRoster.ts'

const people = ['A','B']
const rules = {
  som: people.map((name,i) => ({name,weekdays:[0,1,2,3,4,5,6],rjm:i===1,skipEdges:false,meeting:0,extra:0,rehearsal:0})),
  porta: people.map((name,i) => ({name,weekdays:[0,1,4],rjm:i===1,rehearsal:i===0,principal:true,lateral:true,solo:true,limit:4})),
  porteiros:{month:'2027-01'},
}
const blank = team => ({ team,custom:[],members:[] })

test('o catálogo consolida aliases e recusa nomes repetidos, agregados ou indefinidos', () => {
  const access = addServiceType(blank('som'),'  Santa   Ceia  ')
  assert.equal(serviceCatalog(access).length,7)
  assert.equal(serviceTitle('Culto'),'Culto oficial')
  assert.equal(serviceCatalog(access).at(-1),'Santa Ceia')
  for (const input of ['santa ceia','RJM','Culto oficial','R.J.M.','Reunião de Jovens e Menores','Outro','Ensaio local / culto',
    'Ensaio + Culto','Reunião dos Encarregados','   ','---','a'.repeat(81)]) assert.throws(()=>addServiceType(access,input))
  assert.throws(()=>setMemberServices(access,'A',['Inexistente']))
  assert.equal(allowsService(access,'A','Santa ceia'),false)
  assert.equal(allowsService(setMemberServices(access,'A',['Santa Ceia']),'A','SANTA CEIA'),true)
})

test('as regras são herdadas até a primeira seleção e uma lista vazia exclui todos os serviços', () => {
  const initial = blank('som')
  const applied = effectiveServices(initial,people,rules)
  assert.equal(allowsService(applied,'A','RJM'),false)
  assert.equal(allowsService(applied,'A','Culto oficial'),true)
  assert.equal(allowsService(applied,'B','Reunião de Jovens e Menores'),true)
  const next = setMemberServices(initial,'B',[])
  const view = effectiveServices(next,people,rules)
  assert.ok(!serviceChoices('som','B',rules,next).some(i=>i.selected))
  assert.match(reserveWarning('B',view),/extra/)
  assert.match(serviceWarning({service:'Culto',slots:[{name:'B'}]},view),/B/)
  assert.equal(allowsService(view,'B','R.J.M.'),false)
  assert.deepEqual(initial.members,[])
  assert.equal(selectedRules(rules,view).som[1].rjm,false)
  assert.equal(rules.som[1].rjm,true)
  assert.throws(()=>serviceChoices('som','A',rules,blank('porta')),/equipe/)
})

test('o rodízio especial depende da confirmação explícita e a seleção não altera dias nem postos',()=>{
  const access = blank('som')
  const next = setMemberServices(access,'A',['R.J.M.'])
  assert.deepEqual(newQualifications(access,next,rules),['A · R.J.M.'])
  assert.deepEqual(newQualifications(next,next,rules),[])
  const effective = effectiveServices(next,people,rules)
  const updated = selectedRules(rules,effective)
  assert.deepEqual(updated.som[0],{...rules.som[0],rjm:true})
  const input = {team:'som',month:'2027-02',rows:[],reserve:'',blocks:[],people}
  const {roster} = propose(input,undefined,updated,true,effective)
  assert.ok(roster.rows.some(r=>r.service==='R.J.M.' && r.slots[0].name==='A'))
  assert.ok(roster.rows.every(r=>r.service==='R.J.M.' || r.slots[0].name!=='A'))
  assert.equal(input.rows.length,0)
})

test('o bloco exige ensaio e culto no Som e nos Porteiros, só uma titular assume ensaio na Porta',()=>{
  for (const team of ['som','porta','porteiros']) {
    const access = setMemberServices(blank(team),'A',['Culto'])
    assert.equal(allowsService(access,'A','Ensaio local / culto'),team==='porta')
    if(team==='porta') {
      const revised=selectedRules(rules,access)
      assert.deepEqual(revised.porta[0],{...rules.porta[0],rehearsal:false})
    }
  }
  const pair=effectiveServices(setMemberServices(blank('porteiros'),'A',['R.J.M.']),people,rules)
  assert.match(reserveWarning('A e B',pair),/dupla/)
})

test('painel e Worker salvam habilitações independentes do mês e impedem sobrescrever outra edição', async t=>{
  const store=new Map()
  let seq=0
  const BUCKET={
    get:key=>store.get(key),
    put(key,body,{onlyIf}){
      if(onlyIf.etagMatches!==store.get(key)?.etag)return null
      const file={body,etag:String(++seq)}
      store.set(key,file)
      return file
    },
  }
  const origin='https://exemplo.invalid'
  t.mock.method(globalThis,'fetch',async (path,init)=>{
    const req=new Request(origin+path,{...init,headers:{...init.headers,Origin:origin,'oai-authenticated-user-id':'test'}})
    return handleApi(req,{BUCKET})
  })
  const first=await readServices('som')
  const next=setMemberServices(addServiceType(first.value,'Reunião local'),'A',['Culto','Reunião local'])
  const saved=await writeServices(first,next)
  assert.deepEqual(await readServices('som'),saved)
  await assert.rejects(writeServices(first,next),/outra tela/)
  const later=await writeServices(saved,setMemberServices(next,'A',[]))
  assert.deepEqual(await readServices('som'),later)
  assert.deepEqual((await readServices('porta')).value,blank('porta'))
  await assert.rejects(writeServices(later,blank('porta')),/equipe/)
  assert.deepEqual([...store.keys()],['services/som.json'])
})
