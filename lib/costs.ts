import fees from '../proof/atomic-fees.json'
import run from '../proof/run-eef09258.json'
import classic from '../proof/classic-checkout.json'
import { observed } from './workload.ts'

export function purchaseCosts(rows = fees) {
  const ids = [run.funding, run.upload, run.deploy, run.journal.receipts[0].tx, run.close]
  if (
    rows.length !== 9 ||
    ids.some((h, i) => rows[i + 4]?.hash !== h) ||
    new Set(rows.map((r) => r.hash)).size !== rows.length ||
    rows.some(
      (r, i) =>
        !r.successful ||
        !/^\d+$/.test(r.fee_charged) ||
        !Number.isSafeInteger(r.ledger) ||
        !Number.isFinite(Date.parse(r.created_at)) ||
        (i > 0 && (r.ledger < rows[i - 1].ledger || r.created_at < rows[i - 1].created_at)),
    )
  )
    throw Error('Invalid atomic checkout timeline')
  const total = rows.reduce((n, r) => n + Number(r.fee_charged), 0)
  const once = Number(rows[5].fee_charged)
  return {
    total: total / 1e7,
    once: once / 1e7,
    warm: (total - once) / 1e7,
    classic: Number(classic.timing.fees),
    seconds: (Date.parse(rows[8].created_at) - Date.parse(rows[0].created_at)) / 1000,
  }
}
export const presets = {
  paired: {
    carts: observed.carts,
    late: observed.callbacks,
    extra: observed.exceptions,
    mismatches: 0,
  },
  quiet: { carts: 100, late: 0, extra: 1, mismatches: 0 },
  outage: { carts: 100, late: 6, extra: 2, mismatches: 2 },
}
export const defaults = {
  ...presets.paired,
  callback: 3,
  review: 2,
  rate: 24,
  price: 0.2,
  buyer: 0.25,
  setup: 0,
}
export type Assumptions = typeof defaults
// A scenario, not a forecast. Treat common purchase/close work as a
// constant and charge both joint signers for any delayed returns.
export function estimate(p: Assumptions) {
  const { carts, late, extra, mismatches, callback, review, rate, price, buyer, setup } = p
  if (
    !Object.values(p).every((n) => Number.isFinite(n) && n >= 0 && n <= 10000) ||
    ![carts, late, extra, mismatches].every(Number.isInteger) ||
    !carts ||
    Math.max(late, extra, mismatches) > carts
  )
    throw Error('Use positive cart counts. Each incident count must be at most the cart count.')
  const fees = purchaseCosts()
  const row = (
    name: string,
    organizer: number,
    reviewer: number,
    buyerMinutes: number,
    xlm: number,
  ) => {
    const cost = ((organizer + reviewer + buyerMinutes) * rate) / 60 + xlm * price
    return { name, organizer, reviewer, buyerMinutes, xlm, cost }
  }
  const m = row('Classic M', late * callback, late * review, 0, fees.classic * carts)
  const w = row(
    'Pigeonhole',
    setup,
    (extra + late) * review,
    late * buyer,
    fees.once + fees.warm * carts,
  )
  const checked = row('Checked reference', (extra + late + mismatches) * callback, 0, 0, 0)
  const threshold = (compared: typeof m, callbacks: number) =>
    !callbacks || !rate
      ? null
      : Math.max(0, ((w.cost - compared.cost) * 60) / rate / callbacks + callback)
  return {
    assumptions: p,
    rows: [m, w, checked],
    vsClassic: m.cost - w.cost,
    vsChecked: checked.cost - w.cost,
    classicBreakEven: threshold(m, late),
    checkedBreakEven: threshold(checked, late + extra + mismatches),
  }
}
