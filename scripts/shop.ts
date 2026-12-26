import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export async function bridge(...args: string[]) {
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

import assert from 'node:assert/strict'
import { reconcile, type Journal } from '../lib/book.ts'

// Match imports to the recovered route, including cancellations between payout
// and import. A deposit or a wallet signature alone never grants admission.
export function checkImports(
  journal: Journal,
  after: { route: string; status: string; confirmations: number }[],
  again: unknown,
  sync: string[],
  repeat: string[],
) {
  assert.deepEqual(after, again)
  const book = reconcile(journal)
  const decisions = journal.invoices.map(({ id }, i) => {
    const r = book.rows.find((r) => r.id === id)!
    assert.equal(after[i].route, id)
    if (after[i].status === 'canceled')
      return r.state === 'Canceled' ? 'canceled, excluded at close' : 'canceled, hold for review'
    if (r.state === 'Matched') {
      assert.equal(after[i].status, 'paid')
      return 'confirmed'
    }
    return 'hold for review'
  })
  assert.deepEqual(sync, decisions)
  assert.deepEqual(
    repeat,
    decisions.map((v) => (v === 'confirmed' ? 'already confirmed' : v)),
  )
  assert.deepEqual(
    after.map((s) => s.confirmations),
    decisions.map((v) => Number(v === 'confirmed')),
  )
  return { decisions, book }
}
