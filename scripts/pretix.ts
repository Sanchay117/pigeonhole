import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { runDemo } from '../lib/testnet.ts'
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
const proof = await withReviewer((request) =>
  runDemo(
    wasm,
    (n, label, tx) => console.log(n, label, tx ?? ''),
    request,
    { invoices, deposits },
    'USDC',
    false,
    true,
    async (vault, treasury) => {
      const status = await bridge('attach', vault, treasury)
      assert.deepEqual(status, ['address shown', 'address shown'])
      console.log('Checkout confirmed both W addresses in pretix', vault)
    },
  ),
)
const id = proof.close.slice(0, 8)
await writeFile('proof/run-' + id + '.json', JSON.stringify(proof, null, 2) + '\n')
const canceled = await bridge('cancel-test', invoices[1].id, proof.journal.vault)
const sync = await bridge('sync', proof.close)
const repeat = await bridge('sync', proof.close)
assert.deepEqual(sync, ['confirmed', 'canceled, hold for review'])
assert.deepEqual(repeat, ['already confirmed', 'canceled, hold for review'])
const evidence = {
  mode: 'Local pretix test shop, two synthetic checkouts',
  close: proof.close,
  canceled,
  sync,
  repeat,
}
console.log(evidence)
await writeFile('proof/pretix-' + id + '.json', JSON.stringify(evidence, null, 2) + '\n')
