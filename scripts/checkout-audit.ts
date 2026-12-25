import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { recordings } from '../lib/recordings.ts'
import { verify, horizon } from '../lib/verify.ts'
import { money } from '../lib/book.ts'
import { checkoutCost } from '../lib/checkout-cost.ts'
import { network, dollar } from '../lib/assets.ts'
import { Transaction } from '@stellar/stellar-sdk/base'
import { hex } from '../lib/protocol.ts'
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
  const timing = checkoutCost(run)
  if (live) {
    const history = await Promise.all(
      timing.events.map(async (e) => {
        const doc = docs[e.hash] ?? (await horizon(e.hash))
        const { hash, ledger, created_at, fee_charged, successful, envelope_xdr } = doc
        assert.deepEqual({ hash, ledger, created_at, fee_charged }, e)
        assert.equal(successful, true)
        const tx = new Transaction(envelope_xdr, network)
        assert.equal(hex(tx.hash()), hash)
        return tx
      }),
    )
    const { treasury } = run.journal
    for (const [i, recipient] of [treasury, run.payer, run.reviewer].entries()) {
      const tx = history[i]
      if (i > 0) assert.equal(tx.source, treasury)
      assert.equal(tx.operations.length, 1)
      const op = tx.operations[0]
      assert.ok(op.type === 'createAccount' && op.destination === recipient)
    }
    assert.equal(history[3].source, run.payer)
    assert.equal(history[3].operations.length, 1)
    assert.equal(history[4].source, treasury)
    assert.equal(history[4].operations.length, 2)
    for (const tx of history.slice(3, 5)) {
      const op = tx.operations[0]
      assert.ok(
        op.type === 'changeTrust' && 'equals' in op.line && dollar.equals(op.line as typeof dollar),
      )
    }
    const fund = history[4].operations[1]
    assert.ok(
      fund.type === 'pathPaymentStrictReceive' &&
        fund.destination === run.payer &&
        dollar.equals(fund.destAsset) &&
        fund.destAmount === '24.0000000',
    )
  }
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
  console.log(
    'First funding to close · ' +
      timing.total +
      ' s · ' +
      timing.fees +
      ' XLM in testnet fees across ' +
      timing.events.length +
      ' transactions',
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
