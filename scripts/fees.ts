import { writeFile, readFile } from 'node:fs/promises'
import { horizon, verify } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import type { Proof } from '../lib/testnet.ts'
const raw = await readFile(process.argv[2] ?? 'proof/run-2c60bfa3.json', 'utf8')
const proof: Proof = JSON.parse(raw)
const captured = new Map<string, any>()
const book = await verify(
  proof,
  await readFile('public/pigeonhole.wasm'),
  async (id, suffix = '') => {
    const key = id + suffix
    if (!captured.has(key)) captured.set(key, await horizon(id, suffix))
    return captured.get(key)
  },
)
const groups = {
  setup: [proof.upload, proof.deploy],
  payments: proof.journal.receipts.map((r) => r.tx),
  settlement: [proof.close],
  late: proof.late ? [proof.late.deposit, proof.late.refund] : [],
}
const records = Object.entries(groups).flatMap(([stage, ids]) =>
  ids.map((hash) => {
    const doc = captured.get(hash)
    if (!/^\d+$/.test(doc.fee_charged) || !doc.successful) throw Error('Fee unavailable')
    return {
      stage,
      hash,
      ledger: doc.ledger,
      createdAt: doc.created_at,
      feeStroops: String(doc.fee_charged),
    }
  }),
)
const xlmByStage = Object.fromEntries(
  Object.keys(groups).map((stage) => [
    stage,
    money(records.filter((r) => r.stage === stage).reduce((n, r) => n + BigInt(r.feeStroops), 0n)),
  ]),
)
const result = {
  source: 'Stellar testnet Horizon fee_charged. Excludes account setup, trustlines and funding.',
  asset: book.code,
  close: proof.close,
  xlmByStage,
  records,
}
console.log(proof.close, xlmByStage)
await writeFile(
  'proof/fees-' + proof.close.slice(0, 8) + '.json',
  JSON.stringify(result, null, 2) + '\n',
)
