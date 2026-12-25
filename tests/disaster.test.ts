import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { joinOrders, rebuild, refund } from '../lib/disaster.ts'
import records from './horizon-689a9409.json'
import shop from '../proof/disaster.json'

test('rebuild only from a refund and recorded Horizon. Preserve cancellation and reject wrong order bindings', async () => {
  const docs: Record<string, unknown> = records
  const wasm = await readFile('public/pigeonhole.wasm')
  const recovered = await rebuild(wasm, async (id, s = '') => docs[id + s])
  assert.equal(recovered.book.digest, shop.digest)
  assert.equal(recovered.entries.length, 5)
  assert.equal(recovered.entries.at(-1)?.hash, refund)
  assert.deepEqual(joinOrders(recovered, shop.bindings), shop.decisions)
  assert.deepEqual(
    shop.decisions.map((d) => d.confirmed),
    [true, false],
  )
  assert.throws(() => joinOrders(recovered, []), /Missing/)
  for (const field of ['ref', 'due', 'treasury', 'address']) {
    const wrong = structuredClone(shop.bindings)
    Object.assign(wrong[0], { [field]: '30' })
    assert.throws(() => joinOrders(recovered, wrong), /commitment/)
  }
  const stale = structuredClone(shop.bindings)
  stale[0].close = null
  assert.equal(joinOrders(recovered, stale)[0].confirmed, false)
  await assert.rejects(rebuild(wasm, async (id, s = '') => (id === shop.close ? {} : docs[id + s])))
})
