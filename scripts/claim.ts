import { readFile } from 'node:fs/promises'
import { prepareClaim } from '../lib/testnet.ts'
import { money } from '../lib/book.ts'
import { withReviewer, deskPath } from './desk.ts'

const [close, deposit] = process.argv.slice(2).filter((a) => !a.startsWith('--desk='))
if (!deskPath || ![close, deposit].every((s) => /^[a-f0-9]{64}$/.test(s)))
  throw Error('Use npm run --silent claim -- CLOSE_HASH DEPOSIT_HASH --desk=SOCKET')
const wasm = await readFile('public/pigeonhole.wasm')
const { envelope, credit, book } = await withReviewer((request) =>
  prepareClaim(close, deposit, wasm, request),
)
console.error('TESTNET ONLY. Return', money(credit.amount), book.code, 'to', credit.from)
console.error(
  'Reviewer approved. Inspect, sign as that payer and submit before',
  new Date(Number(envelope.timeBounds?.maxTime) * 1000).toISOString(),
)
console.log(envelope.toXDR())
