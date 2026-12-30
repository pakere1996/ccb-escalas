import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'
import { addMonth, today } from '../src/lib/calendar.ts'
import { monthOf } from '../src/lib/logic.ts'

test('Vite resolve a simulação e React mostra as telas de cada perfil com dados fictícios', async () => {
  const server = await createServer({
    envFile: false,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: 'error',
  })
  try {
    const client = await server.transformRequest('/src/lib/demo.ts')
    assert.match(client.code, /pglite/)
    const { accounts, readDemo } = await server.ssrLoadModule('/src/lib/demo.ts')
    const month = addMonth(monthOf(today()), 1)
    const render = async (page, index, team = 'som') => {
      const { default: Component } = await server.ssrLoadModule('/src/pages/' + page + '.tsx')
      const workspace = await readDemo(accounts[index].id)
      return renderToStaticMarkup(h(MemoryRouter, {}, h(Component, { ...workspace, month, team, busy: false })))
    }
    for (const [index, team] of [[4, 'som'], [5, 'porteiros'], [6, 'porta']]) {
      const html = await render('Dashboard', index, team)
      assert.match(html, /Minhas restrições/)
      assert.match(html, /Informar indisponibilidade/)
      assert.doesNotMatch(html, /Resposta assistida/)
    }
    for (const [index, title, other] of [[1, 'Ministério', 'Bia Teste'], [2, 'Administração', 'Caio Exemplo']]) {
      const html = await render('Events', index)
      assert.ok(html.includes(title))
      assert.ok(!html.includes(other))
      assert.match(html, /Informar serviço extra/)
      assert.doesNotMatch(html, /Revisar</)
    }
    const review = await render('Events', 0)
    assert.match(review, /Caio Exemplo/)
    assert.match(review, /Bia Teste/)
    assert.match(review, /Revisar/)
    assert.match(await render('Admin', 0), /Calendário da equipe/)
    assert.match(await render('Register', 0), /Cadastros/)
    assert.match(await render('History', 0), /Histórico/)
  } finally {
    await server.close()
  }
})
