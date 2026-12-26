import { readFile } from 'node:fs/promises'
import { recoverAny } from '../lib/verify.ts'
import { exportCsv } from '../lib/export.ts'
import { money } from '../lib/book.ts'

const id = process.argv[2]
if (!id) throw Error('Provide a Pigeonhole close or refund hash')
const { book, journal, index, late, reserve, close, cancellation } = await recoverAny(
  id,
  await readFile('public/pigeonhole.wasm'),
)
console.error('Recovered from Stellar testnet Horizon. No saved journal required.')
console.error(
  'Contract',
  journal.vault,
  '\nTreasury',
  journal.treasury,
  '\nReviewer',
  index.reviewer,
)
console.error(
  'Received',
  money(book.total + reserve),
  book.code + '. Released',
  money(book.release),
  book.code + '. Returned',
  money(book.retained),
  book.code + '.',
)
if (cancellation)
  console.error('Merchant refund', cancellation.route, cancellation.amount, cancellation.payer)
if (reserve) console.error('Reserved at close', money(reserve), book.code)
if (late)
  console.error(
    late.held ? 'Reserve return' : 'Late return',
    late.amount,
    book.code,
    'to',
    late.payer,
    'from',
    late.deposit,
  )
console.error('SHA-256', book.digest)
process.stdout.write(exportCsv(book, { close, reserve, late, cancellation }))
