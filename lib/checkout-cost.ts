import timeline from '../proof/checkout-cost.json'
import { money } from './book.ts'
import type { Proof } from './testnet.ts'

// Ledger boundaries include all waits between transactions. They do not measure
// page load, local order creation, off-chain enrollment or final shop import.
export function checkoutCost(run: Proof, source = timeline) {
  const matches = source.filter((s) => s.close === run.close)
  if (matches.length !== 1 || matches[0].events.length !== 10)
    throw Error('Expected one ten-transaction checkout')
  const events = matches[0].events
  const expected = [
    run.funding,
    run.upload,
    run.deploy,
    ...run.journal.receipts.map((r) => r.tx),
    run.close,
  ]
  if (
    expected.length !== 6 ||
    expected.some((hash, i) => events[i + 4].hash !== hash) ||
    new Set(events.map((e) => e.hash)).size !== 10
  )
    throw Error('Checkout timing references disagree')
  const times = events.map((e) => Date.parse(e.created_at))
  let fees = 0n
  for (const [i, event] of events.entries()) {
    if (
      !Number.isFinite(times[i]) ||
      !Number.isSafeInteger(event.ledger) ||
      !/^[0-9a-f]{64}$/.test(event.hash) ||
      !/^\d+$/.test(event.fee_charged) ||
      (i > 0 && (times[i] < times[i - 1] || event.ledger < events[i - 1].ledger))
    )
      throw Error('Invalid ledger timing or fee')
    fees += BigInt(event.fee_charged)
  }
  return {
    events,
    setup: (times[6] - times[0]) / 1000,
    payment: (times[8] - times[6]) / 1000,
    close: (times[9] - times[8]) / 1000,
    total: (times[9] - times[0]) / 1000,
    fees: money(fees),
  }
}
