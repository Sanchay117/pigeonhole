import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Keypair, Transaction } from '@stellar/stellar-sdk/base'
import { createReviewer, type Policy } from '../lib/reviewer.ts'
import { verify, review, reviewLate, recoverAny, type Read } from '../lib/verify.ts'
import { network, stroops } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'
import { checkAuthorization, invocation, lateOp } from '../lib/protocol.ts'
import { usdc, xlm } from '../lib/assets.ts'
import proof from '../proof/run-d12f95f3.json'

const wasm = readFileSync('public/pigeonhole.wasm')
const records = JSON.parse(readFileSync('tests/horizon-fdb78ba4.json', 'utf8'))
const read: Read = async (id, s = '') => structuredClone(records[id + s])
const buyers = new Set(proof.buyers)
const { late, close, journal, reviewer, payer } = proof
const policy: Policy = {
  asset: usdc,
  treasury: journal.treasury,
  invoices: journal.invoices,
  buyers: proof.buyers,
}
const authOf = (id: string) => {
  const op = new Transaction(records[id].envelope_xdr, network).operations[0]
  assert.equal(op.type, 'invokeHostFunction')
  return op.auth!
}
test('a single USDC refund hash restores a closed book and a separate late return', async () => {
  const b = await verify(proof, wasm, read)
  assert.equal(b.asset, usdc)
  assert.equal(b.release, stroops('42'))
  assert.equal(b.retained, stroops('12'))
  const r = await recoverAny(late.refund, wasm, read)
  assert.equal(r.close, close)
  assert.equal(r.late?.payer, payer)
  assert.equal(r.late?.route, '4104')
  assert.equal(r.late?.amount, '2')
  assert.equal(r.book.rows.at(-1)?.state, 'Open')
  assert.equal((await recoverAny(close, wasm, read)).late, undefined)
  assert.match(exportCsv(r.book, true, r.late), /,4104,,,2,Late return,/)
  await review(journal, proof, wasm, buyers, read)
})
test('the reviewer rejects a relabelled order, swapped payments and unapproved buyers', async () => {
  const j = structuredClone(journal)
  j.invoices[0].due = '13'
  await assert.rejects(review(j, proof, wasm, buyers, read), /digest/)
  const copy = structuredClone(journal)
  const [a, b] = copy.receipts
  ;[a.events, b.events] = [b.events, a.events]
  await assert.rejects(review(copy, proof, wasm, buyers, read), /reported transfers/)
  await assert.rejects(review(journal, proof, wasm, new Set(), read), /unapproved/)
  await assert.rejects(
    review(journal, { ...proof, reviewer: payer }, wasm, buyers, read),
    /reviewer/,
  )
})
test('early, unsuccessful or misordered payments cannot be treated as late', async () => {
  await assert.rejects(reviewLate(close, journal.receipts[0].tx, wasm, read), /follow close/)
  for (const [target, change] of [
    [late.deposit, { successful: false }],
    [late.deposit, { paging_token: '2' }],
    [late.refund, { paging_token: '3' }],
  ] as const)
    await assert.rejects(
      recoverAny(late.refund, wasm, async (id, s) => {
        const doc = await read(id, s)
        return id === target && !s ? { ...doc, ...change } : doc
      }),
      /inclusion|follow close|refund order/,
    )
})
test('substituted issuer, redirected credits and forged receipt amounts fail', async () => {
  for (const target of [close, late.refund]) {
    for (const patch of [{ asset_issuer: payer }, { amount: '1.99' }, { account: reviewer }]) {
      await assert.rejects(
        recoverAny(late.refund, wasm, async (id, s) => {
          const doc = await read(id, s)
          if (id === target && s) Object.assign(doc._embedded.records.at(-1), patch)
          return doc
        }),
        /issuer|returns|asset|Unexpected payout/,
      )
    }
  }
  await assert.rejects(
    verify({ ...proof, late: { ...late, amount: '3' } }, wasm, read),
    /late receipt/,
  )
})
test('a signed close, altered payer, missing signer or altered amount cannot authorize a return', async () => {
  const { op } = await reviewLate(close, late.deposit, wasm, read)
  const auth = authOf(late.refund)
  checkAuthorization(auth, invocation(op), reviewer)
  assert.throws(() => checkAuthorization(authOf(close), invocation(op), reviewer))
  assert.throws(() => checkAuthorization(auth.slice(0, 1), invocation(op), reviewer))
  for (const [who, n] of [
    [payer, '3'],
    [journal.treasury, '2'],
  ]) {
    const changed = lateOp(journal.vault, close, late.deposit, who, stroops(n), proof.digest)
    assert.throws(() => checkAuthorization(auth, invocation(changed), reviewer), /invocation/)
  }
})
test('reviewer pins the selected orders and asset before deposits and can refuse enrollment', async () => {
  const key = Keypair.random()
  const signed = createReviewer(wasm, async () => true, read, key)
  const p = structuredClone(policy)
  const enrolled = await signed({ action: 'enroll', policy: p })
  assert.deepEqual(enrolled, { reviewer: key.publicKey() })
  await assert.rejects(signed({ action: 'enroll', policy }), /already enrolled/)
  const index = { ...proof, ...enrolled }
  p.invoices[0].due = '7'
  for (const changed of [{ asset: xlm }, { invoices: p.invoices }, { treasury: payer }])
    await assert.rejects(
      signed({ action: 'close', journal: { ...journal, ...changed }, index, auth: [] }),
      /enrolled shop/,
    )
  await assert.rejects(
    signed({ action: 'late', close, deposit: late.deposit, auth: [] }),
    /Different reviewer/,
  )
  const refuse = createReviewer(wasm, async () => false, read)
  await assert.rejects(refuse({ action: 'enroll', policy }), /declined/)
  assert.throws(
    () => createReviewer(readFileSync('public/pigeonhole-v2.wasm'), async () => true),
    /build/,
  )
})

test('another payer can recover after the first five deposits and the first late payment', async () => {
  const prior = JSON.parse(readFileSync('proof/run-f131543a.json', 'utf8'))
  const restart = JSON.parse(readFileSync('tests/horizon-8f0f3e08.json', 'utf8'))
  const receipt = await recoverAny(
    '8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e',
    wasm,
    async (id, s = '') => restart[id + s],
  )
  assert.equal(receipt.close, prior.close)
  assert.equal(receipt.index.reviewer, prior.reviewer)
  assert.equal(receipt.book.digest, prior.digest)
  assert.notEqual(receipt.late?.payer, prior.payer)
  assert.equal(receipt.late?.payer, 'GDJUSNL27CB3CY5XVCVSVEZLD7BD3LV537UB2U7W5MEJWSMVQEREJXVD')
  assert.equal(receipt.late.amount, '2')
  assert.equal(receipt.late.route, '4101')
})
