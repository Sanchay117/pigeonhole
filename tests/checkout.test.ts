import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { Account, Networks, Transaction, TransactionBuilder } from '@stellar/stellar-sdk/base'
import { network, xlm } from '../lib/assets.ts'
import { destination } from '../lib/book.ts'
import {
  checkEnvelope,
  checkout,
  checkProgress,
  exactPayments,
  paymentIssues,
  paySeats,
  preparePayments,
  seatBatch,
} from '../lib/checkout.ts'
import { verify } from '../lib/verify.ts'
import p from '../proof/run-689a9409.json'
import records from './horizon-689a9409.json'
import live from '../proof/run-0ee32d47.json'
import imported from '../proof/pretix-0ee32d47.json'
import history from './horizon-0ee32d47.json'

test('guarded testnet checkout matches two deposits, one close and two pretix imports', async () => {
  const docs: Record<string, any> = history
  const book = await verify(
    live,
    await readFile('public/pigeonhole.wasm'),
    async (id, suffix = '') => docs[id + suffix],
  )
  assert.equal(live.close, imported.close)
  assert.deepEqual(imported.sync, ['confirmed', 'confirmed'])
  assert.deepEqual(imported.repeat, ['already confirmed', 'already confirmed'])
  const journal = live.journal
  const selected = checkout(
    journal.invoices,
    journal.vault,
    journal.treasury,
    journal.asset,
    live.payer,
  )
  assert.equal(selected.code, 'USDC')
  assert.equal(book.release, 240000000n)
  assert.equal(book.retained, 0n)
  assert.deepEqual(
    book.rows.map((r) => [r.due, r.state, r.entries.length]),
    [
      ['12', 'Matched', 1],
      ['12', 'Matched', 1],
    ],
  )
  const confirmed: string[] = []
  for (const [index, receipt] of journal.receipts.entries()) {
    checkProgress(
      selected,
      { closed: false, journal: { ...journal, receipts: journal.receipts.slice(0, index) } },
      confirmed,
    )
    checkEnvelope(selected, index, new Transaction(docs[receipt.tx].envelope_xdr, network))
    confirmed.push(receipt.tx)
  }
  checkProgress(selected, { closed: false, journal }, confirmed)
})

