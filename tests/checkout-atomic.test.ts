import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Account, Keypair, Transaction } from '@stellar/stellar-sdk/base'
import { network, usdc, xlm } from '../lib/assets.ts'
import { reconcile, type Journal } from '../lib/book.ts'
import {
  cartPayment,
  checkout,
  checkEnvelope,
  exactPayments,
  paySeats,
  type Checkpoint,
} from '../lib/checkout.ts'
import {
  previewPayment,
  previewCart,
  workshopSeats,
  rehearseCheckout,
} from '../lib/checkout-preview.ts'
import { hex, closeOp } from '../lib/protocol.ts'
import { signForBuyer } from '../lib/wallet.ts'

test('one purchase envelope for every multi-seat selection across both assets', async () => {
  for (const asset of [xlm, usdc])
    for (let mask = 0; mask < 16; mask++) {
      const seats = workshopSeats.filter((_, i) => mask & (1 << i))
      if (seats.length < 2) continue
      const cart = previewCart(seats, asset)
      const book = await rehearseCheckout(cart, exactPayments(cart), true)
      assert.equal(new Set(book.transfers.map((t) => t.tx)).size, 1)
      assert.equal(book.rows.length, seats.length)
      assert.ok(book.rows.every((r) => r.state === 'Matched' && r.entries.length === 1))
      const pay = exactPayments(cart)
      pay[0].address = pay[1].address
      await assert.rejects(rehearseCheckout(cart, pay, true), /Wrong seat/)
    }
})
test('nested authorization must cover exactly the selected transfers, in order', () => {
  const cart = previewCart(workshopSeats)
  const tx = (children = cart) =>
    previewPayment(new Account(cart.payer, '1'), cartPayment(cart), 100, children)
  checkEnvelope(cart, 'cart', tx())
  for (const changed of [
    workshopSeats.slice(1),
    workshopSeats.toReversed(),
    workshopSeats.with(0, { ...workshopSeats[0], due: '11' }),
  ])
    assert.throws(() => checkEnvelope(cart, 'cart', tx(previewCart(changed))), /authorization/)
  assert.throws(
    () => checkEnvelope(cart, 'cart', tx(previewCart(workshopSeats, xlm))),
    /authorization/,
  )
})
test('lost broadcast response recovers every seat from one hash without a second signature', async () => {
  const k = Keypair.random()
  const { vault, treasury, asset } = previewCart(workshopSeats)
  const cart = checkout(workshopSeats, vault, treasury, asset, k.publicKey())
  const journal: Journal = {
    invoices: workshopSeats,
    vault,
    treasury,
    asset,
    batch: 0,
    receipts: [],
  }
  let saved: Checkpoint = { confirmed: [] }
  let calls = 0
  const io: Parameters<typeof paySeats>[1] = {
    atomic: true,
    read: async () => ({ journal, closed: false }),
    review: async () => exactPayments(cart),
    prepare: async (op) => previewPayment(new Account(cart.payer, '1'), op, 100, cart),
    sign: async (tx) =>
      signForBuyer(
        {
          address: cart.payer,
          sign: async (raw) => {
            calls++
            const body = new Transaction(raw, network)
            body.sign(k)
            return body.toXDR()
          },
        },
        tx,
        { cart, index: 'cart' },
      ),
    checkpoint: (state) => {
      saved = state
    },
    send: async (tx) => {
      assert.equal(tx.signatures.length, 1)
      journal.receipts.push({ tx: hex(tx.hash()), events: [], ledger: 22, envelope: tx.toXDR() })
      throw Error('lost response')
    },
  }
  await assert.rejects(paySeats(cart, io), /lost response/)
  const id = saved.pending!
  assert.equal(id, journal.receipts[0].tx)
  await assert.rejects(paySeats(cart, io, { ...saved, pending: 'b'.repeat(64) }), /Do not resend/)
  assert.deepEqual(await paySeats(cart, io, saved), [id])
  assert.deepEqual(await paySeats(cart, io, saved), [id])
  assert.equal(calls, 1)
  const changed = { ...journal, canceled: ['4102'] }
  assert.equal(reconcile(changed).retained, 120000000n)
  closeOp(changed, {
    reviewer: Keypair.random().publicKey(),
    upload: '2'.repeat(64),
    deploy: '3'.repeat(64),
  })
})

import { verifyPurchase, savedCart, purchase, atomicClose } from '../lib/atomic-proof.ts'
import { readFile } from 'node:fs/promises'
test('one testnet signature, two distinct SAC credits, reviewer rejection and repeated pretix imports', async () => {
  const wasm = await readFile('public/pigeonhole.wasm')
  const book = await verifyPurchase(wasm)
  assert.deepEqual(
    book.transfers.map((t) => t.id),
    ['19', '20'],
  )
  const docs: Record<string, any> = structuredClone((await savedCart()).default)
  const tx = new Transaction(docs[purchase].envelope_xdr, network)
  tx.signatures.length = 0
  docs[purchase].envelope_xdr = tx.toXDR()
  await assert.rejects(
    verifyPurchase(wasm, async (id, suffix = '') => docs[id + suffix]),
    /Invalid buyer signature/,
  )
})

test('a valid buyer signature does not excuse a missing treasury signature at close', async () => {
  const wasm = await readFile('public/pigeonhole.wasm')
  const docs: Record<string, any> = structuredClone((await savedCart()).default)
  const tx = new Transaction(docs[atomicClose].envelope_xdr, network)
  tx.signatures.length = 0
  docs[atomicClose].envelope_xdr = tx.toXDR()
  await assert.rejects(
    verifyPurchase(wasm, async (id, suffix = '') => docs[id + suffix]),
    /Missing required approval/,
  )
})
