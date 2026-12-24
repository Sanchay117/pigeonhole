import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { verify } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { bridge } from './shop.ts'
import run from '../proof/run-578a5577.json'
import data from '../proof/pretix-578a5577.json'
import archive from '../tests/horizon-578a5577.json'

const docs: Record<string, unknown> = archive
const book = await verify(
  run,
  await readFile('public/pigeonhole.wasm'),
  async (id, suffix = '') => docs[id + suffix],
)
const { rejections } = checkSignatures(docs)
assert.equal(book.digest, data.record.digest)
console.log('Stellar testnet  /  saved envelopes')
for (const [i, { tx }] of run.journal.receipts.entries()) {
  const seat = run.journal.invoices[i]
  console.log(
    '#' + seat.id + '   ' + seat.due + ' USDC   ' + tx.slice(0, 12) + '   signature valid',
  )
}
console.log('Reviewer record    ' + rejections + ' rejection   signature valid')
console.log('Shop received      ' + money(book.release) + ' USDC       ' + run.close.slice(0, 12))
const local = process.argv.includes('--local')
const orders: typeof data.again = local
  ? await bridge('states', ...run.journal.invoices.map((s) => s.id))
  : data.again
assert.deepEqual(orders, data.after)
assert.deepEqual(data.again, data.after)
console.log('\npretix  /  ' + (local ? 'local test database' : 'recorded test orders'))
console.log('Route    Before    Import 1    Import 2    Confirmed')
for (const [i, row] of data.before.entries()) {
  const order: (typeof data.again)[number] = orders[i]
  assert.equal(row.route, order.route)
  assert.equal(row.confirmations, 0)
  assert.equal(order.confirmations, 1)
  console.log(
    '#' +
      row.route +
      '       ' +
      row.status +
      '   ' +
      data.after[i].status +
      '        ' +
      order.status +
      '        ' +
      order.confirmations +
      ' payment',
  )
}
