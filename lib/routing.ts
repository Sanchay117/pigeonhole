// Unsigned SDK transactions with identical payer, amount and seat intent.
import {
  Account,
  Contract,
  Memo,
  MuxedAccount,
  Operation,
  Transaction,
  TransactionBuilder,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { dollar, network } from './assets.ts'
import { destination, money, reconcile, stroops } from './book.ts'
import { exactPayments, paymentIssues } from './checkout.ts'
import { previewCart, workshopSeats } from './checkout-preview.ts'
import { addr, hex, i128 } from './protocol.ts'

const invoices = workshopSeats.slice(0, 2)
const cart = previewCart(invoices)
const [a, b] = cart.seats
export const labels = {
  correct: { id: a.id, display: 'Seat A · intended' },
  missing: { id: null, display: 'Missing ID' },
  unknown: { id: '4199', display: 'Unknown ID' },
  other: { id: b.id, display: 'Seat B · wrong seat' },
}
export type Label = keyof typeof labels
export const methods = ['memo', 'muxed', 'route'] as const
export type Method = (typeof methods)[number]

function decode(op: xdr.Operation, index: number, id: string | null = null) {
  const builder = new TransactionBuilder(new Account(cart.payer, String(index + 1)), {
    fee: '1000',
    networkPassphrase: network,
  }).addOperation(op)
  if (id !== null) builder.addMemo(Memo.id(id))
  return new Transaction(builder.setTimeout(0).build().toXDR(), network)
}
function instruction(method: Method, id: string | null, amount: string, index: number) {
  if (method === 'route') {
    const to = id === null ? cart.vault : destination(cart.vault, id)
    const tx = decode(
      new Contract(cart.asset).call('transfer', addr(cart.payer), addr(to), i128(stroops(amount))),
      index,
    )
    const envelope = tx.toXDR()
    const book = reconcile({
      vault: cart.vault,
      treasury: cart.treasury,
      asset: cart.asset,
      batch: 0,
      invoices,
      receipts: [{ tx: hex(tx.hash()), ledger: 1, events: [], envelope }],
    })
    const credit = book.transfers[0]
    if (credit.from !== cart.payer || book.transfers.length !== 1)
      throw Error('Unexpected contract payment')
    return {
      id: credit.id,
      to: credit.id === null ? cart.vault : destination(cart.vault, credit.id),
      matched: book.rows.find((r) => r.state === 'Matched')?.ref,
      envelope,
      amount: money(credit.amount),
    }
  }
  const to =
    method === 'muxed' && id !== null
      ? new MuxedAccount(new Account(cart.treasury, '0'), id).accountId()
      : cart.treasury
  const tx = decode(
    Operation.payment({ destination: to, asset: dollar, amount }),
    index,
    method === 'memo' ? id : null,
  )
  const op = tx.operations[0]
  if (op.type !== 'payment' || op.source || tx.source !== cart.payer || !op.asset.equals(dollar))
    throw Error('Unexpected classic payment')
  const mux = op.destination.startsWith('M') ? MuxedAccount.fromAddress(op.destination, '0') : null
  if (
    (mux?.baseAccount().accountId() ?? op.destination) !== cart.treasury ||
    (method === 'muxed' && tx.memo.type !== 'none')
  )
    throw Error('Wrong treasury or memo')
  const read = mux ? mux.id() : tx.memo.type === 'id' ? String(tx.memo.value) : null
  const row = invoices.find((r) => r.id === read && stroops(r.due) === stroops(op.amount))
  return {
    id: read,
    to: op.destination,
    matched: row?.ref,
    envelope: tx.toXDR(),
    amount: money(stroops(op.amount)),
  }
}

// Normalize each decoded ID and amount to the same seat-level intent check.
// Only the unsigned comparison uses this mapping. The live wallet checks the full SAC invocation.
export function guardedPair(method: Method, label: Label, amount = a.due, swap = false) {
  const pair = [
    instruction(method, labels[label].id, amount, 0),
    instruction(method, swap ? a.id : b.id, b.due, 1),
  ]
  const drafts = exactPayments(cart).map((d, i) => ({
    ...d,
    amount: pair[i].amount,
    address: pair[i].id === null ? cart.vault : destination(cart.vault, pair[i].id!),
  }))
  const issues = paymentIssues(cart, drafts)
  const total = pair.reduce((n, p) => n + stroops(p.amount), 0n)
  // Model a strict aggregate-by-route importer for classic accounts. An
  // overpaid route is held for a decision. A classic payment already credited G.
  const exact = invoices.reduce((sum, row) => {
    const received = pair.filter((p) => p.id === row.id).reduce((n, p) => n + stroops(p.amount), 0n)
    return received === stroops(row.due) ? sum + received : sum
  }, 0n)
  const book =
    method === 'route'
      ? reconcile({
          vault: cart.vault,
          treasury: cart.treasury,
          asset: cart.asset,
          batch: 0,
          invoices,
          canceled: [],
          receipts: pair.map(({ envelope }, i) => ({
            envelope,
            tx: hex(new Transaction(envelope, network).hash()),
            ledger: i + 1,
            events: [],
          })),
        })
      : undefined
  const outcome = {
    shop: money(book?.release ?? total),
    returned: money(book?.retained ?? 0n),
    review: money(book ? 0n : total - exact),
  }
  return { ...pair[0], pair, issues, allowed: !issues.some(Boolean), outcome }
}
export function compareRouting(memo: Label, route: Label, muxed: Label = route) {
  const checked = guardedPair('route', route)
  return {
    memo: guardedPair('memo', memo),
    muxed: guardedPair('muxed', muxed),
    route: checked,
    issue: checked.issues[0],
  }
}
