import { readFile } from 'node:fs/promises'
import { withReviewer, deskPath } from './desk.ts'
import { freshLate } from '../lib/testnet.ts'
import { recoverAny } from '../lib/verify.ts'

const close = process.argv[2]
if (!deskPath || !/^[a-f0-9]{64}$/.test(close))
  throw Error('Use npm run late -- CLOSE_HASH --desk=SOCKET')
const wasm = await readFile('public/pigeonhole.wasm')
const late = await withReviewer((request) =>
  freshLate(close, wasm, request, (tx) => console.log('Testnet payment', tx)),
)
console.log('Refund hash', late.refund)
const result = await recoverAny(late.refund, wasm)
console.log('Verified', result.late?.amount, result.book.code, 'back to', result.late?.payer)
