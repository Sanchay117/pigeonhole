import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderCsv, compareTickets, ticketCsv } from '../lib/tickets.ts'
import event from '../examples/pretix/event.json'
import original from '../examples/pretix/orders.json'
import updated from '../examples/pretix/latest.json'
import proof from '../proof/run-d12f95f3.json'
import { reconcile, xlm } from '../lib/book.ts'
import { parseBatch } from '../lib/scenario.ts'
import { readFileSync } from 'node:fs'
const book = reconcile(proof.journal)

test('a pretix plan strips personal data and reproduces the USDC invoice list', () => {
  const csv = orderCsv(event, original)
  for (const o of original.results)
    for (const value of [o.email, o.secret, o.code]) assert.ok(!csv.includes(value))
  const plan = parseBatch(csv, readFileSync('examples/pretix/payments.csv', 'utf8'))
  assert.deepEqual(plan.invoices, proof.journal.invoices)
  assert.equal(orderCsv(event, { ...original, results: [...original.results].reverse() }), csv)
})
test('a canceled exact payment and an open order stay out of the review queue', () => {
  const rows = compareTickets(event, original, updated, book)
  assert.deepEqual(
    rows.map((r) => r.reason),
    ['Exact match', 'Canceled', 'Exact match', 'Unpaid'],
  )
  assert.equal(rows.filter((r) => r.action === 'Review').length, 2)
  assert.match(ticketCsv(rows), /BM4EZ,INK-042,12,Hold,Canceled/)
  assert.ok(!ticketCsv(rows).includes('@'))
})
test('changed total, approval, payment activity, expiry and missing orders block review', () => {
  for (const change of [
    { total: '1.99' },
    { require_approval: true },
    { valid_if_pending: true },
    { payments: [{}] },
    { expires: '2021-01-01' },
    { code: 'XX555' },
  ]) {
    const input = structuredClone(original)
    Object.assign(input.results[0], change)
    assert.equal(compareTickets(event, original, input, book)[0].action, 'Hold')
  }
})
test('live, partial, duplicate and unrelated records fail closed', () => {
  assert.throws(() => orderCsv({ ...event, testmode: false }, original))
  assert.throws(() => orderCsv({ ...event, currency: 'EUR' }, original))
  assert.throws(() => orderCsv(event, { ...original, next: 'another' }))
  assert.throws(() =>
    orderCsv(event, { ...original, count: 2, results: [original.results[0], original.results[0]] }),
  )
  assert.throws(() => compareTickets(event, original, updated, { ...book, asset: xlm }))
  const wrong = structuredClone(original)
  wrong.results[0].total = '2'
  assert.throws(() => compareTickets(event, wrong, updated, book))
})
