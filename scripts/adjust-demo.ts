// Explicit testnet-only exercise of unsolicited credits. The normal seat wallet
// still refuses any amount other than the exact invoice.
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { bridge } from './shop.ts'
import { deskPath, withReviewer } from './desk.ts'
import { runDemo } from '../lib/testnet.ts'
import { seatBatch } from '../lib/checkout.ts'
import { verifyRecord, type ReviewRecord } from '../lib/strict-reviewer.ts'
import { reconcile, unit } from '../lib/book.ts'

if (!deskPath || !process.argv.includes('--one-public-testnet-checkout'))
  throw Error('Provide an isolated --desk and --one-public-testnet-checkout')
const plan = seatBatch(await bridge('checkout'))
assert.deepEqual(
  plan.invoices.map((r) => r.due),
  ['12', '12'],
)
plan.deposits[0].amount = '14'
const ids = plan.invoices.map((r) => r.id)
const states = () => bridge('states', ...ids)
const before = await states()
const wasm = await readFile('public/pigeonhole.wasm')
let record: ReviewRecord | undefined,
  canceled = false
const proof = await withReviewer(async (request) =>
  runDemo(
    wasm,
    (n, label, tx) => console.log(n, label, tx ?? ''),
    async (msg) => {
      if (msg.action !== 'close') return request(msg)
      assert.deepEqual(msg.journal.canceled, [ids[1]])
      const book = reconcile(msg.journal)
      assert.deepEqual(
        [book.total, book.release, book.retained],
        [26n * unit, 12n * unit, 14n * unit],
      )
      const bad = structuredClone(msg)
      bad.journal.canceled = [ids[0]]
      await assert.rejects(request(bad), /disagree with independent discovery/)
      console.log('Swapped cancellation refused by reviewer')
      const reply = await request(msg)
      record = reply.record
      assert.ok(
        record && verifyRecord(record) && record.digest === book.digest && record.rejections === 1,
      )
      return reply
    },
    plan,
    'USDC',
    false,
    true,
    async (vault, treasury) => {
      assert.deepEqual(await bridge('attach', vault, treasury), ['address shown', 'address shown'])
      console.log('Bound routes', ids, vault)
    },
    undefined,
    async (cart) => {
      if (!canceled) {
        assert.equal(await bridge('cancel-test', ids[1], cart.vault), 'canceled')
        canceled = true
        console.log('Canceled B in pretix before settlement')
      }
      return bridge('settlement', cart.vault, cart.treasury, ...ids)
    },
  ),
)
const id = proof.close.slice(0, 8)
const save = (type: string, data: unknown) =>
  writeFile('proof/' + type + '-' + id + '.json', JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
  })
await save('run', proof)
await writeFile('.local/adjust-' + id + '.json', JSON.stringify({ before, record }) + '\n', {
  flag: 'wx',
})
const atClose = await states()
const sync = await bridge('sync', proof.close)
const after = await states()
const repeat = await bridge('sync', proof.close)
const again = await states()
assert.deepEqual(sync, ['confirmed', 'canceled, excluded at close'])
assert.deepEqual(repeat, ['already confirmed', 'canceled, excluded at close'])
assert.deepEqual(after, again)
assert.deepEqual(
  after.map((s: { confirmations: number }) => s.confirmations),
  [1, 0],
)
await save('pretix', {
  mode: 'Synthetic pretix orders with direct testnet deposits',
  close: proof.close,
  record,
  before,
  atClose,
  after,
  again,
  sync,
  repeat,
})
console.log('Confirmed A once and excluded B twice', id)
