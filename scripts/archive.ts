import { readFile } from 'node:fs/promises'
import { archiveLookup, type Proof } from '../lib/testnet.ts'
import { reconcile } from '../lib/book.ts'

const p: Proof = JSON.parse(await readFile(process.argv[2] ?? 'proof/run-358ed8bd.json', 'utf8'))
const receipts = await Promise.all(p.journal.receipts.map(({ tx }) => archiveLookup(tx)))
const book = reconcile({ ...p.journal, receipts })
if (book.digest !== p.digest) throw Error('Historical envelope replay differs from RPC journal')
console.log('Reconstructed every route from archived testnet envelopes:', book.digest)
