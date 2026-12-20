import { readFile, writeFile } from 'node:fs/promises'
import { runDemo } from '../lib/testnet.ts'

import { withReviewer } from './desk.ts'
const wasm = await readFile('public/pigeonhole.wasm')
const proof = await withReviewer((request) =>
  runDemo(
    wasm,
    (step, label, tx) => console.log(step, label, tx ?? ''),
    request,
    undefined,
    process.argv.includes('--usdc') ? 'USDC' : 'XLM',
    process.argv.includes('--unexpected'),
  ),
)
const out = 'proof/run-' + proof.close.slice(0, 8) + '.json'
await writeFile(out, JSON.stringify(proof, null, 2) + '\n')
console.log('Saved', out, 'for', proof.journal.vault)
