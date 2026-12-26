// Recover the local side of a completed transaction after an interruption.
// There is intentionally no signer, transaction builder or submission path.
import { readFile } from 'node:fs/promises'
import type { State } from './checkpoint.ts'
import { recoverAny } from '../lib/verify.ts'
import { bridge } from './shop.ts'

const [session] = process.argv.slice(2)
if (!session || !/^[a-zA-Z0-9_-]{1,32}$/.test(session))
  throw Error('Expected the original merchant session name')
const state: State = JSON.parse(await readFile('.local/shops/' + session + '/state.json', 'utf8'))
const { closing, refund, open } = state
if (state.offline || !open || !closing || state.checkpoint.pending)
  throw Error('No completed checkout to reconcile')
const { journal, index, close, cancellation } = await recoverAny(
  refund ?? closing,
  await readFile('public/pigeonhole.wasm'),
)
if (
  close !== closing ||
  cancellation?.refund !== refund ||
  journal.vault !== open.vault ||
  journal.treasury !== open.treasury ||
  index.reviewer !== open.reviewer ||
  index.deploy !== open.deploy ||
  index.upload !== open.upload ||
  !state.checkpoint.confirmed.length ||
  !state.checkpoint.confirmed.every((id) => journal.receipts.some((r) => r.tx === id))
)
  throw Error('Settlement differs from the saved checkout. No import.')
console.log('Reconciled close', close, await bridge('sync', close))
if (cancellation)
  console.log(
    'Reconciled merchant refund',
    refund,
    await bridge('refund-sync', cancellation.refund),
  )
console.log('Imported from verified receipts. No transaction submitted.')
