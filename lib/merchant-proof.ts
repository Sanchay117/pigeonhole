import { checkBuyerSignatures } from './checkout-evidence.ts'
import { checkJointSignatures } from './settlement-proof.ts'
import { recoverAny, verify, type Read } from './verify.ts'
import { unit } from './book.ts'
import sale from '../proof/run-05822e22.json'
import shop from '../proof/pretix-05822e22.json'
import receipt from '../proof/merchant-05822e22.json'

// A shop observation is separate from the ledger. Bind every observation to
// the same two routes and buyer transfers, without claiming on-chain tickets.
export function checkImports(report = receipt, local = shop) {
  const [a, b] = sale.journal.invoices
  const snapshots = [local.before, local.after, local.again, report.canceled, report.final]
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (
    !local.restoredAfterA ||
    local.reloadsAfterSeatA !== 1 ||
    report.route !== b.id ||
    report.close !== sale.close ||
    local.close !== sale.close ||
    !same(
      local.confirmed,
      sale.journal.receipts.map((r) => r.tx),
    ) ||
    snapshots.some(
      (rows) => rows.length !== 2 || rows[0].route !== a.id || rows[1].route !== b.id,
    ) ||
    local.before.some(
      (r) => r.status !== 'pending' || r.confirmations !== 0 || r.payment !== 'created',
    ) ||
    local.after.some(
      (r) => r.payment !== 'confirmed' || r.status !== 'paid' || r.confirmations !== 1,
    ) ||
    !same(local.sync, ['confirmed', 'confirmed']) ||
    !same(local.repeat, ['already confirmed', 'already confirmed']) ||
    !same(local.after, local.again) ||
    !same(local.after[0], report.canceled[0]) ||
    !same(local.after[0], report.final[0]) ||
    report.canceled[1].status !== 'canceled' ||
    report.canceled[1].payment !== 'confirmed' ||
    report.canceled[1].confirmations !== 1 ||
    !same(report.held, ['already confirmed', 'canceled, hold for review']) ||
    report.first !== 'refunded' ||
    report.second !== 'already refunded' ||
    report.final[1].status !== 'canceled' ||
    report.final[1].payment !== 'refunded' ||
    report.final[1].confirmations !== 0
  )
    throw Error('Unexpected restart or refund import history')
}

export async function checkMerchant(wasm: Uint8Array, live?: Read) {
  const docs: Record<string, any> = live
    ? {}
    : (await import('../tests/horizon-05822e22.json')).default
  const read: Read = async (id, suffix = '') => {
    const k = id + suffix
    if (!docs[k] && live) docs[k] = await live(id, suffix)
    if (!docs[k]) throw Error('Missing checkout response')
    return docs[k]
  }
  const { cancellation: c, close } = await recoverAny(receipt.refund, wasm, read)
  const book = await verify(sale, wasm, read)
  const { signatures, rejections } = checkBuyerSignatures(docs, shop, sale)
  if (
    !c ||
    close !== sale.close ||
    c.payer !== sale.payer ||
    c.amount !== '12' ||
    c.route !== receipt.route ||
    signatures !== 2 ||
    rejections !== 1 ||
    book.release !== 24n * unit ||
    book.retained ||
    book.transfers.length !== 2
  )
    throw Error('Unexpected merchant return')
  for (const tx of [close, c.refund])
    checkJointSignatures(docs[tx], sale.journal.treasury, sale.reviewer)
  checkImports()
  return { close, refund: c.refund, amount: c.amount, payments: shop.confirmed, route: c.route }
}
