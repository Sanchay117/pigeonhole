import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { StrKey } from '@stellar/stellar-sdk/base'
import { capacity } from './review-pool.ts'
import { bridge } from './shop.ts'
import type { Invoice } from '../lib/book.ts'
import { deskPath } from './desk.ts'

const n = capacity()
const live = process.argv.includes('--testnet')
const test = process.argv.includes('--check')
const pin = process.argv.find((arg) => arg.startsWith('--reviewer='))?.slice(11)
if (n < 2 || (live && (test || !deskPath || !pin || !StrKey.isValidEd25519PublicKey(pin))))
  throw Error(
    'Choose --buyers=2 to 5. Testnet requires a pinned reviewer, a desk and manual checkout.',
  )
const orders: Invoice[][] = live
  ? await bridge('group', String(n))
  : Array.from({ length: n }, (_, i) =>
      [0, 1].map((j) => ({
        id: String(4101 + i * 2 + j),
        ref: 'Seat ' + (i * 2 + j + 1),
        due: '12',
      })),
    )
const children = orders.map((pair) => {
  const ids = pair.map((row) => row.id).join(',')
  return spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      'scripts/storefront.ts',
      '--atomic',
      '--pair=' + ids,
      ...(live ? ['--desk=' + deskPath, '--reviewer=' + pin] : ['--offline']),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
})
const stop = () => children.forEach((child) => child.kill())
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
try {
  const urls = await Promise.all(
    children.map(async (child, index) => {
      const lines = createInterface({ input: child.stdout })
      for await (const line of lines) {
        if (line.startsWith('http://127.0.0.1:')) {
          console.log('Buyer', index + 1, live ? 'Testnet' : 'Offline', line)
          return line
        }
      }
      throw Error('Storefront failed to start')
    }),
  )
  if (test) {
    const results = await Promise.all(
      urls.map(async (url) => {
        const check = spawn(
          process.execPath,
          ['--import', 'tsx', 'scripts/check-storefront.ts', url, '--atomic'],
          { stdio: 'inherit' },
        )
        assert.equal((await once(check, 'exit'))[0], 0)
        return (await (await fetch(url + 'action')).json()) as {
          address: string
          confirmed: string[]
          cart: { vault: string; seats: { id: string }[] }
        }
      }),
    )
    for (const ids of [
      results.map((r) => r.address),
      results.map((r) => r.cart.vault),
      results.map((r) => r.confirmed[0]),
    ]) {
      assert.ok(ids.every(Boolean))
      assert.equal(new Set(ids).size, n)
    }
    assert.deepEqual(
      results.map((r) => r.cart.seats.map((s) => s.id)),
      orders.map((pair) => pair.map((o) => o.id)),
    )
    console.log('Verified', n, 'distinct buyers, tills and cart hashes in parallel.')
  } else await Promise.all(children.map((c) => once(c, 'exit')))
} finally {
  stop()
}
