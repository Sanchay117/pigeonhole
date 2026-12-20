import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { xdr, StrKey } from '@stellar/stellar-sdk/base'
import { reconcile, credits, money, destination, stroops, xlm } from '../lib/book.ts'
import { type Proof } from '../lib/testnet.ts'
import { verify } from '../lib/verify.ts'

const proof: Proof = JSON.parse(readFileSync('proof/run-358ed8bd.json', 'utf8'))
const original = proof.journal
const copy = () => structuredClone(original)
const wasm = readFileSync('public/pigeonhole.wasm')

test('same payer and amount, reverse order, split payment and no ID', () => {
  const r = reconcile(original)
  assert.equal(r.digest, proof.digest)
  assert.deepEqual(
    r.rows.map((x) => x.state),
    ['Matched', 'Matched', 'Matched', 'Open'],
  )
  assert.equal(r.rows[0].entries[0].tx, original.receipts[1].tx)
  assert.equal(r.rows[1].entries[0].tx, original.receipts[0].tx)
  assert.deepEqual(r.rows[2].entries.map((c) => money(c.amount)).sort(), ['12', '6'])
  assert.equal(r.review[0].id, null)
  assert.equal(r.review[0].amount, stroops(r.rows[3].due))
  assert.equal(r.release, stroops('42'))
  assert.equal(r.retained, stroops('12'))
  assert.equal(r.total, r.retained + r.release)
})

test('a replay or reordered import cannot change settlement', () => {
  const j = copy()
  j.receipts.push(j.receipts[2])
  j.receipts.reverse()
  j.invoices.reverse()
  assert.equal(reconcile(j).digest, proof.digest)
})

test('a conflicting record for the same transaction stops reconciliation', () => {
  const j = copy()
  j.receipts.push({ ...j.receipts[1], tx: j.receipts[0].tx })
  assert.throws(() => reconcile(j), /Conflicting receipts/)
})

test('two distinct events from one invocation are counted separately', () => {
  const j = copy()
  j.receipts[0].events.push(j.receipts[1].events[0])
  j.receipts.splice(1, 1)
  const r = reconcile(j)
  assert.equal(r.release, stroops('42'))
  assert.equal(new Set(r.transfers.map((x) => x.key)).size, 5)
})

test('a second real payment produces an excess, held in full', () => {
  const j = copy()
  j.receipts.push({ ...j.receipts[0], tx: '0'.repeat(64) })
  const r = reconcile(j)
  assert.equal(r.rows[1].state, 'Excess')
  assert.equal(r.release, stroops('30'))
  assert.equal(r.retained, stroops('36'))
})

test('incomplete payment is held, unknown route stays unassigned', () => {
  const j = copy()
  j.invoices.shift()
  j.receipts.splice(3, 1)
  const r = reconcile(j)
  assert.equal(r.rows[1].state, 'Partial')
  assert.equal(r.review.length, 2)
  assert.equal(r.release, stroops('12'))
})

test('a counterfeit emitter and the wrong destination are ignored', () => {
  const rec = original.receipts[0]
  const event = xdr.ContractEvent.fromXDR(rec.events[0], 'base64')
  const fake = new xdr.ContractEvent({
    ...event,
    contractId: new xdr.ContractId(StrKey.decodeContract(original.vault)),
  })
  assert.deepEqual(credits(original.vault, { ...rec, events: [fake.toXDR('base64')] }), [])
  assert.deepEqual(credits(xlm, rec), [])
})

test('IDs retain all 64 bits and reject overflow and aliases', () => {
  const max = '18446744073709551615'
  const w = destination(original.vault, max)
  assert.ok(StrKey.isValidMuxedContract(w))
  assert.equal(Buffer.from(StrKey.decodeMuxedContract(w)).readBigUInt64BE(32), BigInt(max))
  for (const id of ['18446744073709551616', '-1', '0001', '1.1'])
    assert.throws(() => destination(original.vault, id))
})

test('no duplicate routes, ambiguous references or spreadsheet formulas', () => {
  for (const change of [{ id: '4102' }, { ref: 'INK-044' }, { ref: '=1+1' }]) {
    const j = copy()
    Object.assign(j.invoices[0], change)
    assert.throws(() => reconcile(j), /Invalid or duplicate/)
  }
})

test('no floating point, silent rounding or nonpositive invoices', () => {
  assert.equal(stroops('0.0000001'), 1n)
  assert.equal(money(stroops('922337203685.4775807')), '922337203685.4775807')
  for (const amount of ['1.00000001', '-1', '1e3', '0', 'NaN', '922337203685.4775808'])
    assert.throws(() => stroops(amount))
})

test('altered journal, balance or local binary fails before the network', async () => {
  const j = copy()
  j.invoices[1].ref = 'INK-100'
  await assert.rejects(() => verify({ ...proof, journal: j }, wasm), /journal digest/)
  await assert.rejects(() => verify({ ...proof, remaining: '1' }, wasm), /balance/)
  await assert.rejects(() => verify(proof, new Uint8Array([0])), /local Wasm/)
})

import { exportCsv, exportProof } from '../lib/export.ts'

test('downloaded evidence round trips, CSV retains the exception and both split transfers', () => {
  const data = JSON.parse(exportProof(proof))
  assert.deepEqual(data, proof)
  const book = reconcile(data.journal)
  assert.equal(book.digest, proof.digest)
  const csv = exportCsv(book).trim().split('\r\n')
  assert.equal(csv.length, 6)
  assert.equal(csv[3].split(',')[6].split(' ').length, 2)
  assert.equal(csv[5].split(',')[5], 'Review')
  assert.ok(csv[1].includes(book.rows[0].address))
})

import { amountOnly } from '../lib/compare.ts'

test('there are exactly 24 ways to close by amount, each falsely marking INK-044 paid', () => {
  const r = reconcile(original)
  const choices = amountOnly(r.rows, r.transfers)
  assert.equal(choices.length, 24)
  assert.equal(
    new Set(choices.map((s) => JSON.stringify(s.map((group) => group.map((c) => c.key))))).size,
    24,
  )
  for (const choice of choices) {
    assert.equal(choice[3].length, 1)
    assert.equal(choice[3][0].amount, stroops('12'))
    assert.notEqual(choice[3][0].id, r.rows[3].id)
    assert.equal(new Set(choice.flat().map((c) => c.key)).size, 5)
  }
  assert.throws(() => amountOnly(r.rows, [...r.transfers, ...r.transfers]), /limit/)
})
