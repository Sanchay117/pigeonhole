import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile, unit } from '../lib/book.ts'
import { checkPayouts } from '../lib/verify.ts'
import { issuer } from '../lib/assets.ts'
import { exportCsv } from '../lib/export.ts'
import { deposit } from '../lib/comparison-input.ts'
import sample from '../proof/run-7515ed0f.json'

const invoices = ['2', '10'].map((id) => ({ id, due: '12', ref: 'seat' + id }))
const receipts = invoices.map(({ id }, i) =>
  deposit({ reference: 'A', sender: 'buyer', route: id, amount: i ? 12 : 14 }, i),
)
const raw = { ...sample.journal, invoices, receipts }
const settled = { ...raw, canceled: ['10'] }
test('the close binds cancellations, caps the kept seat and returns exactly the difference', () => {
  const book = reconcile(settled)
  assert.deepEqual([book.total, book.release, book.retained], [26n * unit, 12n * unit, 14n * unit])
  assert.deepEqual(
    book.rows.map((r) => [r.state, r.applied, r.returned]),
    [
      ['Canceled', 0n, 12n * unit],
      ['Matched', 12n * unit, 2n * unit],
    ],
  )
  assert.match(exportCsv(book, true), /14,Matched,[0-9]+,2/)
  assert.equal(reconcile({ ...raw, canceled: [] }).release, 24n * unit)
  assert.equal(reconcile({ ...raw, canceled: ['2', '10'] }).release, 0n)
  assert.equal(
    new Set(
      [
        book,
        reconcile(raw),
        reconcile({ ...raw, canceled: [] }),
        reconcile({ ...raw, canceled: ['2'] }),
      ].map((b) => b.digest),
    ).size,
    4,
  )
  for (const canceled of [['2', '2'], ['10', '2'], ['88']])
    assert.throws(() => reconcile({ ...raw, canceled }))
  assert.throws(() =>
    reconcile({
      ...settled,
      receipts: [
        ...receipts,
        deposit({ route: '2', reference: 'A', sender: 'guest', amount: 1 }, 2),
      ],
    }),
  )
  const asset = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer }
  const effects = [
    { ...asset, account: '', contract: raw.vault, type: 'contract_debited', amount: '26' },
    { ...asset, account: raw.treasury, type: 'account_credited', amount: '12' },
    { ...asset, account: sample.payer, type: 'account_credited', amount: '14' },
  ]
  checkPayouts(settled, effects)
  assert.throws(() =>
    checkPayouts(settled, [
      effects[0],
      { ...effects[1], amount: '14' },
      { ...effects[2], amount: '12' },
    ]),
  )
})
