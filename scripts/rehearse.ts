import { readFile, writeFile } from 'node:fs/promises'
import { runDemo } from '../lib/testnet.ts'
import { parseBatch } from '../lib/scenario.ts'
import { exportProof } from '../lib/export.ts'
import { verify } from '../lib/verify.ts'

import { withReviewer } from './desk.ts'
const [orders, payments] = process.argv
  .slice(2)
  .filter((a) => a !== '--usdc' && a !== '--discover' && !a.startsWith('--desk='))
if (Boolean(orders) !== Boolean(payments))
  throw Error('Provide both CSV files or use the included example')
const [a, b, wasm] = await Promise.all([
  readFile(orders ?? 'examples/orders.csv', 'utf8'),
  readFile(payments ?? 'examples/payments.csv', 'utf8'),
  readFile('public/pigeonhole.wasm'),
])
const plan = parseBatch(a, b)
console.log('TESTNET ONLY. References, amounts and route IDs will appear on a public ledger.')
const proof = await withReviewer((request) =>
  runDemo(
    wasm,
    (n, title, tx) => console.log(n, title, tx ?? ''),
    request,
    plan,
    process.argv.includes('--usdc') ? 'USDC' : 'XLM',
    false,
    process.argv.includes('--discover'),
  ),
)
const out = 'proof/run-' + proof.close.slice(0, 8) + '.json'
await writeFile(out, exportProof(proof))
console.log('Saved', out)
await verify(proof, wasm)
console.log(
  'Verified both sides. Recover with npm run recover -- ' + (proof.late?.refund ?? proof.close),
)
