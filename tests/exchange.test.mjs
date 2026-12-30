import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { addMonth, today } from '../src/lib/calendar.ts'
import { mutation } from '../src/lib/mutation.ts'

test('publicação explícita e trocas com duas contas, sem alterar a referência de origem', async t => {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite-tests/exchange',
    envFile: false, server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'error',
  })
  t.after(() => vite.close())
  const { accounts, readDemo, writeDemo, exchangeDemo } = await vite.ssrLoadModule('/src/lib/demo.ts')
  const [admin, ministry, administration, manager, first, otherTeam, , second] =
    await Promise.all(accounts.map(a => readDemo(a.id)))
  const original = admin.data.snapshots[0]
  const { month, org_id, id: snapshot_id, updated_at } = original
  const perform = (actor, action = 'read', input = {}, org = org_id) =>
    exchangeDemo(actor.me.user_id, org, 'som', month, action, input)
  const publish = { snapshot_id, updated_at }
  await t.test('sem publicação os membros não veem a prévia nem podem publicá-la', async () => {
    assert.equal(first.data.snapshots.length, 0)
    assert.deepEqual((await perform(first)).slots, [])
    assert.equal((await perform(first)).next, null)
    for (const actor of [first, manager, ministry, administration]) {
      await assert.rejects(perform(actor, 'publish', publish))
    }
    await assert.rejects(perform(admin, 'publish', { ...publish, updated_at: '2020-01-01' }))
  })
  await t.test('a equipe vê o extra e sua remarcação, sem receber o relato privado', async () => {
    const initial = ministry.data.reports[0]
    assert.deepEqual((await perform(first)).extras, [])
    const save = row => writeDemo(accounts[1].id, mutation({ table: 'reports', row: { ...row, status: 'approved' } }))
    await save(initial)
    const event = (await perform(first)).extras
    assert.deepEqual(event, [{ date: initial.date, service: initial.service, location: initial.location, time: initial.time }])
    const active = (await readDemo(accounts[1].id)).data.reports[0]
    const newDate = month.slice(0, 8) + '16'
    await save({ ...active, date: newDate })
    assert.deepEqual((await perform(second)).extras, [{ ...event[0], date: newDate }])
    const other = await exchangeDemo(otherTeam.me.user_id, org_id, 'porteiros', month, 'read', {})
    assert.deepEqual(other.extras, [])
  })
  const published = await perform(admin, 'publish', publish)
  const left = await perform(first)
  const at = (data, day) => data.slots.find(s => s.date.endsWith('-' + day))
  const a = at(left, '19'), b = at(left, '26')
  const revision = left.revision
  const offer = { revision, from_slot: a.id, to_slot: b.id }

  await t.test('a próxima designação independe da competência aberta e só revela o serviço da própria conta', async () => {
    const otherMonth = addMonth(month, 1)
    const preview = await exchangeDemo(first.me.user_id, org_id, 'som', otherMonth, 'read', {})
    assert.deepEqual(preview.slots, [])
    assert.deepEqual(preview.next, {
      id: at(left, '12').id, date: at(left, '12').date, team: 'som', service: 'Culto', shift: 'night', post: 'Oficial',
    })
    assert.equal((await perform(second)).next.date, b.date)
    assert.equal((await perform(manager)).next, null)
    assert.equal(published.next, null)
    assert.equal((await exchangeDemo(otherTeam.me.user_id, org_id, 'porteiros', month, 'read', {})).next, null)
  })

  await t.test('a publicação mostra só os postos da equipe, sem permissões ou indisponibilidades', async () => {
    assert.equal(published.slots.length, 3)
    assert.ok(a.mine)
    assert.equal(b.mine, false)
    assert.deepEqual(Object.keys(a).sort(), ['date','id','mine','name','post','service','shift'])
    for (const actor of [otherTeam, ministry, administration]) await assert.rejects(perform(actor))
    await assert.rejects(perform(first, 'read', {}, crypto.randomUUID()))
    await assert.rejects(perform(admin, 'publish', publish))
    await assert.rejects(perform(second, 'offer', offer))
    await assert.rejects(perform(first, 'offer', { ...offer, to_slot: at(left, '12').id }))
  })

  const send = async () => {
    const result = await perform(first, 'offer', offer)
    return { id: result.requests.find(r => r.status === 'pending').id, revision }
  }

  await t.test('propostas podem ser retiradas pelo remetente ou recusadas pelo destinatário', async () => {
    const input = await send()
    await assert.rejects(send())
    assert.deepEqual((await perform(manager)).requests, [])
    await assert.rejects(perform(first, 'accept', input))
    await assert.rejects(perform(second, 'cancel', input))
    await assert.rejects(perform(manager, 'accept', input))
    const removed = await perform(first, 'cancel', input)
    assert.equal(removed.requests.find(r => r.id === input.id).status, 'cancelled')
    await assert.rejects(perform(second, 'accept', input))
    const next = await send()
    const declined = await perform(second, 'decline', next)
    assert.equal(declined.requests.find(r => r.id === next.id).status, 'declined')
    assert.ok(at(await perform(first), '19').mine)
  })

  const pending = await send()
  await t.test('o destinatário localiza pedidos de outra competência mesmo antes da publicação do mês aberto', async () => {
    const otherMonth = '2026-01-01'
    const inbox = async actor => (await exchangeDemo(actor.me.user_id, org_id, 'som', otherMonth, 'read', {})).inbox
    assert.deepEqual(await inbox(second), [{ team: 'som', month, count: 1 }])
    for (const actor of [first, manager, admin]) assert.deepEqual(await inbox(actor), [])
    assert.deepEqual((await perform(second)).inbox, [])
  })
  await t.test('uma restrição registrada após a proposta impede o aceite e conserva os dois lados', async () => {
    const row = { ...first.data.blocks[0], id: crypto.randomUUID(), starts_on: b.date, ends_on: b.date, updated_at: '' }
    await writeDemo(accounts[4].id, mutation({ table: 'blocks', row, create: true }))
    await assert.rejects(perform(second, 'accept', pending))
    assert.ok(at(await perform(first), '19').mine)
    assert.ok(at(await perform(second), '26').mine)
    const block = (await readDemo(accounts[4].id)).data.blocks.find(v => v.id === row.id)
    await writeDemo(accounts[4].id, mutation({ table: 'blocks', row: { ...block, cancelled: true } }))
  })

  await t.test('o aceite troca os dois postos uma única vez e deixa a referência intacta', async () => {
    const state = await perform(second, 'accept', pending)
    assert.notEqual(state.revision, revision)
    assert.equal(state.next.date, a.date)
    assert.deepEqual((await exchangeDemo(second.me.user_id, org_id, 'som', '2026-01-01', 'read', {})).inbox, [])
    assert.ok(at(state, '19').mine)
    assert.ok(at(await perform(first), '26').mine)
    assert.equal(state.requests.find(r => r.id === pending.id).status, 'accepted')
    await assert.rejects(perform(second, 'accept', pending))
    await assert.rejects(perform(first, 'offer', offer))
    await assert.rejects(perform(admin, 'publish', publish))
    const latest = (await readDemo(accounts[0].id)).data
    assert.deepEqual(latest.snapshots[0], original)
    assert.equal(latest.audit.filter(a => a.entity === 'ccb_exchange' && a.action === 'accept').length, 1)
  })

  await t.test('a próxima designação inclui hoje em outra equipe e respeita a vigência atual e futura', async () => {
    const now = today()
    const membership = {
      org_id, id: crypto.randomUUID(), person_id: first.me.id, team: 'porta',
      starts_on: '2020-01-01', ends_on: null, manager: false,
    }
    const save = cmd => writeDemo(accounts[0].id, mutation(cmd))
    await save({ table: 'memberships', row: membership, create: true })
    async function publishDay(date) {
      const snapshot = {
        org_id, id: crypto.randomUUID(), month: date.slice(0, 7) + '-01', team: membership.team,
        version: 'Teste local', assignments: [{
          date, membership_id: membership.id, shift: 'all', service: 'Culto', post: 'Principal',
        }],
      }
      await save({ table: 'snapshots', row: snapshot, create: true })
      const row = (await readDemo(accounts[0].id)).data.snapshots.find(s => s.id === snapshot.id)
      return exchangeDemo(admin.me.user_id, org_id, membership.team, snapshot.month, 'publish', {
        snapshot_id: row.id, updated_at: row.updated_at,
      })
    }
    await publishDay(addMonth(month, -2))
    assert.deepEqual((await perform(first)).next, left.next)
    await publishDay(month)
    assert.equal((await perform(first)).next.date, month)
    await save({ table: 'memberships', row: { ...membership, starts_on: month } })
    assert.deepEqual((await perform(first)).next, left.next)
    await save({ table: 'memberships', row: { ...membership, ends_on: now } })
    assert.deepEqual((await perform(first)).next, left.next)
    const todayPublication = await publishDay(now)
    assert.deepEqual((await perform(first)).next, {
      id: todayPublication.slots[0].id, date: now, team: 'porta', post: 'Principal', shift: 'all', service: 'Culto',
    })
    assert.equal((await perform(second)).next.date, a.date)
  })
})
