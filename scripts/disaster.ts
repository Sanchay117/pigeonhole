import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import { rebuild, joinOrders } from '../lib/disaster.ts'
import { bridge } from './shop.ts'
import { horizon } from '../lib/verify.ts'
import records from '../tests/horizon-689a9409.json'
const docs: Record<string, unknown> = records
const live = process.argv.includes('--live')
const shop = process.argv.includes('--shop')
const db = new DatabaseSync(':memory:')
db.exec('CREATE TABLE ledger(hash TEXT PRIMARY KEY, body TEXT NOT NULL)')
const count = () => Number(db.prepare('SELECT count(*) AS n FROM ledger').get()!.n)
const before = count()
assert.equal(before, 0)
const wasm = await readFile('public/pigeonhole.wasm')
const recover = () => rebuild(wasm, live ? horizon : async (id, s = '') => docs[id + s])
async function restore() {
  const result = await recover()
  db.exec('BEGIN')
  try {
    for (const e of result.entries) {
      db.prepare('INSERT INTO ledger VALUES(?,?) ON CONFLICT(hash) DO NOTHING').run(
        e.key,
        JSON.stringify(e),
      )
      assert.equal(
        db.prepare('SELECT body FROM ledger WHERE hash=?').get(e.key)?.body,
        JSON.stringify(e),
      )
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return result
}
const recovery = await restore()
const after = count()
assert.equal(after, recovery.entries.length)
const bindings = shop
  ? await bridge('bindings', ...recovery.book.rows.map((r) => r.id))
  : JSON.parse(await readFile('proof/disaster.json', 'utf8')).bindings
const decisions = joinOrders(recovery, bindings)
assert.deepEqual(
  decisions.map((r) => r.confirmed),
  [true, false],
)
const second = await restore()
assert.equal(recovery.csv, second.csv)
const repeat = count()
assert.equal(repeat, after)
db.close()
console.log(
  JSON.stringify(
    {
      source: live ? 'Live testnet Horizon' : 'Saved Horizon responses',
      shop: shop ? 'Local test pretix database, read only' : 'Saved test order bindings',
      before,
      after,
      repeat,
      digest: recovery.book.digest,
      close: recovery.close,
      bindings,
      decisions,
    },
    null,
    2,
  ),
)
