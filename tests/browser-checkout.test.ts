import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import run from '../proof/run-4dfb3bc4.json'
import shop from '../proof/pretix-4dfb3bc4.json'
import docs from './horizon-4dfb3bc4.json'
import { verify } from '../lib/verify.ts'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { checkout, resumePoint } from '../lib/checkout.ts'
test('browser testnet checkout verifies both signatures, two distinct payments, the restricted review and two local imports', async () => {
  const records: Record<string, unknown> = docs
  const book = await verify(
    run,
    await readFile('public/pigeonhole.wasm'),
    async (id, s = '') => records[id + s],
  )
  assert.equal(book.release, 240000000n)
  assert.deepEqual(checkSignatures(records, shop), { signatures: 2, rejections: 1 })
  assert.equal(shop.reloadsAfterSeatA, 1)
  const j = run.journal
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, run.payer)
  assert.deepEqual(
    j.receipts.map((r) => r.tx),
    shop.confirmed,
  )
  for (const length of [1, 2]) {
    const hashes = shop.confirmed.slice(0, length)
    assert.deepEqual(
      resumePoint(
        cart,
        { closed: false, journal: { ...j, receipts: j.receipts.slice(0, length) } },
        { confirmed: hashes },
      ),
      hashes,
    )
  }
  assert.deepEqual(
    shop.before.map((s) => s.confirmations),
    [0, 0],
  )
  assert.deepEqual(
    shop.after.map((s) => s.confirmations),
    [1, 1],
  )
  assert.deepEqual(shop.after, shop.again)
  assert.deepEqual(
    shop.again.map((s) => s.route),
    j.invoices.map((o) => o.id),
  )
})
