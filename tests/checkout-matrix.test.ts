import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usdc, xlm } from '../lib/assets.ts'
import { money, stroops, destination } from '../lib/book.ts'
import { exactPayments, preparePayments } from '../lib/checkout.ts'
import { previewCart, rehearseCheckout, workshopSeats } from '../lib/checkout-preview.ts'
import { compareWorkflows } from '../lib/comparison.ts'

test('same $24 budget: one combined deposit returned, two exact payments matched', async () => {
  const prior = compareWorkflows().find((b) => b.id === 'bundle')!
  const cart = previewCart(workshopSeats.slice(0, 2))
  assert.equal(prior.payments.length, 1)
  assert.equal(prior.payments[0].amount, Number(cart.total))
  assert.equal(prior.payments[0].route, cart.seats[0].id)
  assert.deepEqual(prior.results.routed.paid, [])
  assert.equal(prior.results.routed.returned, 24)
  const fixed = exactPayments(cart)
  await assert.rejects(
    rehearseCheckout(cart, [{ ...fixed[0], amount: cart.total }]),
    /one transfer/,
  )
  const after = await rehearseCheckout(cart, fixed)
  assert.deepEqual(
    after.rows.map((r) => r.id),
    ['4101', '4102'],
  )
  assert.ok(after.rows.every((r) => r.state === 'Matched' && r.entries.length === 1))
  assert.equal(money(after.release), '24')
  assert.equal(after.retained, 0n)
})

test('every selectable seat combination in both currencies passes, altered payments fail', async () => {
  const counts = {
    validCarts: 0,
    validTransfers: 0,
    wrongSeat: 0,
    otherTill: 0,
    missingId: 0,
    unknownId: 0,
    offByOne: 0,
    combined: 0,
  }
  for (const asset of [usdc, xlm])
    for (let mask = 1; mask < 2 ** workshopSeats.length; mask++) {
      const orders = workshopSeats.filter((_, i) => mask & (1 << i))
      if (orders.length < 2) continue
      const cart = previewCart(orders, asset)
      const valid = exactPayments(cart)
      const result = await rehearseCheckout(cart, valid)
      assert.equal(result.asset, asset)
      assert.equal(
        result.release,
        orders.reduce((n, o) => n + stroops(o.due), 0n),
      )
      assert.equal(result.retained, 0n)
      assert.equal(result.transfers.length, orders.length)
      assert.ok(result.rows.every((r) => r.state === 'Matched' && r.entries.length === 1))
      counts.validCarts++
      assert.throws(
        () => preparePayments(cart, [{ ...valid[0], amount: cart.total }]),
        /one transfer/,
      )
      counts.combined++
      for (const [i, s] of orders.entries()) {
        counts.validTransfers++
        const wrong = (address: string) =>
          preparePayments(cart, valid.with(i, { ...valid[i], address }))
        for (const [k, other] of valid.entries())
          if (k !== i) {
            assert.throws(() => wrong(other.address), /Wrong seat/)
            counts.wrongSeat++
          }
        assert.throws(() => wrong(destination(xlm, s.id)), /Wrong destination/)
        counts.otherTill++
        assert.throws(() => wrong(cart.vault), /Missing seat ID/)
        counts.missingId++
        assert.throws(() => wrong(destination(cart.vault, '9999')), /Wrong destination/)
        counts.unknownId++
        for (const delta of [-1n, 1n]) {
          const amount = money(stroops(s.due) + delta)
          assert.throws(
            () => preparePayments(cart, valid.with(i, { ...valid[i], amount })),
            /exactly/,
          )
          counts.offByOne++
        }
      }
    }
  assert.deepEqual(counts, {
    validCarts: 22,
    validTransfers: 56,
    wrongSeat: 96,
    otherTill: 56,
    missingId: 56,
    unknownId: 56,
    offByOne: 112,
    combined: 22,
  })
  console.log('Offline checkout cases', counts)
})
