import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { runCheckout, runDemo, type Report } from '../lib/testnet.ts'
import type { Cart, Draft } from '../lib/checkout.ts'
import { withReviewer } from './desk.ts'
import type { Invoice } from '../lib/book.ts'

async function bridge(...args: string[]) {
  const { stdout } = await promisify(execFile)(
    '.local/pretix-env/bin/python',
    ['integration/bridge.py', ...args],
    {
      timeout: 120000,
      env: {
        ...process.env,
        DYLD_FALLBACK_LIBRARY_PATH: process.env.DYLD_FALLBACK_LIBRARY_PATH ?? '/opt/homebrew/lib',
      },
    },
  )
  return JSON.parse(stdout)
}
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
const proof = await withReviewer((request) =>
  guarded
    ? runCheckout(wasm, log, request, invoices, 'USDC', {
        review: async (cart) => {
          await attach(cart.vault, cart.treasury)
          return drafts(cart)
        },
        recheck: drafts,
      })
    : runDemo(wasm, log, request, { invoices, deposits }, 'USDC', false, true, attach),
)
const id = proof.close.slice(0, 8)
await writeFile('proof/run-' + id + '.json', JSON.stringify(proof, null, 2) + '\n')
const canceled = guarded
  ? undefined
  : await bridge('cancel-test', invoices[1].id, proof.journal.vault)
const sync = await bridge('sync', proof.close)
const repeat = await bridge('sync', proof.close)
assert.deepEqual(sync, ['confirmed', guarded ? 'confirmed' : 'canceled, hold for review'])
assert.deepEqual(repeat, [
  'already confirmed',
  guarded ? 'already confirmed' : 'canceled, hold for review',
])
const evidence = {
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
