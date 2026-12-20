import { readFile, writeFile } from 'node:fs/promises'
import { runDemo } from '../lib/testnet.ts'

const wasm = await readFile('public/pigeonhole.wasm')
const proof = await runDemo(
  wasm,
  (step, label, tx) => console.log(step, label, tx ?? ''),
  undefined,
  process.argv.includes('--usdc') ? 'USDC' : 'XLM',
)
const out = 'proof/run-' + proof.close.slice(0, 8) + '.json'
await writeFile(out, JSON.stringify(proof, null, 2) + '\n')
console.log('Saved', out, 'for', proof.journal.vault)
