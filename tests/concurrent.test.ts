import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Keypair } from '@stellar/stellar-sdk/base'
import { reviewPool, capacity, sequentialConsent } from '../scripts/review-pool.ts'
import { orderPool } from '../scripts/feed.ts'
import { strictReviewer, verifyRecord } from '../lib/strict-reviewer.ts'
import { checkout, exactPayments } from '../lib/checkout.ts'
import first from '../proof/run-eef09258.json'
import second from '../proof/run-4dfb3bc4.json'

test('concurrent carts keep distinct policy, independent scan and signed statements', async () => {
  const runs = [first, second]
  const key = Keypair.random()
  const reviewer = key.publicKey()
  const pool = reviewPool(2, () =>
    strictReviewer(
      key,
      async (msg, check) => {
        await check?.()
        return {
          reviewer,
          signed: msg.action === 'close' ? ['test authorization stub'] : undefined,
        }
      },
      async (ids, vault) => {
        const run = runs.find((r) => r.journal.invoices.map((s) => s.id).join() === ids.join())!
        const j = run.journal
        return exactPayments(checkout(j.invoices, j.vault, j.treasury, j.asset, run.payer)).map(
          (d) => (vault ? d : { ...d, address: '' }),
        )
      },
      async (v) => ({ closed: false, journal: runs.find((r) => r.journal.vault === v)!.journal }),
    ),
  )
  const [a, b] = [pool(), pool()]
  const [one, two] = runs.map(({ payer, journal: { asset, treasury, invoices } }) => ({
    action: 'enroll' as const,
    policy: { asset, treasury, invoices, buyers: [payer] },
  }))
  const enrollment = a(one)
  await assert.rejects(b(one), /already enrolled/)
  await Promise.all([enrollment, b(two)])
  await assert.rejects(pool()(two), /capacity/)
  const [left, right] = runs.map(({ journal, deploy, upload }) => ({
    action: 'close' as const,
    journal,
    index: { reviewer, deploy, upload },
    auth: [],
  }))
  await assert.rejects(a(right))
  await assert.rejects(b(left))
  const signed = await Promise.all([a(left), b(right)])
  for (const [i, { record }] of signed.entries()) {
    assert.ok(record && verifyRecord(record))
    assert.equal(record.digest, runs[i].digest)
    assert.equal(record.vault, runs[i].journal.vault)
  }
  await assert.rejects(a(left), /enrolled/)
})
test('feed rejects partial overlaps, reordering and excess carts even during a pending lookup', async () => {
  assert.throws(() => capacity(['--buyers=0']))
  assert.throws(() => capacity(['--buyers=6']))
  const read = orderPool(
    async (ids) => ids.map((ref) => ({ ref, amount: '12', address: '' })),
    false,
    2,
  )
  const a = read({ ids: ['1', '2'] })
  await assert.rejects(read({ ids: ['2', '3'] }), /overlap/)
  await assert.rejects(read({ ids: ['2', '1'] }), /overlap/)
  const [, b] = await Promise.all([a, read({ ids: ['3', '4'] })])
  assert.equal(b[0].ref, '3')
  await assert.rejects(read({ ids: ['5', '6'] }), /overlap/)
})
test('parallel approvals are serialized across failures', async () => {
  const events: string[] = []
  const ask = sequentialConsent(async (question) => {
    events.push(question)
    await Promise.resolve()
    events.push('finished')
    if (question === 'one') throw Error('denied')
    return 'yes'
  })
  const [first, second] = await Promise.allSettled([ask('one'), ask('two')])
  assert.equal(first.status, 'rejected')
  assert.equal(second.status, 'fulfilled')
  assert.deepEqual(events, ['one', 'finished', 'two', 'finished'])
})

test('a reconnect locates the original approved policy and cannot reach another till', async () => {
  let called = 0
  const pool = reviewPool(
    2,
    () => async (msg) => {
      if (msg.action === 'close')
        return {
          reviewer: 'R',
          signed: ['auth'],
          record: {
            vault: first.journal.vault,
            digest: first.digest,
            reviewer: 'R',
            rejections: 0,
            signature: 'stub',
          },
        }
      if (msg.action === 'late') called++
      return { reviewer: 'R' }
    },
    async (close) => (close === first.close ? first.journal.vault : second.journal.vault),
  )
  const client = pool()
  const { asset, treasury, invoices } = first.journal
  await client({ action: 'enroll', policy: { asset, treasury, invoices, buyers: [first.payer] } })
  const late = { action: 'late' as const, close: first.close, deposit: '4'.repeat(64), auth: [] }
  await assert.rejects(pool()(late), /No approved/)
  await client({ action: 'close', journal: first.journal, index: first, auth: [] })
  await assert.rejects(pool()({ ...late, close: second.close }), /No approved/)
  await pool()(late)
  assert.equal(called, 1)
})
