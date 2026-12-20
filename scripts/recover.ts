import { readFile } from 'node:fs/promises'
import { recover } from '../lib/verify.ts'
import { exportCsv } from '../lib/export.ts'
import { money } from '../lib/book.ts'

const id = process.argv[2]
if (!id) throw Error('Provide a Pigeonhole close transaction hash')
const { book, journal, index } = await recover(id, await readFile('public/pigeonhole.wasm'))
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
  money(book.total),
  book.code + '. Released',
  money(book.release),
  book.code + '. Returned',
  money(book.retained),
  book.code + '.',
)
console.error('SHA-256', book.digest)
process.stdout.write(exportCsv(book, true))
