// Two unsigned, alternative testnet instructions for the same purchase.
// The payer, asset and amount stay fixed. Neither transaction is submitted or simulated.
import {
  Account,
  Contract,
  Memo,
  Operation,
  Transaction,
  TransactionBuilder,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { dollar, network } from './assets.ts'
import { destination, reconcile, stroops } from './book.ts'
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

function decode(op: xdr.Operation, id: string | null = null) {
  const builder = new TransactionBuilder(new Account(cart.payer, '1'), {
    fee: '1000',
    networkPassphrase: network,
  }).addOperation(op)
  if (id !== null) builder.addMemo(Memo.id(id))
  return new Transaction(builder.setTimeout(0).build().toXDR(), network)
}

export function compareRouting(memo: Label, route: Label) {
  const classic = decode(
    Operation.payment({ destination: cart.treasury, asset: dollar, amount: a.due }),
    labels[memo].id,
  )
  const payment = classic.operations[0]
  if (payment.type !== 'payment') throw Error('Expected a classic payment')
  const memoId = classic.memo.type === 'id' ? String(classic.memo.value) : null
  const byMemo = invoices.find(
    (row) => row.id === memoId && stroops(row.due) === stroops(payment.amount),
  )

  const id = labels[route].id
  const to = id === null ? cart.vault : destination(cart.vault, id)
  const transfer = decode(
    new Contract(cart.asset).call('transfer', addr(cart.payer), addr(to), i128(stroops(a.due))),
  )
  const envelope = transfer.toXDR()
  const book = reconcile({
    vault: cart.vault,
    treasury: cart.treasury,
    asset: cart.asset,
    batch: 0,
    invoices,
    receipts: [{ tx: hex(transfer.hash()), ledger: 1, events: [], envelope }],
  })
  const drafts = exactPayments(cart)
  drafts[0].address = to
  return {
    memo: { id: memoId, to: payment.destination, matched: byMemo?.ref, envelope: classic.toXDR() },
    route: {
      id: book.transfers[0].id,
      to,
      matched: book.rows.find((row) => row.state === 'Matched')?.ref,
      envelope,
    },
    issue: paymentIssues(cart, drafts)[0],
  }
}
