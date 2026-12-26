import { checkout, exactPayments } from './checkout.ts'
import { reconcile, money } from './book.ts'
import { reviewedJournal, ReviewChanged } from './settlement.ts'
import { checkProposal } from './strict-reviewer.ts'
import run from '../proof/run-68af9ae6.json'
import shop from '../proof/pretix-68af9ae6.json'

// Strip the outcome before rebuilding from the local order observation.
// This exercises the pre-sign check only. No signing key is involved.
export function replayChoice(seat: 0 | 1) {
  const { canceled: _, ...journal } = run.journal
  const cart = checkout(journal.invoices, journal.vault, journal.treasury, journal.asset, run.payer)
  const rows = exactPayments(cart).map((r, i) => {
    if (shop.atClose[i].route !== cart.seats[i].id) throw Error('Order binding changed')
    return shop.atClose[i].status === 'canceled' ? { ...r, canceled: true as const } : r
  })
  const expected = reconcile(reviewedJournal(cart, { closed: false, journal }, rows))
  if (expected.digest !== shop.record.digest) throw Error('Unexpected recorded book')
  const proposal = { ...journal, canceled: [cart.seats[seat].id] }
  const book = reconcile(proposal)
  let refused = false
  try {
    checkProposal(expected.digest, proposal)
  } catch (e) {
    if (!(e instanceof ReviewChanged)) throw e
    refused = true
  }
  return {
    refused,
    release: money(book.release),
    returned: money(book.retained),
    seats: cart.seats.map((s) => book.rows.find((r) => r.id === s.id)!),
  }
}
