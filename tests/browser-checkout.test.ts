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

import { closeOp, staleCloseOp } from '../lib/protocol.ts'
import { settlementPlan } from '../lib/settlement.ts'
test('early finish builds the single-payment close without constructing an invalid empty prefix', () => {
  const j = run.journal
  const partial = { ...j, receipts: j.receipts.slice(0, 1) }
  const index = { reviewer: run.reviewer, upload: run.upload, deploy: run.deploy }
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, run.payer)
  const plan = settlementPlan(cart, { closed: false, journal: partial })
  assert.equal(plan.book.release, 120000000n)
  assert.equal(plan.exact, false)
  assert.equal(plan.missing.length, 1)
  assert.equal(staleCloseOp(partial, index), undefined)
  assert.equal(staleCloseOp(j, index)?.toXDR('base64'), closeOp(partial, index).toXDR('base64'))
  assert.throws(() => closeOp({ ...j, receipts: [] }, index), /1 to 20/)
})

test('the recovery view binds credit links by route across the 9 to 10 boundary', () => {
  const j = run.journal
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, run.payer)
  const plan = settlementPlan(cart, {
    closed: false,
    journal: { ...j, receipts: j.receipts.slice(0, 1) },
  })
  assert.deepEqual(
    plan.seats.map((s) => [s.id, s.entries[0]?.tx]),
    [
      ['9', shop.confirmed[0]],
      ['10', undefined],
    ],
  )
  assert.equal(plan.missing[0].id, '10')
  const full = settlementPlan(cart, { closed: false, journal: j })
  assert.deepEqual(
    full.seats.map((s) => s.entries[0].tx),
    shop.confirmed,
  )
  assert.equal(full.book.digest, run.digest)
})
