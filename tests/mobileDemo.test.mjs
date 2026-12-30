import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { addMonth, applies, today } from '../src/lib/calendar.ts'

test('a prévia no celular abre três exemplos e uma proposta que a integrante pode aceitar', async t => {
  const vite = await createServer({
    mode: 'teste-celular', cacheDir: 'node_modules/.vite-tests/mobile-demo',
    envFile: false, server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'error',
  })
  t.after(() => vite.close())
  const { accounts, readDemo, exchangeDemo } = await vite.ssrLoadModule('/src/lib/demo.ts')
  const [admin, ministry, administration, manager, rita, daniel, eva, pedro] =
    await Promise.all(accounts.map(a => readDemo(a.id)))
  const month = addMonth(today().slice(0, 8) + '01', 1)
  const date = day => month.slice(0, 8) + day
  const run = (profile, team, action = 'read', input = {}) =>
    exchangeDemo(profile.me.user_id, profile.me.org_id, team, month, action, input)

  assert.deepEqual(admin.data.snapshots.map(s => s.team).sort(), ['porta', 'porteiros', 'som'])
  assert.deepEqual(ministry.data.reports.map(r => r.grade), ['ministerio'])
  assert.deepEqual(administration.data.reports.map(r => r.grade), ['administracao'])
  for (const [profile, team, post] of [[rita, 'som', 'Oficial'], [daniel, 'porteiros', 'Central'], [eva, 'porta', 'Principal']]) {
    const agenda = await run(profile, team)
    assert.ok(agenda.published_at)
    assert.equal(agenda.next.team, team)
    assert.equal(agenda.next.post, post)
    assert.equal(agenda.next.date, date('19'))
    assert.equal(profile.data.blocks.some(b => applies(b, agenda.next.date)), false)
    await assert.rejects(run(profile, team === 'som' ? 'porta' : 'som'))
  }

  const before = await run(rita, 'som')
  assert.equal(before.requests.length, 1)
  const [request] = before.requests
  assert.equal(request.incoming, true)
  assert.equal(request.status, 'pending')
  assert.equal(before.slots.find(s => s.id === request.from_slot).date, date('26'))
  assert.equal(before.slots.find(s => s.id === request.to_slot).date, date('19'))
  assert.deepEqual((await run(manager, 'som')).requests, [])
  assert.equal((await run(pedro, 'som')).requests[0].incoming, false)
  const after = await run(rita, 'som', 'accept', { revision: before.revision, id: request.id })
  assert.equal(after.next.date, date('26'))
  assert.equal(after.requests[0].status, 'accepted')
  assert.equal((await run(pedro, 'som')).next.date, date('19'))
})
