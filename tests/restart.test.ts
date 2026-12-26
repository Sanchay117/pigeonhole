import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Keypair } from '@stellar/stellar-sdk/base'
import { strictReviewer } from '../lib/strict-reviewer.ts'
import { checkout, exactPayments } from '../lib/checkout.ts'
import { checkoutFile } from '../scripts/checkpoint.ts'
import { orderFeed } from '../scripts/feed.ts'
import sample from '../proof/run-0ee32d47.json'

const { journal: j, payer, close } = sample
const drafts = exactPayments(checkout(j.invoices, j.vault, j.treasury, j.asset, payer))
const policy = { invoices: j.invoices, asset: j.asset, treasury: j.treasury, buyers: [payer] }

test('shop checkpoint keeps uncertain hashes private and blocks reuse after a close attempt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ph-state-'))
  const open = (resume = true) => checkoutFile('test', true, resume, dir)
  assert.throws(() => open(), /fresh/)
  const { state, save } = open(false)
  Object.assign(state, {
    port: 41234,
    address: payer,
    checkpoint: { confirmed: ['a'], pending: 'b' },
  })
  save()
  assert.equal(statSync(join(dir, 'test', 'state.json')).mode & 0o777, 0o600)
  assert.deepEqual(open().state, state)
  assert.throws(() => open(false), /fresh/)
  assert.throws(() => checkoutFile('test', false, true, dir), /pending payout/)
  state.closing = close
  save()
  assert.throws(() => open(), /pending payout/)
})

test('order feed pins the original routes and refuses foreign or premature refunds', async () => {
  const ids = j.invoices.map((i) => i.id)
  const params = { ids, vault: j.vault, treasury: j.treasury }
  const refund = { route: ids[1], close }
  const feed = orderFeed(
    async (_ids, _v, _t, r) => (r ? [{ ...drafts[1], canceled: true }] : drafts),
    true,
  )
  await assert.rejects(feed({ ...params, refund }), /Invalid refund/)
  await feed(params)
  await assert.rejects(
    feed({ ...params, refund: { ...refund, route: '999999' } }),
    /Invalid refund/,
  )
  await assert.rejects(feed({ ...params, ids: ids.slice().reverse() }), /Different cart/)
  assert.equal((await feed({ ...params, refund }))[0].canceled, true)
})

test('resumed reviewer validates deployment, rejects wrong close and rechecks cancellation at signing', async () => {
  const key = Keypair.random(),
    reviewer = key.publicKey()
  const index = { reviewer, upload: sample.upload, deploy: sample.deploy }
  const resume = { vault: j.vault, index }
  let openOK = false,
    checks = 0,
    signatures = 0,
    stale = true
  const request = strictReviewer(
    key,
    async (msg, check) => {
      await check?.()
      if (msg.action === 'cancel') signatures++
      return { reviewer, signed: ['example'] }
    },
    async (_ids, _v, _t, refund) =>
      refund ? [{ ...drafts[1], canceled: ++checks === 1 || !stale ? true : undefined }] : drafts,
    async () => ({ closed: false, journal: j }),
    undefined,
    async (hash) => ({
      vault: hash === close ? j.vault : 'wrong',
      digest: sample.digest,
      reviewer,
    }),
    async () => {
      if (!openOK) throw Error('deployment mismatch')
    },
  )
  const enroll = { action: 'enroll' as const, policy, resume }
  await assert.rejects(
    request({ ...enroll, resume: { ...resume, index: { ...index, reviewer: payer } } }),
    /Wrong recovery/,
  )
  await assert.rejects(request(enroll), /deployment mismatch/)
  openOK = true
  await request(enroll)
  const cancel = { action: 'cancel' as const, close, route: j.invoices[1].id, auth: [] }
  await assert.rejects(request(cancel), /No approved/)
  await request({ action: 'close', journal: j, index, auth: [] })
  await assert.rejects(request({ ...cancel, close: '0'.repeat(64) }), /another checkout/)
  await assert.rejects(request(cancel), /status changed/)
  assert.equal(signatures, 0)
  stale = false
  await request(cancel)
  assert.equal(checks, 4)
  assert.equal(signatures, 1)
})