const j = p.journal
const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, p.payer)
const captured: Record<string, any> = records
const payments = j.receipts.map((r) => new Transaction(captured[r.tx].envelope_xdr, network))
const ids = j.receipts.map((r) => r.tx)
test('real two-seat pretix transfers pass individually, swapping their envelopes fails', async () => {
  const book = await verify(
    p,
    await readFile('public/pigeonhole.wasm'),
    async (hash, suffix = '') => captured[hash + suffix],
  )
  assert.equal(cart.total, '24')
  assert.deepEqual(
    book.rows.map((r) => r.state),
    ['Matched', 'Matched'],
  )
  for (const [i, tx] of payments.entries()) {
    checkEnvelope(cart, i, tx)
    assert.throws(() => checkEnvelope(cart, 1 - i, tx), /differs/)
    assert.throws(() => checkEnvelope({ ...cart, asset: xlm }, i, tx), /differs/)
    assert.throws(() => checkEnvelope({ ...cart, payer: p.reviewer }, i, tx), /differs/)
    assert.throws(
      () => checkEnvelope(cart, i, new Transaction(tx.toXDR(), Networks.PUBLIC)),
      /network/,
    )
  }
})
test('the entire cart fails before building any payment, including a wrong second seat', () => {
  const drafts = exactPayments(cart)
  assert.equal(preparePayments(cart, drafts).length, 2)
  for (const address of [
    j.vault,
    '',
    drafts[0].address,
    destination(j.vault, '7'),
    destination(xlm, '4'),
    drafts[1].address + ' ',
  ]) {
    const rows = [drafts[0], { ...drafts[1], address }]
    assert.ok(paymentIssues(cart, rows)[1])
    assert.throws(() => preparePayments(cart, rows), /Payment 2 blocked/)
  }
  for (const amount of [
    '24',
    '0',
    '-1',
    '12.0000001',
    '11.9999999',
    '12.00000000',
    '12e0',
    'NaN',
    '12 ',
  ]) {
    assert.throws(() => preparePayments(cart, [{ ...drafts[0], amount }, drafts[1]]), /exactly/)
  }
  assert.throws(() => preparePayments(cart, [{ ...drafts[0], amount: '24' }]), /one transfer/)
  assert.throws(() => preparePayments(cart, [drafts[0], drafts[0]]), /Order changed/)
  assert.throws(() => preparePayments(cart, drafts.toReversed()), /Order changed/)
  assert.equal(preparePayments(cart, [{ ...drafts[0], amount: '12.0000000' }, drafts[1]]).length, 2)
})
test('selections freeze before wallet review and deposits stay within the buyer budget', () => {
  const list = structuredClone(j.invoices)
  list[0].due = '0.0000001'
  list[1].due = '89.9999999'
  const c = checkout(list, j.vault, j.treasury, xlm, p.payer)
  list[1].due = '90'
  assert.equal(c.total, '90')
  assert.equal(c.seats[1].due, '89.9999999')
  assert.throws(() => seatBatch(list), /90/)
  assert.throws(() => seatBatch([list[0], list[0]]), /duplicate/)
  assert.throws(() => seatBatch([]), /2 to 20/)
  assert.throws(() => seatBatch(Array(21).fill(list[0])), /2 to 20/)
  assert.throws(() => checkout(j.invoices, j.vault, j.treasury, xlm, j.treasury))
  assert.deepEqual(
    seatBatch(j.invoices).deposits.map((d) => d.amount),
    ['12', '12'],
  )
})
test('closed, changed, paid, duplicate and incomplete till observations stop checkout', () => {
  const at = (n: number) => ({ journal: { ...j, receipts: j.receipts.slice(0, n) }, closed: false })
  for (let i = 0; i <= 2; i++) checkProgress(cart, at(i), ids.slice(0, i))
  assert.throws(() => checkProgress(cart, { ...at(0), closed: true }, []), /closed/)
  for (const patch of [
    { treasury: p.reviewer },
    { vault: xlm },
    { asset: xlm },
    { invoices: j.invoices.slice(1) },
  ]) {
    assert.throws(
      () => checkProgress(cart, { ...at(0), journal: { ...at(0).journal, ...patch } }, []),
      /changed/,
    )
  }
  assert.throws(() => checkProgress(cart, at(1), []), /activity/)
  assert.throws(() => checkProgress(cart, at(1), ids), /activity/)
  assert.throws(() => checkProgress(cart, at(2), ids.toReversed()), /differs/)
  assert.throws(() => checkProgress(cart, at(2), [ids[0], ids[0]]), /activity/)
  assert.throws(() => checkProgress({ ...cart, payer: p.reviewer }, at(2), ids), /differs/)
})
test('a bare transfer without RPC authorization or a second operation cannot be signed', () => {
  const ops = preparePayments(cart, exactPayments(cart))
  const build = (n: number) => {
    const b = new TransactionBuilder(new Account(p.payer, '10'), {
      fee: '1000',
      networkPassphrase: network,
    })
    for (const op of ops.slice(0, n)) b.addOperation(op)
    return b.setTimeout(100).build()
  }
  assert.throws(() => checkEnvelope(cart, 0, build(1)), /authorization/)
  assert.throws(() => checkEnvelope(cart, 0, build(2)), /differs/)
})

