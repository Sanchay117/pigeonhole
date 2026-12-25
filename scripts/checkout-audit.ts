import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { recordings } from '../lib/recordings.ts'
import { verify, horizon } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { bridge } from './shop.ts'

const live = process.argv.includes('--live')
const local = process.argv.includes('--local')
const wasm = await readFile('public/pigeonhole.wasm')
for (const { proof: run, shop: data, archive } of recordings) {
  const docs: Record<string, unknown> = live ? {} : (await archive()).default
  const book = await verify(run, wasm, async (id, suffix = '') => {
    const key = id + suffix
    if (live && !docs[key]) docs[key] = await horizon(id, suffix)
    if (!docs[key]) throw Error('Missing response for ' + key)
    return docs[key]
  })
  const { rejections } = checkSignatures(docs, data)
  assert.equal(book.digest, data.record.digest)
  assert.equal(rejections, 1)
  assert.equal(book.release, 240000000n)
  assert.equal(book.retained, 0n)
  assert.equal(run.journal.receipts.length, 2)
  assert.equal(run.journal.invoices.length, 2)
  if ('confirmed' in data) {
    assert.deepEqual(
      data.confirmed,
      run.journal.receipts.map((r) => r.tx),
    )
    assert.equal(data.reloadsAfterSeatA, 1)
  }
  console.log(
    '\n' +
      data.wallet +
      ' / ' +
      (live ? 'live Stellar testnet Horizon' : 'saved Stellar testnet envelopes'),
  )
  for (const [i, { tx }] of run.journal.receipts.entries()) {
    const seat = run.journal.invoices[i]
    console.log(
      '#' + seat.id + '   ' + seat.due + ' USDC   ' + tx.slice(0, 12) + '   buyer signature valid',
    )
  }
  console.log('Reviewer record    ' + rejections + ' rejection   signature valid')
  console.log('Shop received      ' + money(book.release) + ' USDC       ' + run.close)
  assert.deepEqual(data.sync, ['confirmed', 'confirmed'])
  assert.deepEqual(data.repeat, ['already confirmed', 'already confirmed'])
  assert.deepEqual(data.after, data.again)
  const ids = run.journal.invoices.map((s) => s.id)
  assert.deepEqual(
    data.before.map((r) => r.route),
    ids,
  )
  assert.deepEqual(
    data.after.map((r) => r.route),
    ids,
  )
  if (local) {
    const bindings = await bridge('bindings', ...ids)
    assert.equal(bindings.length, ids.length)
    for (const binding of bindings) {
      const row = book.rows.find((r) => r.id === binding.route)
      assert.ok(row)
      assert.equal(binding.ref, row.ref)
      assert.equal(binding.close, run.close)
      assert.equal(binding.address, row.address)
      assert.equal(binding.treasury, run.journal.treasury)
    }
    assert.deepEqual(await bridge('states', ...ids), data.again)
  }
  console.log('pretix / ' + (local ? 'local test database checked' : 'recorded test orders'))
  if ('reloadsAfterSeatA' in data)
    console.log('Browser reloads after A    ' + data.reloadsAfterSeatA + ' (shop log)')
  console.log('Route    Before    Import 1    Import 2    Confirmed')
  for (const [i, row] of data.before.entries()) {
    const after = data.after[i]
    assert.equal(row.status, 'pending')
    assert.equal(row.confirmations, 0)
    assert.equal(after.status, 'paid')
    assert.equal(after.payment, 'confirmed')
    assert.equal(after.confirmations, 1)
    console.log(
      '#' +
        row.route +
        '       ' +
        row.status +
        '   ' +
        after.status +
        '        ' +
        data.again[i].status +
        '        ' +
        after.confirmations +
        ' payment',
    )
  }
}
