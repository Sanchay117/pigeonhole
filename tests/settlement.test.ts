import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Transaction } from '@stellar/stellar-sdk/base'
import { network } from '../lib/assets.ts'
import { classicIndex, checkRelease } from '../lib/classic.ts'
import { verifyClassic } from '../lib/classic-evidence.ts'
import { unit } from '../lib/book.ts'
import classic from '../proof/classic-checkout.json'
import report from '../proof/settlement.json'

test('atomic M history binds both seats, issuer, shop threshold, linked payout and two imports', () => {
  const { m, events } = classic
  assert.deepEqual(verifyClassic(m, events), classic.timing)
  assert.deepEqual(classic.after, classic.again)
  assert.deepEqual(
    classic.after.map((r) => [r.status, r.confirmations]),
    [
      ['paid', 1],
      ['paid', 1],
    ],
  )
  const raw = events[4].envelope_xdr
  assert.throws(
    () => classicIndex({ ...m, invoices: [...m.invoices].reverse() }, [raw]),
    /Invalid cart/,
  )
  assert.throws(() => classicIndex(m, [raw, raw]), /duplicate/)
  const [purchase, payout] = events.slice(4)
  const one = new Transaction(payout.envelope_xdr, network)
  one.signatures.pop()
  assert.throws(() => checkRelease(m, one.toXDR(), purchase.hash, 24n * unit, 0n), /approval/)
  assert.throws(() => checkRelease(m, payout.envelope_xdr, events[3].hash, 24n * unit, 0n), /link/)
  assert.throws(() => verifyClassic(m, events.slice(1)), /Incomplete/)
  assert.throws(() => verifyClassic({ ...m, reviewer: m.payer }, events), /threshold/)
})
test('every predeclared case balances after repeat import, including shop outage and early refusal', () => {
  const raw = readFileSync('examples/settlement/cases.json')
  assert.equal(createHash('sha256').update(raw).digest('hex'), report.sha256)
  assert.deepEqual(
    JSON.parse(String(raw)).map((s: { id: string }) => s.id),
    Object.keys(report.cases),
  )
  for (const c of Object.values(report.cases)) {
    for (const result of [c.M, c.W]) {
      assert.equal(result.duplicates + result.wrong, 0)
      assert.equal(result.received, result.paid.length * 12 + result.returned + result.unresolved)
      assert.equal(result.unresolved, result.held + result.canceledPayout)
      assert.equal(result.repeat.includes('confirmed'), false)
    }
    assert.equal(c.M.purchaseApprovals, 1)
    assert.equal(c.W.purchaseApprovals, 2)
  }
  const off = report.cases['late-offline']
  assert.equal(off.M.blocked, 1)
  assert.equal(off.M.held, 2)
  assert.equal(off.W.held + off.W.shopReturns, 0)
  assert.equal(off.W.payerReturns, 1)
  assert.equal(report.cases['late-online'].M.held, 0)
  assert.equal(report.cases['cancel-before'].W.held, 24)
  assert.equal(report.cases.extra.W.rebook, 1)
})

import { checkSettlement, checkJointSignatures } from '../lib/settlement-proof.ts'
import { refund } from '../lib/disaster.ts'
import historical from './horizon-689a9409.json'

test('the separate late refund proves the payer and reviewer signed without the shop key', async () => {
  const proof = await checkSettlement(readFileSync('public/pigeonhole.wasm'))
  assert.equal(proof.refund, refund)
  assert.equal(new Set([proof.payer, proof.reviewer, proof.shop]).size, 3)
  const record = historical[refund]
  assert.throws(() => checkJointSignatures(record, proof.shop, proof.reviewer), /signer/)
  assert.throws(() => checkJointSignatures(record, proof.payer, proof.shop), /reviewer/)
  assert.throws(
    () => checkJointSignatures({ ...record, ledger: 4294967294 }, proof.payer, proof.reviewer),
    /reviewer/,
  )
  const stripped = new Transaction(record.envelope_xdr, network)
  stripped.signatures.pop()
  assert.throws(
    () =>
      checkJointSignatures(
        { ...record, envelope_xdr: stripped.toXDR() },
        proof.payer,
        proof.reviewer,
      ),
    /approval/,
  )
})
