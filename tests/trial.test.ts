import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trialRows, trialTotals, trialCsv } from '../lib/trial.ts'
import { arms, checkTrialDrafts } from '../lib/trial-input.ts'
import capture from '../proof/checkout-trial.json'

test('seven invalid two-seat drafts fail before signing in both guarded arms', async () => {
  await checkTrialDrafts()
  const rows = trialRows()
  assert.equal(rows.length, 48)
  assert.equal(trialCsv(rows).trim().split('\r\n').length, 49)
  const [bank, checked, routed] = arms.map((a) => trialTotals(rows, a))
  assert.deepEqual(
    [bank, checked, routed].map((r) => [
      r.blocked,
      r.correct,
      r.wrong,
      r.review,
      r.retry,
      r.either,
      r.unresolved,
    ]),
    [
      [0, 24, 0, 9, 7, 10, 96],
      [7, 28, 0, 4, 3, 5, 48],
      [7, 26, 0, 5, 4, 5, 12],
    ],
  )
  assert.equal(routed.returned, 60)
  for (const r of rows) assert.equal(r.gross, r.applied + r.returned + r.pending)
})

test('lost sales stay visible when buyers leave, with no simulated money from abandoned carts', () => {
  for (let left = 0; left <= 7; left++) {
    const rows = trialRows(left)
    const [bank, checked, routed] = arms.map((a) => trialTotals(rows, a))
    assert.equal(bank.correct, 24)
    assert.equal(checked.correct, 28 - left * 2)
    assert.equal(routed.correct, 26 - left * 2)
    assert.equal(routed.received, 384 - left * 24)
    assert.equal(routed.either, 5 + left)
    assert.equal(rows.filter((r) => r.abandoned).length, left * 2)
    for (const r of rows.filter((r) => r.abandoned))
      assert.deepEqual([r.paid, r.gross, r.ms], [[], 0, []])
  }
  assert.throws(() => trialRows(8), /abandonment/)
  assert.throws(() => trialRows(false, { ...capture, digest: '' }), /inputs/)
  const other = structuredClone(capture)
  other.observations['clean-routed'].paid.pop()
  assert.throws(() => trialRows(false, other), /confirmation/)
})

test('paused checkout reports neither paid tickets nor refunds before an explicit decision', () => {
  const rows = trialRows(false, undefined, false)
  const held = rows.filter((r) => r.held)
  assert.deepEqual(
    held.map((r) => r.id),
    ['stop', 'extra', 'bypass', 'bare'],
  )
  assert.ok(
    held.every((r) => !r.returned && !r.correct && !r.retry && r.review && r.gross === r.pending),
  )
  const sum = trialTotals(rows, 'routed')
  assert.deepEqual([sum.correct, sum.unresolved, sum.review], [23, 108, 5])
  assert.equal(rows.find((r) => r.arm === 'routed' && r.id === 'reverse')?.correct, 2)
})

test('current re-import preserves two more funded seats and leaves time unmeasured', () => {
  const rows = trialRows(false, undefined, true, true)
  const r = trialTotals(rows, 'routed')
  assert.deepEqual(
    [r.correct, r.wrong, r.review, r.retry, r.returned, r.unresolved, r.medianMs],
    [28, 0, 5, 3, 36, 12, null],
  )
  for (let i = 0; i <= 7; i++)
    for (const resolve of [false, true]) {
      const group = trialRows(i, undefined, resolve, true)
      for (const row of group) assert.equal(row.gross, row.applied + row.returned + row.pending)
    }
})
