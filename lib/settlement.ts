import { reconcile, money, stroops } from './book.ts'
import { preparePayments, type Cart, type Draft, type OpenTill } from './checkout.ts'

// Raised only before the reviewer has signed. Never retry a broadcast or
// reinterpret a denial, timeout or disconnected signer as a request to retry.
export class ReviewChanged extends Error {}

export async function prepareReviewedClose<T>(
  prepare: () => Promise<T>,
  refresh: () => Promise<void>,
) {
  try {
    return await prepare()
  } catch (error) {
    if (!(error instanceof ReviewChanged)) throw error
    await refresh()
    return prepare()
  }
}

// Only a fresh, bound shop read can mark a route canceled. Never infer it from
// the checkout operator's proposed close or silently transfer excess to another route.
export function reviewedJournal(cart: Cart, till: OpenTill, orders: Draft[]) {
  if (till.closed !== false || till.journal.canceled !== undefined)
    throw Error('Checkout closed or already adjusted')
  const canceled: string[] = []
  preparePayments(
    cart,
    orders.map(({ canceled: flag, ...row }, i) => {
      if (flag !== undefined && flag !== true) throw Error('Invalid order status')
      if (flag) canceled.push(cart.seats[i].id)
      return row
    }),
  )
  const plan = settlementPlan(cart, till)
  if (!canceled.length && !plan.seats.some((r) => r.state === 'Excess')) return till.journal
  canceled.sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1))
  return { ...till.journal, canceled }
}

// Arrival order is not buyer intent. Accept exactly one independently observed
// credit per selected route. A partial or excess cart requires a separate decision.
export function settlementPlan(cart: Cart, till: OpenTill) {
  if (till.closed !== false) throw Error('Checkout closed')
  const { journal: j } = till
  if (reconcile({ ...j, canceled: undefined, receipts: [] }).digest !== cart.digest)
    throw Error('Till or order list changed')
  const book = reconcile(j)
  const txs = new Set(book.transfers.map((t) => t.tx))
  if (
    !txs.size ||
    txs.size > 20 ||
    txs.size !== j.receipts.length ||
    book.transfers.length > 20 ||
    [...txs].some((tx) => {
      const group = book.transfers.filter((t) => t.tx === tx)
      return (
        group.length > 1 &&
        (group.length !== cart.seats.length ||
          cart.seats.some((s) => !group.some((t) => t.id === s.id && t.amount === stroops(s.due))))
      )
    }) ||
    book.transfers.some((t) => t.from !== cart.payer)
  )
    throw Error('Expected distinct direct transfers from the enrolled buyer')
  const exact =
    j.canceled === undefined &&
    !book.review.length &&
    book.rows.every((r) => r.state === 'Matched' && r.entries.length === 1)
  // Canonical digest order is lexical (10 before 9). Show the buyer's selected order.
  const seats = cart.seats.map((seat) => {
    const row = book.rows.find((r) => r.id === seat.id)
    if (!row || row.ref !== seat.ref || row.address !== seat.address)
      throw Error('Seat binding changed')
    return row
  })
  const missing = seats.filter((r) => r.state === 'Open')
  const resume =
    j.canceled === undefined &&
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
      ...seats.map(
        (r) =>
          '#' +
          r.id +
          ' ' +
          r.state +
          ' (received ' +
          money(r.paid) +
          ', keep ' +
          money(r.applied) +
          ', return ' +
          money(r.returned) +
          ')',
      ),
      'Shop receives ' +
        money(book.release) +
        ' ' +
        book.code +
        '. Return ' +
        money(book.retained) +
        ' to the enrolled payer.',
      (missing.length ? 'Unpaid seats require a new checkout. ' : '') + 'Book ' + book.digest,
    ].join('\n'),
  }
}