function replay() {
  const sent: string[] = []
  let prepared = 0
  return {
    sent,
    io: {
      review: async () => exactPayments(cart),
      read: async (hashes: string[]) => ({
        closed: false,
        journal: { ...j, receipts: j.receipts.slice(0, hashes.length) },
      }),
      prepare: async () => {
        const tx = new Transaction(payments[prepared++].toXDR(), network)
        tx.signatures.splice(0)
        return tx
      },
      send: async (_tx: Transaction, index: number) => {
        sent.push(ids[index])
        return ids[index]
      },
    },
  }
}
test('rehearse the full checkout with captured transfers, no keys or network', async () => {
  const { io, sent } = replay()
  assert.deepEqual(await paySeats(cart, io), ids)
  assert.deepEqual(sent, ids)
})
test('a bad second draft prevents the first send, a canceled second order stops a partial checkout', async () => {
  const { io, sent } = replay()
  await assert.rejects(
    paySeats(cart, { ...io, review: async () => exactPayments(cart).toReversed() }),
    /blocked/,
  )
  assert.deepEqual(sent, [])
  await assert.rejects(
    paySeats(cart, {
      ...io,
      recheck: async (_c, i) => {
        if (i === 1) throw Error('Canceled')
        return exactPayments(cart)
      },
    }),
    /Canceled/,
  )
  assert.deepEqual(sent, [ids[0]])
})
test('an interrupted send never retries and an unexpected transaction ID stops the next seat', async () => {
  for (const interrupted of [true, false]) {
    const { io, sent } = replay()
    await assert.rejects(
      paySeats(cart, {
        ...io,
        send: async (tx, i) => {
          await io.send(tx, i)
          if (interrupted) throw Error('Timeout')
          return ids[1]
        },
      }),
      /Timeout|ID changed/,
    )
    assert.deepEqual(sent, [ids[0]])
  }
})

test('after reload, confirm A from discovery and sign only B, including lost A acknowledgement', async () => {
  for (const saved of [{ confirmed: ids.slice(0, 1) }, { confirmed: [], pending: ids[0] }]) {
    const { io, sent } = replay()
    const prompts: number[] = []
    const checkpoints: unknown[] = []
    const result = await paySeats(
      cart,
      {
        ...io,
        read: async () => io.read(ids.slice(0, 1 + sent.length)),
        prepare: async () => {
          const tx = new Transaction(payments[1].toXDR(), network)
          tx.signatures.splice(0)
          return tx
        },
        authorize: async (_c, i) => {
          prompts.push(i)
          return 'pay'
        },
        checkpoint: (point) => checkpoints.push(point),
      },
      saved,
    )
    assert.deepEqual(result, ids)
    assert.deepEqual(sent, [ids[1]])
    assert.deepEqual(prompts, [1])
    assert.deepEqual(checkpoints, [
      { confirmed: [ids[0]] },
      { confirmed: [ids[0]], pending: ids[1] },
      { confirmed: ids },
    ])
  }
})
test('unknown broadcast, stale checkpoint, cancel and changed drafts cannot trigger sends', async () => {
  const { io, sent } = replay()
  await assert.rejects(paySeats(cart, io, { confirmed: [], pending: ids[0] }), /unconfirmed/)
  await assert.rejects(
    paySeats(cart, { ...io, read: () => io.read(ids) }, { confirmed: [ids[0]] }),
    /activity/,
  )
  await assert.rejects(paySeats(cart, { ...io, authorize: async () => 'finish' }), /authorized/)
  const partial = { confirmed: [ids[0]] }
  await assert.rejects(
    paySeats(
      cart,
      {
        ...io,
        authorize: async () => 'finish',
        recheck: async () => exactPayments(cart).reverse(),
      },
      partial,
    ),
    /blocked/,
  )
  assert.deepEqual(
    await paySeats(cart, { ...io, authorize: async () => 'finish' }, partial),
    partial.confirmed,
  )
  assert.deepEqual(await paySeats(cart, io, { confirmed: ids }), ids)
  assert.deepEqual(sent, [])
})

test('B canceled during wallet approval is never submitted. Settle only the confirmed A.', async () => {
  const { io, sent } = replay()
  let canceled = false
  const pending: string[] = []
  const result = await paySeats(cart, {
    ...io,
    settle: async () =>
      exactPayments(cart).map((r, i) => (i === 1 && canceled ? { ...r, canceled: true } : r)),
    sign: async (_tx, i) => {
      if (i === 1) canceled = true
      return payments[i]
    },
    checkpoint: (p) => {
      if (p.pending) pending.push(p.pending)
    },
  })
  assert.deepEqual(result, [ids[0]])
  assert.deepEqual(sent, [ids[0]])
  assert.deepEqual(pending, [ids[0]])
})
