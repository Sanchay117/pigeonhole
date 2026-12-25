import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk/base'
import { strictReviewer, verifyRecord } from '../lib/strict-reviewer.ts'
import { checkout, exactPayments } from '../lib/checkout.ts'
import sample from '../proof/run-0ee32d47.json'

test('strict reviewer checks its own orders and discovery, refuses a swapped pair and attests one approval', async () => {
  const key = Keypair.random()
  const reviewer = key.publicKey()
  const { journal: j, payer } = sample
  const policy = { invoices: j.invoices, asset: j.asset, treasury: j.treasury, buyers: [payer] }
  const drafts = exactPayments(checkout(j.invoices, j.vault, j.treasury, j.asset, payer))
  const late = { action: 'late' as const, close: sample.close, deposit: '2'.repeat(64), auth: [] }
  let binding = { vault: j.vault, digest: sample.digest, reviewer }
  let lateRequests = 0
  let approved = 0
  let closed = false
  const request = strictReviewer(
    key,
    async (msg) => {
      if (msg.action === 'late') lateRequests++
      if (msg.action === 'close') approved++
      return { reviewer, signed: msg.action === 'close' ? ['example'] : undefined }
    },
    async (_, v) => drafts.map((d) => ({ ...d, address: v ? d.address : '' })),
    async () => ({ journal: j, closed }),
    undefined,
    async () => binding,
  )
  await assert.rejects(request(late), /No approved/)
  const altered = structuredClone(policy)
  altered.invoices[1].due = '11'
  await assert.rejects(request({ action: 'enroll', policy: altered }), /pretix orders/)
  await request({ action: 'enroll', policy })
  const msg = {
    action: 'close' as const,
    journal: j,
    index: { reviewer, upload: sample.upload, deploy: sample.deploy },
    auth: [],
  }
  const bad = structuredClone(msg)
  const [a, b] = bad.journal.receipts
  ;[a.tx, b.tx] = [b.tx, a.tx]
  await assert.rejects(request(bad), /disagree with independent discovery/)
  closed = true
  await assert.rejects(request(msg), /closed/)
  closed = false
  assert.equal(approved, 0)
  const { record } = await request(msg)
  assert.ok(record)
  assert.equal(record.digest, sample.digest)
  assert.equal(record.rejections, 1)
  assert.ok(verifyRecord(record))
  assert.equal(verifyRecord({ ...record, rejections: 2 }), false)
  await assert.rejects(request(msg), /one enrolled/)
  assert.equal(approved, 1)
  const original = binding
  for (const field of ['vault', 'digest', 'reviewer']) {
    binding = { ...original, [field]: 'unrelated' }
    await assert.rejects(request(late), /another checkout/)
  }
  assert.equal(lateRequests, 0)
  binding = original
  await request(late)
  assert.equal(lateRequests, 1)
  await assert.rejects(request(msg), /one enrolled/)
})

import history from './horizon-578a5577.json'
import run from '../proof/run-578a5577.json'
import shop from '../proof/pretix-578a5577.json'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { readFile } from 'node:fs/promises'
import { verify } from '../lib/verify.ts'
test('wallet checkout ties buyer signatures and reviewer statement to the recovered testnet book', async () => {
  const records: Record<string, any> = history
  const book = await verify(
    run,
    await readFile('public/pigeonhole.wasm'),
    async (id, suffix = '') => records[id + suffix],
  )
  assert.equal(book.digest, shop.record.digest)
  assert.equal(book.release, 240000000n)
  assert.deepEqual(checkSignatures(history), { signatures: 2, rejections: 1 })
  const altered = structuredClone(shop)
  altered.record.rejections++
  assert.throws(() => checkSignatures(history, altered), /Reviewer record/)
  const [a, b] = run.journal.receipts
  assert.throws(() => checkSignatures({ ...records, [a.tx]: records[b.tx] }), /hash mismatch/)
  assert.deepEqual(
    shop.before.map((s) => s.status),
    ['pending', 'pending'],
  )
  assert.deepEqual(shop.after, shop.again)
  assert.deepEqual(
    shop.after.map((s) => s.route),
    run.journal.invoices.map((s) => s.id),
  )
  assert.ok(
    shop.after.every(
      (s) => s.payment === 'confirmed' && s.status === 'paid' && s.confirmations === 1,
    ),
  )
})

test('out-of-order transfers pass by route, incomplete carts require separate consent and a fresh scan', async () => {
  const key = Keypair.random()
  const reviewer = key.publicKey()
  const { journal: j, payer } = sample
  const policy = { invoices: j.invoices, asset: j.asset, treasury: j.treasury, buyers: [payer] }
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, payer)
  const drafts = exactPayments(cart)
  const trial = async (length: number, allow: boolean, change = false) => {
    let scans = 0
    const journal = { ...j, receipts: [...j.receipts].reverse().slice(0, length) }
    const request = strictReviewer(
      key,
      async () => ({ reviewer, signed: ['stub'] }),
      async (_, v) => drafts.map((d) => ({ ...d, address: v ? d.address : '' })),
      async () => ({ journal: scans++ && change ? j : journal, closed: false }),
      async () => allow,
    )
    await request({ action: 'enroll', policy })
    return request({
      action: 'close',
      journal,
      index: { reviewer, upload: sample.upload, deploy: sample.deploy },
      auth: [],
    })
  }
  assert.ok((await trial(2, false)).record)
  await assert.rejects(trial(1, false), /Paused/)
  await assert.rejects(trial(1, true, true), /changed during/)
  assert.ok((await trial(1, true)).record)
})
