import { readFile } from 'node:fs/promises'
import { recoverAny, type Read } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'
import wallet from '../proof/pretix-578a5577.json'
import seats from '../proof/pretix-0ee32d47.json'

const restart = process.argv[2] === '--restart'
const checkout = process.argv[2] === '--checkout' || process.argv[2] === seats.close
const external = process.argv[2] === '--wallet' || process.argv[2] === wallet.close
const snapshot = external
  ? wallet.close.slice(0, 8)
  : checkout
    ? seats.close.slice(0, 8)
    : restart
      ? '8f0f3e08'
      : 'db7764f7'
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
const id = external
  ? wallet.close
  : checkout
    ? seats.close
    : restart
      ? '8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e'
      : (process.argv[2] ?? 'db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407')
const { book, late, close, reserve } = await recoverAny(id, wasm, read)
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
process.stdout.write(exportCsv(book, { close, reserve, late }))
