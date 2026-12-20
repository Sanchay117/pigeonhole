import { readFile } from 'node:fs/promises'
import { money } from '../lib/book.ts'
import { verify } from '../lib/verify.ts'

const [raw, wasm] = await Promise.all([
  readFile(process.argv[2] ?? 'proof/run-358ed8bd.json', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const report = await verify(JSON.parse(raw), wasm)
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
