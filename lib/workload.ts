import report from '../proof/settlement-adjusted.json'

// Compare incremental decisions only. Routine close, late review and the
// cost of resolving a paid cancellation are assumed equal after recovery.
const all = Object.values(report.cases)
export const observed = all.reduce(
  (n, { M, W }) => ({
    carts: n.carts + 1,
    exceptions: n.exceptions + W.exceptions - M.exceptions,
    callbacks: n.callbacks + M.shopReturns + M.blocked - W.shopReturns,
    blocked: n.blocked + M.blocked,
    extraBuyer: n.extraBuyer + W.purchaseApprovals - M.purchaseApprovals,
    lateBuyer: n.lateBuyer + W.payerReturns - M.payerReturns,
    postSale: n.postSale + Number(W.canceledPayout > 0),
  }),
  { carts: 0, exceptions: 0, callbacks: 0, blocked: 0, extraBuyer: 0, lateBuyer: 0, postSale: 0 },
)

export const baseline = {
  late: observed.callbacks,
  extra: observed.exceptions,
  callback: 1,
  setup: 0,
  buyer: 0,
}
export function workload(opts = baseline) {
  const { late, extra, callback, setup, buyer } = opts
  if (
    [late, extra, callback, setup, buyer].some((v) => !Number.isFinite(v) || v < 0) ||
    late > observed.carts ||
    extra > observed.carts
  )
    throw Error('Invalid workload assumptions')
  const cost = setup + extra + buyer * (observed.extraBuyer + late)
  const saved = late * callback - cost
  return { saved, threshold: late ? cost / late : null, buyerApprovals: observed.extraBuyer + late }
}

// Count immediately actionable returns under the specific signer policies.
export function available(shop: boolean, payer: boolean, reviewer: boolean) {
  return { M: shop && reviewer, W: payer && reviewer, merchant: shop && reviewer }
}
