import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { applies, daysOf, matches, validateBlock } from '../src/lib/calendar.ts'
import { matchesChange } from '../src/lib/delivery.ts'
import { describe } from '../src/lib/logic.ts'
import { periodDays, selectedPeriod, hasOccurrence } from '../src/lib/multipleDays.ts'
import { mutation } from '../src/lib/mutation.ts'

const feb = daysOf('2028-02-01')
const block = {
  membership_id: 'm1', cancelled: false, uncertain: false, shift: 'all', service: null,
  ...selectedPeriod([feb[28], feb[0], feb[18], feb[0]]),
}

test('seleção mensal preserva somente os dias marcados, inclusive no ano bissexto', () => {
  assert.equal(validateBlock(block), null)
  assert.equal(block.excluded.length, 26)
  assert.deepEqual(periodDays(block), [feb[0], feb[18], feb[28]])
  assert.equal(describe(block), 'Dias 01, 19 e 29 de fevereiro de 2028')
  const assignment = { membership_id: 'm1', service: 'Culto', shift: 'night' }
  assert.equal(matches(block, { ...assignment, date: feb[18] }), 'conflict')
  assert.equal(matches(block, { ...assignment, date: feb[19] }), null)
  assert.equal(applies({ ...block, cancelled: true }, feb[18]), false)
  assert.equal(describe({ ...block, cancelled: true }), describe(block))
})

test('um dia ou um mês inteiro não requerem exceções e regras mais amplas não são truncadas', () => {
  assert.deepEqual(selectedPeriod(feb).excluded, [])
  assert.equal(describe({ ...block, ...selectedPeriod([feb[18]]) }), '19/02/2028')
  assert.equal(periodDays({ ...block, pattern: 'weekly', weekdays: [1] }), null)
  assert.equal(periodDays({ ...block, ends_on: null }), null)
  assert.equal(periodDays({ ...block, ends_on: '2028-03-02' }), null)
  assert.equal(describe({ ...block, excluded: feb }), 'Nenhum dia em fevereiro de 2028')
  for (const dates of [[], ['2027-02-29'], [feb[1], '2028-03-01'], [feb[1], '2028-02-30']]) {
    assert.throws(() => selectedPeriod(dates), RangeError)
  }
})

test('uma repetição precisa alcançar ao menos um dia dentro da vigência', () => {
  const rule = { ...block, ...selectedPeriod([feb[0]]), pattern: 'weekly', weekdays: [1] }
  assert.equal(hasOccurrence(rule), false)
  assert.equal(hasOccurrence({ ...rule, ends_on: null }), true)
  assert.equal(hasOccurrence({ ...rule, ends_on: feb[6] }), true)
  assert.equal(hasOccurrence({ ...rule, ends_on: feb[6], excluded: [feb[6]] }), false)
  assert.equal(hasOccurrence({ ...rule, starts_on: '2027-12-31', ends_on: '2028-01-03' }), true)
})

test('uma gravação salva a seleção inteira com as permissões, edição e cancelamento habituais', async t => {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite-tests/multipleDays',
    envFile: false, server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] }, logLevel: 'error',
  })
  t.after(() => vite.close())
  const { accounts, readDemo, writeDemo } = await vite.ssrLoadModule('/src/lib/demo.ts')
  const account = accounts[4].id
  const read = async () => (await readDemo(account)).data
  const before = await read()
  const dates = daysOf(before.confirmations[0].month)
  const chosen = [dates[1], dates[18], dates[26]]
  const row = { ...before.blocks[0], id: crypto.randomUUID(), updated_at: '',
    shift: 'all', ...selectedPeriod(chosen) }
  const command = { table: 'blocks', create: true, row }
  await assert.rejects(writeDemo(accounts[7].id, mutation(command)))
  assert.deepEqual((await read()).blocks, before.blocks)
  await writeDemo(account, mutation(command))
  const after = await read()
  assert.equal(after.blocks.length, before.blocks.length + 1)
  assert.equal(after.confirmations[0].needs_review, true)
  assert.ok(matchesChange(command, after))
  const saved = after.blocks.find(b => b.id === row.id)
  assert.deepEqual(periodDays(saved), chosen)
  assert.deepEqual((await readDemo(accounts[7].id)).data.blocks, [])

  const update = row => writeDemo(account, mutation({ table: 'blocks', row }))
  await update({ ...saved, ...selectedPeriod(chosen.slice(1)), shift: 'night' })
  await assert.rejects(update({ ...saved, cancelled: true }))
  const edited = (await read()).blocks.find(b => b.id === row.id)
  assert.deepEqual(periodDays(edited), chosen.slice(1))
  assert.equal(edited.shift, 'night')
  await update({ ...edited, cancelled: true })
  const cancelled = (await read()).blocks.find(b => b.id === row.id)
  assert.equal(dates.some(d => applies(cancelled, d)), false)
})
