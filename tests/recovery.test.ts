import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verify, recover, review, type Read } from '../lib/verify.ts'
import { type Proof } from '../lib/testnet.ts'
import { exportCsv } from '../lib/export.ts'
import { parseBatch } from '../lib/scenario.ts'
import { stroops } from '../lib/book.ts'
const text = (file: string) => readFileSync(file, 'utf8')
const wasm = readFileSync('public/pigeonhole.wasm')
const proof: Proof = JSON.parse(text('proof/run-358ed8bd.json'))
const fixture = JSON.parse(text('tests/horizon-358ed8bd.json'))
const read: Read = async (id, suffix = '') => structuredClone(fixture[id + suffix])
const buyers = new Set([proof.payer])
const id = proof.close

test('recover an entire batch with only a close hash and recorded public responses', async () => {
  const seen = new Set<string>()
  const { book, index, journal } = await recover(id, wasm, async (hash, suffix = '') => {
    seen.add(hash + suffix)
    return read(hash, suffix)
  })
  assert.equal(seen.size, 9)
  assert.equal(book.digest, proof.digest)
  assert.equal(book.release, stroops('42'))
  assert.equal(book.retained, stroops('12'))
  assert.equal(index.reviewer, proof.reviewer)
  assert.deepEqual(journal.invoices, proof.journal.invoices)
  assert.match(exportCsv(book, true), /12,Returned,/)
  await verify(proof, wasm, read)
  await review(proof.journal, proof, wasm, buyers, read)
})
test('review refuses to sign an altered order, mislabelled payment or unapproved payer', async () => {
  const changed = structuredClone(proof.journal)
  changed.invoices[0].due = '13'
  await assert.rejects(review(changed, proof, wasm, buyers, read), /digest/)
  const relabelled = structuredClone(proof.journal)
  const [a, b] = relabelled.receipts
  ;[a.events, b.events] = [b.events, a.events]
  await assert.rejects(review(relabelled, proof, wasm, buyers, read), /reported transfers/)
  await assert.rejects(review(proof.journal, proof, wasm, new Set(), read), /unapproved/)
  await assert.rejects(
    review(proof.journal, { ...proof, reviewer: proof.payer }, wasm, buyers, read),
    /reviewer/,
  )
})
test('failed or substituted payments cannot be verified', async () => {
  const [a, b] = proof.journal.receipts
  for (const change of [
    { successful: false },
    { paging_token: '1' },
    { envelope_xdr: fixture[b.tx].envelope_xdr },
  ]) {
    await assert.rejects(
      recover(id, wasm, async (h, s) => {
        const doc = await read(h, s)
        return h === a.tx ? { ...doc, ...change } : doc
      }),
      /inclusion|outside window|transaction hash/,
    )
  }
})
test('an incomplete, redirected or wrong-asset refund cannot pass', async () => {
  for (const patch of [
    { account: proof.journal.treasury },
    { amount: '11.99' },
    { asset_type: 'credit_alphanum4' },
  ]) {
    await assert.rejects(
      recover(id, wasm, async (h, s) => {
        const doc = await read(h, s)
        if (s) Object.assign(doc._embedded.records.at(-1), patch)
        return doc
      }),
      /treasury credit|asset/,
    )
  }
})
test('the receipt must name this contract build and a real close', async () => {
  await assert.rejects(recover(id, Uint8Array.of(7), read), /uploaded Wasm/)
  await assert.rejects(recover(proof.journal.receipts[0].tx, wasm, read), /close invocation/)
  await assert.rejects(recover(proof.deploy, wasm, read), /close invocation/)
  await assert.rejects(recover('invalid', wasm, read), /close hash/)
})
test('CSV rehearsal accepts multiple payers, blank IDs and every bit of a route', () => {
  const p = parseBatch(text('examples/orders.csv'), text('examples/payments.csv'))
  assert.equal(p.deposits.length, 7)
  assert.equal(p.deposits.at(-1)?.id, null)
  assert.equal(p.invoices[2].id, '18446744073709551615')
  assert.equal(new Set(p.deposits.map((d) => d.buyer)).size, 3)
})
test('unsafe parameters fail before requesting faucet funds', () => {
  const orders = text('examples/orders.csv'),
    payments = text('examples/payments.csv')
  for (const changed of [
    payments.replace('blue', proof.payer),
    payments.replace('blue,0,4', 'blue,0,89'),
    payments.replace('red,404', 'red,-1'),
    payments.replace('green,999,2', 'green,999,1.12345678'),
  ]) {
    assert.throws(() => parseBatch(orders, changed))
  }
  assert.throws(() => parseBatch(orders.replace('SEAT-01', '=SUM(1)'), payments))
  assert.throws(() => parseBatch(orders.replace('405', '404'), payments))
})
