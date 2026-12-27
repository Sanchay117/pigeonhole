import { readFile, writeFile } from 'node:fs/promises'
import { bridge, checkImports } from './shop.ts'
import { withWallet } from './cli-wallet.ts'
import { deskPath } from './desk.ts'
import { verifyRecord, type ReviewRecord } from '../lib/strict-reviewer.ts'
import type { RequestReview } from '../lib/reviewer.ts'
import type { TestWallet } from '../lib/wallet.ts'
import assert from 'node:assert/strict'
import { runCheckout, runDemo, type Report } from '../lib/testnet.ts'
import type { Cart, Draft } from '../lib/checkout.ts'
import { withReviewer } from './desk.ts'
import type { Invoice } from '../lib/book.ts'

const external = process.argv.includes('--wallet')
if (external && (!deskPath || !process.argv.includes('--checkout')))
  throw Error('Supply --checkout and --desk from a separate --strict reviewer')
const invoices: Invoice[] = await bridge('checkout')
assert.equal(invoices.length, 2)
const deposits = invoices.map((o) => ({ buyer: 'workshop', id: o.id, amount: o.due }))
const wasm = await readFile('public/pigeonhole.wasm')
const guarded = process.argv.includes('--checkout')
const log: Report = (n, label, tx) => console.log(n, label, tx ?? '')
const attach = async (vault: string, treasury: string) => {
  const status = await bridge('attach', vault, treasury)
  assert.deepEqual(status, ['address shown', 'address shown'])
  console.log('Checkout confirmed both W addresses in pretix', vault)
}
const drafts = (cart: Cart): Promise<Draft[]> =>
  bridge('drafts', cart.vault, cart.treasury, ...cart.seats.map((s) => s.id))
const states = async () => bridge('states', ...invoices.map((s) => s.id))
const before = external ? await states() : undefined
let record: ReviewRecord | undefined
const run = (wallet?: TestWallet) =>
  withReviewer(async (request) => {
    if (external && !(await request({ action: 'identify' })).strict)
      throw Error('Start a separate --strict reviewer')
    const audit: RequestReview = async (message) => {
      if (message.action !== 'close') return request(message)
      if (message.journal.receipts.length >= 2) {
        const bad = structuredClone(message)
        const [a, b] = bad.journal.receipts
        ;[a.tx, b.tx] = [b.tx, a.tx]
        await assert.rejects(request(bad), /Proposed receipts disagree with independent discovery/)
        console.log('Reviewer refused swapped receipts')
      } else if (process.argv.includes('--atomic')) {
        const bad = structuredClone(message)
        bad.journal.receipts[0].events.reverse()
        await assert.rejects(request(bad), /Proposed receipts disagree with independent discovery/)
        console.log('Reviewer refused swapped cart events')
      }
      const reply = await request(message)
      record = reply.record
      if (
        !record ||
        !verifyRecord(record) ||
        record.reviewer !== reply.reviewer ||
        record.vault !== message.journal.vault ||
        ((message.journal.receipts.length >= 2 || process.argv.includes('--atomic')) &&
          !record.rejections)
      )
        throw Error('Missing signed reviewer record')
      console.log('Reviewer approved corrected book', record.digest)
      return reply
    }
    return guarded
      ? runCheckout(
          wasm,
          log,
          external ? audit : request,
          invoices,
          'USDC',
          {
            atomic: process.argv.includes('--atomic'),
            review: async (cart) => {
              await attach(cart.vault, cart.treasury)
              return drafts(cart)
            },
            recheck: drafts,
            settle: external
              ? (cart) =>
                  bridge('settlement', cart.vault, cart.treasury, ...cart.seats.map((s) => s.id))
              : undefined,
          },
          wallet,
        )
      : runDemo(wasm, log, request, { invoices, deposits }, 'USDC', false, true, attach)
  })
const proof = external ? await withWallet(run) : await run()
const id = proof.close.slice(0, 8)
await writeFile('proof/run-' + id + '.json', JSON.stringify(proof, null, 2) + '\n')
const canceled = guarded
  ? undefined
  : await bridge('cancel-test', invoices[1].id, proof.journal.vault)
const sync = await bridge('sync', proof.close)
const after = external ? await states() : undefined
const repeat = await bridge('sync', proof.close)
if (!external) {
  assert.deepEqual(sync, ['confirmed', guarded ? 'confirmed' : 'canceled, hold for review'])
  assert.deepEqual(repeat, [
    'already confirmed',
    guarded ? 'already confirmed' : 'canceled, hold for review',
  ])
}
const again = external ? await states() : undefined
if (external) {
  assert.equal(record?.digest, proof.digest)
  assert.deepEqual(
    before.map((s: { status: string }) => s.status),
    ['pending', 'pending'],
  )
  checkImports(proof.journal, after, again, sync, repeat)
}
const evidence = {
  ...(external ? { wallet: 'Stellar CLI', record, before, after, again } : {}),
  mode: guarded
    ? 'Local pretix test shop, two seats in one checked cart'
    : 'Local pretix test shop, two synthetic checkouts',
  close: proof.close,
  canceled,
  sync,
  repeat,
}
console.log(evidence)
await writeFile('proof/pretix-' + id + '.json', JSON.stringify(evidence, null, 2) + '\n')
