import test from 'node:test'
import assert from 'node:assert/strict'
import { printTable } from '../src/lib/printTable.ts'
import { draftPng, tableLayout } from '../src/lib/draftPng.ts'
import { regularServices } from '../src/lib/draft.ts'
import { RJM } from '../src/lib/services.ts'

const ctx = {font:'', measureText(text){return {width:parseInt(this.font.split(' ')[1])*[...text].length*0.60}}}
function roster(team,month='2027-02') {
  const rows=regularServices(team,month,['Culto','Ensaio local',RJM])
  rows.flatMap(r=>r.slots).forEach((s,i)=>{s.name='Exemplo '+(i+1)})
  return {team,month,rows,blocks:[{name:'Privado',service:'Controle interno'}],people:['Fora da escala'],reserve:'',generated:true}
}

test('mês inteiro em tabela compacta, incluindo meses com cinco domingos',()=>{
  for(const month of ['2027-01','2027-02','2027-08','2028-02']){
    for(const team of ['som','porta','porteiros','organistas']) {
      const input=roster(team,month)
      const before=structuredClone(input)
      const table=printTable(input)
      const {width,height,rows}=tableLayout(ctx,table)
      assert.equal(width,1280)
      assert.ok(height/width<1.65,team+' '+month+' '+height)
      assert.deepEqual(input,before)
      assert.ok(rows.every(row=>row.cells.length===table.headings.length))
      const s=JSON.stringify(table)
      assert.doesNotMatch(s,/Privado|Fora da escala|Controle interno|Reunião de Jovens/i)
      for(const r of input.rows) for(const slot of r.slots)assert.ok(s.includes(slot.name))
    }
  }
})

test('manhã, ensaio e noite do domingo ocupam uma linha sem perder horário nem responsáveis',()=>{
  const r=roster('som')
  const morning=r.rows.find(row=>row.service===RJM)
  const evening=r.rows.find(row=>row.service==='Ensaio local + culto')
  const table=printTable(r,[],[morning.slots[0].name])
  const sunday=table.rows.filter(row=>row.date===morning.date)
  assert.equal(sunday.length,1)
  assert.deepEqual(sunday[0].cells.slice(1),['Ensaio 17h\nCulto 19h30',evening.slots[0].name,morning.slots[0].name+'*'])
  assert.equal(table.headings[3],'R.J.M. · 10h')
  assert.ok(table.notes.includes('* Participação a confirmar'))
  morning.time='14:30'
  const separate=printTable(r).rows.filter(row=>row.date===morning.date)
  assert.equal(separate.length,2)
  assert.equal(separate[0].cells[1],'R.J.M. 14h30')
})

test('o PNG identifica a comum e a prévia sem expor as restrições',async t=>{
  const printed=[]
  const canvas={
    getContext:()=>({...ctx,scale(){},fillRect(){},fillText(value){printed.push(value)}}),
    toBlob:callback=>callback(new Blob([],{type:'image/png'})),
  }
  const original=globalThis.document
  t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original})
  globalThis.document={createElement:name=>{assert.equal(name,'canvas');return canvas}}
  for(const team of ['som','porta','porteiros','organistas']){
    printed.length=0
    const file=await draftPng(roster(team),[],[],'CCB Comum de Teste')
    assert.equal(file.type,'image/png')
    assert.equal(printed[0],'CCB Comum de Teste')
    assert.ok(printed.includes('PRÉVIA'))
    assert.doesNotMatch(printed.join(' '),/Privado|Controle interno|Fora da escala|Jardim Presidente/)
  }
})

test('a dupla aparece uma vez, com as datas exatas das reuniões restantes',()=>{
  const r=roster('porteiros')
  r.reserve='Dupla fictícia'
  r.rows=r.rows.filter(row=>row.service!==RJM||!row.date.endsWith('21'))
  const table=printTable(r)
  assert.equal(table.rows.length,13)
  assert.equal(table.notes.length,1)
  assert.match(table.notes[0],/07, 14, 28/)
  assert.equal(JSON.stringify(table).split(r.reserve).length,2)
})

test('células acomodam nomes longos, dois postos na lateral e texto sem espaços',()=>{
  const r=roster('porta')
  r.rows[0].slots[0].name='Exemplo de sobrenome composto'
  r.rows[0].slots.push({post:'Lateral (apoio)',name:'Acompanhante'})
  r.rows[1].service='Serviço '+ 'm'.repeat(55)
  const table=printTable(r)
  assert.ok(table.rows[0].cells[3].endsWith('\nAcompanhante'))
  const {rows}=tableLayout(ctx,table)
  for(const row of rows) for(const [i,c] of row.cells.entries()){
    assert.ok(c.lines.length*c.step<=row.height-20)
    for(const line of c.lines)assert.ok([...line].length*c.size*0.6<=table.widths[i]-27)
  }
  assert.equal(rows[1].cells[1].lines.join('').split('m').length-1,55)
})
