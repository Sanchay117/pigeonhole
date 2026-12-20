import { hash } from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import { money, stroops, type reconcile } from './book.ts'
import { usdc } from './assets.ts'

// One complete test-mode pretix page. Never forward raw order fields.
type Event = { slug: string; testmode: boolean; currency: string }
type Ticket = {
  code: string
  secret: string
  event: string
  testmode: boolean
  status: string
  total: string
  expires: string
  require_approval: boolean
  valid_if_pending: boolean
  payments: unknown[]
  refunds: unknown[]
}
type Page = { next: string | null; previous: string | null; count: number; results: Ticket[] }

function page(event: Event, orders: Page) {
  if (!event.slug || event.testmode !== true || event.currency !== 'USD')
    throw Error('Provide a test-mode USD event')
  if (
    orders.next !== null ||
    orders.previous !== null ||
    !Array.isArray(orders.results) ||
    orders.count !== orders.results.length ||
    !orders.count ||
    orders.count > 20
  )
    throw Error('Use one complete page of 1 to 20 orders')
  const byCode = new Map<string, Ticket>()
  for (const o of orders.results) {
    if (
      o.event !== event.slug ||
      o.testmode !== true ||
      typeof o.code !== 'string' ||
      !/^[A-Z0-9]{3,32}$/.test(o.code) ||
      byCode.has(o.code)
    )
      throw Error('Wrong event, live order or duplicate order code')
    byCode.set(o.code, o)
  }
  return byCode
}
function exception(o: Ticket, now: number) {
  if (o.status !== 'n') return o.status === 'c' ? 'Canceled' : 'Status changed'
  if (o.require_approval !== false || o.valid_if_pending !== false) return 'Special approval'
  if (
    !Array.isArray(o.payments) ||
    !Array.isArray(o.refunds) ||
    o.payments.length ||
    o.refunds.length
  )
    return 'Payment activity'
  if (!(Date.parse(o.expires) > now)) return 'Expired'
  if (
    typeof o.total !== 'string' ||
    !/^\d+(\.\d{1,2})?$/.test(o.total) ||
    stroops(o.total) > stroops('90')
  )
    throw Error('Expected a positive test total up to 90 USD')
}

// Commit the private order identity and its public route before collection.
// The high-entropy order secret stays local. Only the digest is published.
export function ticketReference(
  event: string,
  code: string,
  secret: string,
  id: string,
  due: string,
) {
  if (typeof secret !== 'string' || secret.length < 16)
    throw Error('A private order secret is required')
  const payload = JSON.stringify([
    'pigeonhole/pretix/v1',
    usdc,
    event,
    code,
    secret,
    id,
    String(stroops(due)),
  ])
  const digest = Buffer.from(hash(Buffer.from(payload)))
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  return 'PH-' + digest
}
function plan(event: Event, orders: Page, now: number) {
  const list = [...page(event, orders).values()].sort((a, b) => (a.code < b.code ? -1 : 1))
  return list.map((o, i) => {
    if (exception(o, now))
      throw Error('Start with unexpired pending orders without payments or special approvals')
    return {
      ref: ticketReference(event.slug, o.code, o.secret, String(4101 + i), o.total),
      id: String(4101 + i),
      due: money(stroops(o.total)),
      code: o.code,
      secret: o.secret,
    }
  })
}
export function orderCsv(event: Event, orders: Page, now = Date.now()) {
  return (
    ['ref,id,due', ...plan(event, orders, now).map((o) => [o.ref, o.id, o.due].join(','))].join(
      '\n',
    ) + '\n'
  )
}
export function compareTickets(
  event: Event,
  original: Page,
  latest: Page,
  book: ReturnType<typeof reconcile>,
  now = Date.now(),
) {
  const orders = plan(event, original, 0)
  const byCode = page(event, latest)
  if (book.asset !== usdc || book.rows.length !== orders.length)
    throw Error('Expected the matching USDC batch')
  return orders.map((o) => {
    const row = book.rows.find((r) => r.ref === o.ref)
    if (!row || row.id !== o.id || stroops(row.due) !== stroops(o.due))
      throw Error('Order plan differs from on-chain invoices')
    const current = byCode.get(o.code)
    const reason = !current
      ? 'Order missing'
      : current.secret !== o.secret
        ? 'Order identity changed'
        : exception(current, now) ||
          (stroops(current.total) !== stroops(o.due)
            ? 'Total changed'
            : row.state === 'Open'
              ? 'Unpaid'
              : row.state !== 'Matched'
                ? 'Returned'
                : undefined)
    return {
      code: o.code,
      ref: o.ref,
      amount: o.due,
      action: reason ? 'Hold' : 'Review',
      reason: reason ?? 'Exact match',
    }
  })
}
export function ticketCsv(rows: ReturnType<typeof compareTickets>) {
  return (
    [
      'order,reference,expected_usdc,action,reason',
      ...rows.map((r) => [r.code, r.ref, r.amount, r.action, r.reason].join(',')),
    ].join('\n') + '\n'
  )
}
