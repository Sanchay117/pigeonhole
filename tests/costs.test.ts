import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { defaults, estimate, presets, purchaseCosts } from '../lib/costs.ts'
import { reusableCode } from '../lib/code-cache.ts'
import { sharedUpload } from '../lib/verify.ts'
import history from './horizon-eef09258.json'
import fees from '../proof/atomic-fees.json'
import paired from '../proof/settlement-atomic.json'
import previous from '../proof/settlement-adjusted.json'

test('one purchase per arm across all nine paired carts, same financial and ticket outcomes', () => {
  assert.equal(paired.sha256, previous.sha256)
  for (const id of Object.keys(paired.cases) as (keyof typeof paired.cases)[]) {
    const { M, W } = paired.cases[id]
    assert.equal(M.purchaseApprovals, 1)
    assert.deepEqual(M, previous.cases[id].M)
    assert.deepEqual(W, { ...previous.cases[id].W, purchaseApprovals: 1 })
  }
})
test('fee samples, cost crossovers, quiet and incident-heavy scenarios', () => {
  assert.deepEqual(purchaseCosts(), {
    total: 1.0354126,
    once: 1.0131886,
    warm: 0.022224,
    classic: 0.00011,
    seconds: 80,
  })
  assert.throws(() => purchaseCosts(fees.toReversed()))
  assert.ok(estimate({ ...defaults, ...presets.quiet }).vsClassic < 0)
  assert.ok(estimate({ ...defaults, ...presets.outage }).vsClassic > 0)
  assert.equal(estimate({ ...defaults, late: 0 }).classicBreakEven, null)
  for (const [kind, delta] of [
    ['classicBreakEven', 'vsClassic'],
    ['checkedBreakEven', 'vsChecked'],
  ] as const) {
    const callback = estimate(defaults)[kind]!
    assert.ok(Math.abs(estimate({ ...defaults, callback })[delta]) < 1e-10)
  }
  assert.throws(() => estimate({ ...defaults, late: 500 }))
})
test('only a live byte-identical deployment with a verifiable archived upload can avoid a fresh upload', async () => {
  const wasm = await readFile('public/pigeonhole.wasm')
  const cached = async (code: Uint8Array, ttl: number, doc: unknown = history[sharedUpload]) =>
    reusableCode(
      wasm,
      {
        getLedgerEntries: async () => ({
          latestLedger: 1,
          entries: [
            { val: { type: 'contractCode', contractCode: { code } }, liveUntilLedgerSeq: ttl },
          ],
        }),
      } as any,
      async () => doc,
    )
  assert.equal(await cached(wasm, 1200), sharedUpload)
  assert.equal(await cached(wasm, 20), undefined)
  assert.equal(await cached(wasm, 1200, {}), undefined)
  assert.equal(await cached(wasm.slice(10), 1200), undefined)
})
