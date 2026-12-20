import { readFile } from 'node:fs/promises'
import { money } from '../lib/book.ts'
import { verify } from '../lib/verify.ts'

const [raw, wasm] = await Promise.all([
  readFile(process.argv[2] ?? 'proof/run-d12f95f3.json', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const proof = JSON.parse(raw)
const report = await verify(proof, wasm)
if (proof.late)
  console.log(
    'Verified separate late return of',
    proof.late.amount,
    report.code,
    'to',
    proof.late.payer,
  )
console.log(
  'Verified testnet deployment, ' + report.transfers.length + ' transfers and close via Horizon.',
)
console.log(
  'Treasury received',
  money(report.release),
  report.code + '. Returned',
  money(report.retained),
  report.code + ' at close.',
)
console.log('SHA-256', report.digest)
