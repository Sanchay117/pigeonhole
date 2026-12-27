import { readFile } from 'node:fs/promises'
import { recoverAny, type Read } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'
import { browserCheckout, cliCheckout, varialCheckout } from '../lib/recordings.ts'
import merchant from '../proof/merchant-05822e22.json'
import adjusted from '../proof/pretix-68af9ae6.json'
import seats from '../proof/pretix-0ee32d47.json'

import { atomicClose } from '../lib/atomic-proof.ts'
const examples = [
  { flag: '--atomic', hash: atomicClose },
  { flag: '--merchant', hash: merchant.refund },
  { flag: '--restored', hash: merchant.close },
  { flag: '--adjust', hash: adjusted.close },
  { flag: '--varial', hash: varialCheckout.proof.close },
  { flag: '--browser', hash: browserCheckout.proof.close },
  { flag: '--wallet', hash: cliCheckout.proof.close },
  { flag: '--checkout', hash: seats.close },
  { flag: '--restart', hash: '8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e' },
  { flag: '--workshop', hash: 'db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407' },
]
const arg = process.argv[2] ?? '--workshop'
const example = examples.find((e) => arg === e.flag || arg === e.hash)
const id = example?.hash ?? arg
const snapshot =
  id === merchant.refund
    ? merchant.close.slice(0, 8)
    : (example ?? examples.at(-1)!).hash.slice(0, 8)
const [raw, wasm] = await Promise.all([
  readFile('tests/horizon-' + snapshot + '.json', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const records = JSON.parse(raw)
const read: Read = async (id, suffix = '') => {
  const entry = records[id + suffix]
  if (!entry) throw Error('No captured response for ' + id + suffix)
  return entry
}
const { book, late, close, reserve, cancellation } = await recoverAny(id, wasm, read)
if (cancellation)
  console.error(
    'Merchant refund',
    cancellation.amount,
    'to',
    cancellation.payer,
    'for route',
    cancellation.route,
  )
if (late) console.error('Late return to', late.payer, 'from', late.deposit)
console.error('Offline replay from captured Horizon responses. No live check.')
console.error(
  'Paid',
  money(book.release),
  'returned at close',
  money(book.retained),
  'late return',
  late?.amount ?? 'outside this receipt',
  book.code,
)
process.stdout.write(exportCsv(book, { close, reserve, late, cancellation }))
