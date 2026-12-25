import { reconcile, money } from './book.ts'
import type { Cart, OpenTill } from './checkout.ts'

// Arrival order is not buyer intent. Accept exactly one independently observed
// credit per selected route. A partial or excess cart requires a separate decision.
export function settlementPlan(cart: Cart, till: OpenTill) {
  if (till.closed !== false) throw Error('Checkout closed')
  const { journal: j } = till
  if (reconcile({ ...j, receipts: [] }).digest !== cart.digest)
    throw Error('Till or order list changed')
  const book = reconcile(j)
  const txs = new Set(book.transfers.map((t) => t.tx))
  if (
    !txs.size ||
    txs.size > 20 ||
    txs.size !== j.receipts.length ||
    txs.size !== book.transfers.length ||
    book.transfers.some((t) => t.from !== cart.payer)
  )
    throw Error('Expected distinct direct transfers from the enrolled buyer')
  const exact =
    !book.review.length && book.rows.every((r) => r.state === 'Matched' && r.entries.length === 1)
  // Canonical digest order is lexical (10 before 9). Show the buyer's selected order.
  const seats = cart.seats.map((seat) => {
    const row = book.rows.find((r) => r.id === seat.id)
    if (!row || row.ref !== seat.ref || row.address !== seat.address)
      throw Error('Seat binding changed')
    return row
  })
  const missing = seats.filter((r) => r.state === 'Open')
  const resume =
    !exact &&
    !book.review.length &&
    book.rows.every((r) => r.state === 'Open' || (r.state === 'Matched' && r.entries.length === 1))
  return {
    book,
    exact,
    seats,
    missing,
    resume,
    description: [
      'Close this incomplete or irregular cart permanently?',
      ...seats.map((r) => '#' + r.id + ' ' + r.state + ' (' + money(r.paid) + ' of ' + r.due + ')'),
      'Shop receives ' +
        money(book.release) +
        ' ' +
        book.code +
        '. Return ' +
        money(book.retained) +
        ' to the enrolled payer.',
      'Unpaid seats will require a new checkout. Book ' + book.digest,
    ].join('\n'),
  }
}
