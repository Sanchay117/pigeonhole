import { readFile } from 'node:fs/promises'
import { recoverAny, type Read } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'

const restart = process.argv[2] === '--restart'
const [raw, wasm] = await Promise.all([
  readFile(restart ? 'tests/horizon-8f0f3e08.json' : 'tests/horizon-db7764f7.json', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const records = JSON.parse(raw)
const read: Read = async (id, suffix = '') => {
  const entry = records[id + suffix]
  if (!entry) throw Error('No captured response for ' + id + suffix)
  return entry
}
const id = restart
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
