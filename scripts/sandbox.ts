// Test adapter. Never import a browser exercise into an existing shop.
import { readFileSync } from 'node:fs'
import { newSale, replaySale, type Sale } from '../lib/sandbox.ts'
const request = JSON.parse(readFileSync(0, 'utf8'))
const source: Sale = request.sale ?? newSale(request.prices)
if (!request.sale) source.actions = request.actions
const check = replaySale(source)
if (!check.settled || check.lost) throw Error('Finish the exercise through payout before replay.')
if (!request.orders) {
  console.log(JSON.stringify({ prices: check.cart.seats.map((s) => s.due), sale: source }))
} else {
  const copy = newSale([], false, request.orders)
  copy.actions = source.actions
  const r = replaySale(copy)
  if (
    r.shop !== check.shop ||
    r.returned !== check.returned ||
    r.due !== check.due ||
    r.cart.seats.some((s, i) => s.due !== check.cart.seats[i].due)
  )
    throw Error('Orders changed')
  console.log(
    JSON.stringify({
      vault: r.cart.vault,
      treasury: r.cart.treasury,
      close: r.book.digest,
      rows: r.book.rows.map(({ ref, id, state, due, address }) => ({
        ref,
        id,
        state,
        due,
        address,
      })),
      canceled: r.canceled,
      refunded: !!r.refund,
      actions: copy.actions,
    }),
  )
}
