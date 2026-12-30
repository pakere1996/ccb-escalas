import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'
import { addMonth, today } from '../src/lib/calendar.ts'
import { deliver, ConnectionFailure } from '../src/lib/delivery.ts'
import { mutation } from '../src/lib/mutation.ts'
import { monthOf } from '../src/lib/logic.ts'

test('Vite resolve a simulação e React mostra as telas de cada perfil com dados fictícios', async () => {
  const server = await createServer({
    cacheDir: 'node_modules/.vite-tests/screens',
    envFile: false,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: 'error',
  })
  try {
    const client = await server.transformRequest('/src/lib/demo.ts')
    assert.match(client.code, /pglite/)
    const { accounts, readDemo, writeDemo } = await server.ssrLoadModule('/src/lib/demo.ts')
    const { default: Login } = await server.ssrLoadModule('/src/pages/Login.tsx')
    const login = renderToStaticMarkup(h(Login, { start: () => {} }))
    assert.match(login, /<img [^>]*alt="Congregação Cristã no Brasil"/)
    assert.match(login, /<h1\b[^>]*>CCB Escalas<\/h1>/)
    const { CalendarGrid } = await server.ssrLoadModule('/src/components/Shared.tsx')
    const calendar = renderToStaticMarkup(h(CalendarGrid, {
      month: '2028-02-01', select: () => {}, selected: ['2028-02-19', '2028-02-26'],
      cell: day => ({
        '01': ['off', 'Fora do vínculo'], '02': ['blocked', 'Com restrição'], '03': ['maybe', 'A confirmar'],
      })[day.slice(-2)] ?? [],
    }))
    assert.equal((calendar.match(/aria-pressed="true"/g) ?? []).length, 2)
    assert.match(calendar, /<button [^>]*disabled=""[^>]*aria-label="1 de fevereiro de 2028 · Fora do vínculo"/)
    assert.match(calendar, /19 de fevereiro de 2028" aria-pressed="true"/)
    assert.match(calendar, /26 de fevereiro de 2028" aria-pressed="true"/)
    assert.match(calendar, /day-mark blocked"[^>]*>−</)
    assert.match(calendar, /day-mark maybe"[^>]*>\?</)
    const month = addMonth(monthOf(today()), 1)
    const render = async (page, index, team = 'som') => {
      const { default: Component } = await server.ssrLoadModule('/src/pages/' + page + '.tsx')
      const workspace = await readDemo(accounts[index].id)
      return renderToStaticMarkup(h(QueryClientProvider, { client: new QueryClient() },
        h(MemoryRouter, {}, h(Component, { ...workspace, month, team, busy: false }))))
    }
    for (const [index, team] of [[4, 'som'], [5, 'porteiros'], [6, 'porta']]) {
      const html = await render('Dashboard', index, team)
      assert.match(html, /Minhas restrições/)
      assert.match(html, /Minha disponibilidade/)
      assert.match(html, /Meu calendário/)
      assert.match(html, /Escolha um ou mais dias/)
      assert.match(html, /Ver escala e combinar trocas/)
      assert.match(html, /Informar indisponibilidade/)
      assert.match(html, /Só avise quando não puder atender/)
      assert.match(html, /<details [^>]*><summary [^>]*>Confirmação mensal \(opcional\)/)
      assert.doesNotMatch(html, /Resposta assistida|Pendente|confirme sua resposta/)
    }
    const { default: Dashboard } = await server.ssrLoadModule('/src/pages/Dashboard.tsx')
    const administrator=await readDemo(accounts[0].id)
    const person=administrator.data.people.find(p=>p.name==='Rita Exemplo')
    const assisted=administrator.data.memberships.find(m=>m.person_id===person.id && m.team==='som')
    const renderAssisted=props=>renderToStaticMarkup(h(Dashboard,{
      ...administrator,member:assisted,team:'som',month,initialDate:month.slice(0,8)+'19',busy:false,...props,
    }))
    const selected=renderAssisted({})
    assert.match(selected,/Rita Exemplo/)
    assert.match(selected,/Informar indisponibilidade em 19\//)
    assert.match(selected,/19 de [^"]+" aria-pressed="true"/)
    assert.doesNotMatch(selected,/Minha disponibilidade|Resposta assistida/)
    assert.doesNotMatch(renderAssisted({team:'porta'}),/Rita Exemplo|Informar indisponibilidade/)
    assert.doesNotMatch(renderAssisted({me:(await readDemo(accounts[3].id)).me}),/Rita Exemplo|Informar indisponibilidade/)
    for (const [index, title, other] of [[1, 'Ministério', 'Bia Teste'], [2, 'Administração', 'Caio Exemplo']]) {
      const html = await render('Events', index)
      assert.ok(html.includes(title))
      assert.ok(!html.includes(other))
      assert.match(html, /Marcar serviço extra/)
      assert.doesNotMatch(html, /Corrigir</)
    }
    const review = await render('Events', 0)
    assert.match(review, /Caio Exemplo/)
    assert.match(review, /Bia Teste/)
    assert.match(review, /Corrigir/)
    const adminPage = await render('Admin', 0)
    assert.match(adminPage, /Calendário da equipe/)
    assert.match(adminPage, /Registrar indisponibilidade/)
    assert.match(adminPage, /Quem não pode atender/)
    assert.match(adminPage, /Editar indisponibilidades de Rita Exemplo/)
    assert.match(adminPage, /Escala salva para este dia/)
    assert.match(adminPage, /id="referencia"/)
    assert.match(adminPage, /Conferir alertas da escala/)
    assert.match(adminPage, /Ver escala salva/)
    assert.match(adminPage, /<details [^>]*><summary [^>]*>Confirmações do mês \(opcional\)/)
    assert.doesNotMatch(adminPage, /Respostas de|Sem resposta|Resposta assistida|<progress/)
    const manager=await render('Admin',3)
    assert.match(manager,/Calendário da equipe/)
    assert.doesNotMatch(manager,/Registrar indisponibilidade|Editar indisponibilidades de|Importar referência|Exportar JSON/)
    const beforeSchedule=await render('Admin',0,'porta')
    assert.match(beforeSchedule,/Ainda não há escala salva/)
    assert.doesNotMatch(beforeSchedule,/Falta a referência|Rita Exemplo/)
    assert.match(adminPage, /Oficial/)
    assert.match(await render('Common', 0), /Conferir uma repetição/)
    assert.equal(await render('Common', 4), '')
    assert.match(await render('Register', 0), /Cadastros/)
    assert.match(await render('History', 0), /Histórico/)

    // Exercise an actual commit followed by a lost acknowledgement with RLS enabled.
    const account = accounts[4].id
    const { data } = await readDemo(account)
    const row = { ...data.blocks[0], id: crypto.randomUUID(), shift: 'morning', updated_at: '' }
    const command = { table: 'blocks', row, create: true }
    let writes = 0
    const attempt = {
      command, ready: true, current: data,
      send: async () => {
        await writeDemo(account, mutation(command))
        writes++
        throw new ConnectionFailure()
      },
      refresh: async () => (await readDemo(account)).data,
    }
    assert.equal((await deliver(attempt)).saved, true)
    const after = await attempt.refresh()
    assert.equal((await deliver({ ...attempt, current: after })).saved, true)
    assert.equal(writes, 1)
    assert.equal(after.blocks.filter(b => b.id === row.id).length, 1)
    assert.equal(after.confirmations[0].needs_review, true)
    assert.equal((await readDemo(accounts[1].id)).data.blocks.length, 0)
    assert.equal((await readDemo(accounts[2].id)).data.blocks.length, 0)
  } finally {
    await server.close()
  }
})
