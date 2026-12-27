import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replayChoice } from '../lib/judge.ts'
import { observed, baseline, workload, available } from '../lib/workload.ts'

test('swapping the cancellation preserves the totals but the independent book rejects it', () => {
  const a = replayChoice(0),
    b = replayChoice(1)
  assert.deepEqual([a.refused, b.refused], [true, false])
  for (const choice of [a, b]) assert.deepEqual([choice.release, choice.returned], ['12', '14'])
  assert.deepEqual(
    b.seats.map((r) => r.state),
    ['Matched', 'Canceled'],
  )
})
test('measured counts give a conditional break-even without assuming staff time', () => {
  assert.deepEqual(observed, {
    carts: 9,
    exceptions: 4,
    callbacks: 3,
    blocked: 2,
    extraBuyer: 0,
    lateBuyer: 3,
    postSale: 3,
  })
  assert.equal(workload().threshold, 4 / 3)
  assert.equal(workload().saved, -1)
  assert.equal(workload({ ...baseline, callback: 2 }).saved, 2)
  assert.equal(workload({ ...baseline, callback: 2, buyer: 0.25 }).saved, 1.25)
  assert.equal(workload({ ...baseline, late: 0 }).threshold, null)
  assert.deepEqual(available(true, false, true), { M: true, W: false, merchant: true })
  assert.deepEqual(available(false, true, true), { M: false, W: true, merchant: false })
  assert.deepEqual(available(true, true, false), { M: false, W: false, merchant: false })
})
