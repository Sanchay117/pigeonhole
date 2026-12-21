import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareWorkflows,
  comparisonCsv,
  methods,
  score,
  spreadsheet,
  summarize,
} from '../lib/comparison.ts'
import { inputs, simulate } from '../lib/comparison-input.ts'
import capture from '../proof/comparison-pretix.json'

const rows = compareWorkflows()
const at = (id: string) => rows.find((b) => b.id === id)!
test('all methods have the same 40 orders, 29 transfers and 24 intended tickets', () => {
  assert.equal(rows.length, 20)
  assert.equal(rows.flatMap((b) => b.payments).length, 29)
  assert.equal(rows.flatMap((b) => b.expected).length, 24)
  assert.equal(comparisonCsv(rows).trim().split('\r\n').length, 61)
  for (const batch of inputs().batches) assert.ok(!('expected' in batch))
  for (const row of rows)
    for (const method of methods) {
      const r = row.results[method]
      assert.equal(r.correct + r.missed, row.expected.length)
      assert.equal(r.correct + r.wrong, r.paid.length)
      assert.equal(r.gross, r.applied + r.returned + r.pending)
      assert.equal(r.followUp, Number(r.pending > 0))
      assert.equal(r.affected, Number(r.wrong + r.missed + r.pending > 0))
      if (row.group === 'Controls') assert.deepEqual(r.paid, row.expected)
    }
  assert.deepEqual(
    methods.map((m) => Object.values(summarize(rows, m))),
    [
      [14, 3, 10, 9, 12, 338, 204, 0, 134],
      [19, 3, 5, 8, 11, 338, 264, 0, 74],
      [15, 2, 9, 3, 11, 338, 204, 109, 25],
    ],
  )
})
test('reference and route mistakes are symmetric and a wrong valid destination is never guessed away', () => {
  for (const name of ['missing', 'typo', 'wrong']) {
    const text = at(name + '-text'),
      route = at(name + '-route')
    for (const m of ['bank', 'sheet'] as const) {
      assert.deepEqual(text.results[m].paid, route.results.routed.paid)
      assert.deepEqual(route.results[m].paid, text.results.routed.paid)
    }
  }
  for (const m of methods) {
    const r = at('wrong-both').results[m]
    assert.equal(r.wrong, 1)
    assert.equal(r.missed, 1)
    assert.equal(r.followUp, 0)
    assert.equal(r.affected, 1)
  }
})
test('the broader count ties for different reasons and the export preserves the original labels', () => {
  const only = (a: 'bank' | 'routed', b: 'bank' | 'routed') =>
    rows.filter((r) => !r.results[a].affected && r.results[b].affected).map((r) => r.id)
  assert.deepEqual(only('routed', 'bank'), ['missing-text', 'typo-text', 'wrong-text', 'short'])
  assert.deepEqual(only('bank', 'routed'), ['missing-route', 'typo-route', 'wrong-route', 'bundle'])
  const csv = comparisonCsv([at('wrong-text'), at('wrong-route'), at('split')])
  assert.ok(csv.includes('buyer / $12 / INK-B0BBB / #4101'))
  assert.ok(csv.includes('buyer / $12 / INK-A0AAA / #4102'))
  assert.ok(csv.includes('buyer / $5 / INK-A0AAA / #4101 | buyer / $7 / INK-A0AAA / #4101'))
})
test('combined payments favor pretix while refunds, reserves and cancellations stay separate', () => {
  assert.deepEqual(at('bundle').results.bank.paid, ['A', 'B'])
  assert.equal(at('bundle').results.routed.returned, 24)
  assert.equal(at('short').results.routed.returned, 7)
  assert.equal(at('excess').results.bank.pending, 6)
  assert.equal(at('guest').results.routed.pending, 12)
  assert.equal(at('stray').results.routed.pending, 1)
  for (const m of methods) assert.equal(at('cancel').results[m].pending, 12)
  const split = at('split')
  const payments = split.payments.toReversed()
  assert.deepEqual(spreadsheet({ ...split, payments }), ['A', 'B'])
  assert.deepEqual(simulate(payments), simulate(split.payments))
})
test('stale, missing and inconsistent captures fail before publication', () => {
  assert.throws(() => compareWorkflows({ ...capture, digest: 'stale' }), /inputs changed/)
  const broken = structuredClone(capture)
  broken.observations.clean.routed.paid.pop()
  assert.throws(() => compareWorkflows(broken), /Inconsistent/)
  broken.observations.clean.bank.transactions.pop()
  assert.throws(() => compareWorkflows(broken), /Incomplete/)
  assert.throws(() => score(at('clean'), ['A', 'A']), /Duplicate/)
  assert.throws(() => score(at('clean'), ['C']), /unknown/)
  assert.throws(() => score(at('clean'), ['A', 'B'], 1), /amounts/)
})
