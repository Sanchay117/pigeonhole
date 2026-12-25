import assert from 'node:assert/strict'
import { test } from 'node:test'
import timeline from '../proof/checkout-cost.json'
import { recordings } from '../lib/recordings.ts'
import { checkoutCost } from '../lib/checkout-cost.ts'
test('checkout times include deployment and the reviewer wait, with no overlapping intervals', () => {
  const reports = recordings.map((r) => checkoutCost(r.proof))
  assert.deepEqual(
    reports.map((t) => [t.setup, t.payment, t.close, t.total, t.fees]),
    [
      [30, 25, 30, 85, '0.0228309'],
      [40, 25, 30, 95, '0.022831'],
      [40, 80, 25, 145, '0.0228308'],
    ],
  )
  for (const t of reports) assert.equal(t.total, t.setup + t.payment + t.close)
})
test('wrong close, swapped payments or nonmonotonic ledgers invalidate the timing sample', () => {
  const proof = recordings[0].proof
  const data = structuredClone(timeline)
  assert.throws(() => checkoutCost(proof, []), /ten-transaction/)
  const events = data.find((r) => r.close === proof.close)!.events
  events[7].hash = events[8].hash
  assert.throws(() => checkoutCost(proof, data), /disagree/)
  events[7].hash = proof.journal.receipts[0].tx
  events[3].ledger = events[0].ledger
  assert.throws(() => checkoutCost(proof, data), /Invalid ledger/)
})
