import { readFile } from 'node:fs/promises'
import { recoverAny, type Read } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'

const [raw, wasm] = await Promise.all([
  readFile('tests/horizon-fdb78ba4.json', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const records = JSON.parse(raw)
const read: Read = async (id, suffix = '') => {
  const entry = records[id + suffix]
  if (!entry) throw Error('No captured response for ' + id + suffix)
  return entry
}
const id = process.argv[2] ?? 'fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25'
const { book, late } = await recoverAny(id, wasm, read)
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
process.stdout.write(exportCsv(book, true, late))
