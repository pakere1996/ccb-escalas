import assert from 'node:assert/strict'
import test from 'node:test'
import { agendaAfterSave, agendaFor, visibleServices } from '../src/lib/serviceAgenda.ts'

const initial = {
  id: 'extra-1', date: '2027-12-20', service: 'Reunião de encarregados', time: null, grade: 'ministerio',
  location: 'Exemplo', details: '', status: 'pending',
}

test('a busca da agenda localiza a R.J.M. pela sigla ou pelo nome completo', () => {
  const row = { ...initial, service: 'R.J.M.' }
  const view = agendaFor('2027-12-01')
  for (const search of ['R.J.M.', 'RJM', 'reuniao de jovens e menores']) {
    view.filters.search = search
    assert.deepEqual(visibleServices([initial, row], view).result, [row])
  }
})

for (const grade of ['ministerio', 'administracao']) {
  test(grade + ' encontra o serviço confirmado em outro mês, mesmo após buscar pendências', () => {
    const old = agendaFor('2027-12-01')
    Object.assign(old.filters, { status: 'pending', search: 'reuniao', grade })
    const pending = { ...initial, grade }
    const moved = { ...pending, date: '2028-01-03', time: '14:00', status: 'approved' }
    assert.deepEqual(visibleServices([pending], old).result, [pending])
    assert.deepEqual(visibleServices([moved], old).result, [])

    const view = agendaAfterSave(moved, 'Serviço marcado')
    assert.equal(view.month, '2028-01-01')
    assert.equal(view.filters.period, 'month')
    const other = { ...moved, id: 'extra-2' }
    const current = visibleServices([other, moved], view)
    assert.equal(current.saved, moved)
    assert.equal(current.result.filter(r => r.id === moved.id).length, 1)
    assert.ok(!visibleServices([moved], agendaFor(view.month)).saved)

    const rescheduled = { ...moved, date: '2028-02-01' }
    const next = agendaAfterSave(rescheduled, 'Serviço remarcado')
    assert.equal(next.month, '2028-02-01')
    assert.equal(visibleServices([rescheduled, other], next).saved, rescheduled)
    assert.ok(!visibleServices([moved], next).saved)
    assert.ok(!visibleServices([other], view).saved)
    assert.ok(!visibleServices([{ ...moved, status: 'cancelled' }], view).saved)
    assert.ok(!visibleServices([{ ...moved, time: '17:00' }], view).saved)
  })
}
