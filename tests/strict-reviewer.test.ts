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
  let approved = 0
  let closed = false
  const request = strictReviewer(
    key,
    async (msg) => {
      if (msg.action === 'close') approved++
      return { reviewer, signed: msg.action === 'close' ? ['example'] : undefined }
    },
    async (_, v) => drafts.map((d) => ({ ...d, address: v ? d.address : '' })),
    async () => ({ journal: j, closed }),
  )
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
})
