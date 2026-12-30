import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { datesForRule, readStructure, serviceDates } from '../../src/lib/dyad.ts'

test('os dias fixos distinguem todas as ocorrências, o quinto domingo e a virada do ano', () => {
  const sundays = ordinal => ({ dia_semana: 0, ordinal })
  assert.deepEqual(datesForRule('2027-01-01', sundays(5)), ['2027-01-31'])
  assert.deepEqual(datesForRule('2027-02-01', sundays(5)), [])
  assert.deepEqual(datesForRule('2027-02-01', sundays(null)), [7,14,21,28].map(n => '2027-02-' + String(n).padStart(2, '0')))
  assert.deepEqual(datesForRule('2026-12-01', sundays(1)), ['2026-12-06'])
  assert.deepEqual(datesForRule('2027-01-01', sundays(1)), ['2027-01-03'])
})

test('estrutura do Dyad lê apenas a comum selecionada e mantém os cargos independentes dos acessos', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const sql = readFileSync(new URL('../estrutura_dyad.sql', import.meta.url), 'utf8')
  await db.exec(`
    create table comum_congregacao(id int, nome text, ativo boolean);
    create table comum_cargo(comum_id int, cargo_id int);
    create table funcoes(id int, nome text, ativo boolean);
    create table postos(id int, nome text, funcao_id int, ativo boolean);
    create table tipos_servico(id int, nome text, ativo boolean);
    create table dias_servico(id int, comum_id int, tipo_servico_id int, dia_semana int, ordinal int,
      hora_inicio time, hora_fim time, ativo boolean);
    insert into comum_congregacao values (1,'Comum Modelo',true),(2,'Comum Modelo',true),(3,'Inativa',false);
    insert into comum_cargo values (1,1),(1,2),(2,3),(1,4);
    insert into funcoes values (1,'Organistas',true),(2,'Som',true),(3,'Exclusivo',true),(4,'Inativo',false);
    insert into postos values (1,'Oficial',2,true),(2,'Inativo',2,false),(3,'Exclusivo',3,true);
    insert into tipos_servico values (1,'Culto',true),(2,'Ensaio',true),(3,'Exclusivo',true),(4,'Inativo',false);
    insert into dias_servico values
      (1,1,1,0,null,'19:30',null,true),(2,1,2,0,1,'17:00','18:00',true),(3,2,3,0,1,null,null,true),
      (4,1,4,0,1,null,null,true),(5,1,2,0,5,null,null,false);
    begin read only;
  `)
  const rows = async id => (await db.query(sql,[id,'destino-1'])).rows
  const [item] = await rows('1')
  const raw = JSON.stringify(item.estrutura)
  assert.doesNotMatch(raw,/Inativo|Exclusivo/)
  const data = readStructure(raw,'Comum Modelo','destino-1')
  assert.deepEqual(data.cargos.map(f => f.nome),['Organistas','Som'])
  assert.deepEqual(data.cargos[0].postos,[])
  assert.equal(data.cargos[1].postos[0].nome,'Oficial')
  const dates = serviceDates('2027-01-01',data)
  assert.equal(dates.length,6)
  assert.equal(dates[0].name,'Ensaio')
  assert.equal(dates[1].rule.hora_inicio,'19:30')
  assert.equal(dates[1].rule.hora_fim,null)
  assert.deepEqual(await rows('3'),[])
  assert.throws(() => readStructure(raw,'Outra','destino-1'))
  assert.throws(() => readStructure(raw,'Comum Modelo','destino-2'))
  for (const invalid of [{ voluntarios: [] }, { cargos: [...data.cargos,...data.cargos] },
    { tipos_servico: [] }, { dias_servico: [{ ...data.dias_servico[0], ordinal: 6 }] }]) {
    assert.throws(() => readStructure(JSON.stringify({ ...data, ...invalid }),'Comum Modelo','destino-1'))
  }
  await db.exec('rollback')
})
