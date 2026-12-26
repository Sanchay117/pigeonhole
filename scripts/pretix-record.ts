import { readFile } from 'node:fs/promises'
import { watcher } from '../lib/discovery.ts'
import { recoverAny } from '../lib/verify.ts'
import { usdc } from '../lib/assets.ts'

const [action, hash] = process.argv.slice(2)
async function read() {
  if (action === 'attach') {
    const r = await watcher(hash)()
    if (r.closed || r.book.transfers.length) throw Error('Expected a new empty till')
    return { ...r, close: undefined, cancellation: undefined }
  }
  if (action !== 'sync') throw Error('Expected attach or sync')
  return recoverAny(hash, await readFile('public/pigeonhole.wasm'))
}
const { book, journal, close, cancellation } = await read()
if (book.asset !== usdc) throw Error('Expected a test USDC till')
const rows = book.rows.map(({ ref, id, due, address, state }) => ({ ref, id, due, address, state }))
console.log(
  JSON.stringify({ rows, close, cancellation, vault: journal.vault, treasury: journal.treasury }),
)
