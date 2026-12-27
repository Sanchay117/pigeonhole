import { Contract, StrKey, Transaction, xdr } from '@stellar/stellar-sdk/base'
import { currency, network, xlm } from './assets.ts'
import { destination, money, reconcile, stroops, type Invoice, type Journal } from './book.ts'
import { addr, i128, invocation, hex } from './protocol.ts'
import type { Batch } from './scenario.ts'

export type Draft = { ref: string; amount: string; address: string; canceled?: true }
export type Cart = ReturnType<typeof checkout>
export type OpenTill = { journal: Journal; closed: boolean }

// Buyer intent comes from the selected orders, never from a wallet's proposed destinations.
export function seatBatch(orders: Invoice[]): Batch {
  if (orders.length < 2 || orders.length > 20) throw Error('Choose 2 to 20 seats')
  const invoices = orders.map(({ ref, id, due }) => ({ ref, id, due: money(stroops(due)) }))
  const totals = invoices.reduce((sum, o) => sum + stroops(o.due), 0n)
  if (totals > stroops('90')) throw Error('Choose up to 90 test units per checkout')
  reconcile({
    vault: xlm,
    treasury: StrKey.encodeEd25519PublicKey(new Uint8Array(32)),
    batch: 0,
    invoices,
    receipts: [],
  })
  return {
    invoices,
    deposits: invoices.map((o) => ({ buyer: 'workshop', id: o.id, amount: o.due })),
  }
}

export function checkout(
  orders: Invoice[],
  vault: string,
  treasury: string,
  asset: string,
  payer: string,
) {
  const { invoices } = seatBatch(orders)
  const code = currency(asset)
  if (!StrKey.isValidEd25519PublicKey(payer) || payer === treasury) throw Error('Invalid buyer')
  const book = reconcile({ vault, treasury, asset, invoices, batch: 0, receipts: [] })
  const seats = invoices.map((o) =>
    Object.freeze({
      ...o,
      address: destination(vault, o.id),
    }),
  )
  const total = money(seats.reduce((sum, o) => sum + stroops(o.due), 0n))
  return Object.freeze({
    vault,
    treasury,
    payer,
    asset,
    code,
    total,
    seats: Object.freeze(seats),
    digest: book.digest,
  })
}

export function exactPayments(cart: Cart): Draft[] {
  return cart.seats.map(({ ref, due, address }) => ({ ref, amount: due, address }))
}

export function paymentIssues(cart: Cart, drafts: Draft[]) {
  if (!Array.isArray(drafts) || drafts.length !== cart.seats.length)
    throw Error('Expected one transfer for each selected seat')
  return cart.seats.map((seat, i) => {
    const row = drafts[i]
    if (row?.ref !== seat.ref) return 'Order changed. Restore the original seat.'
    if (row.canceled !== undefined) return 'Canceled order. Do not send a payment.'
    if (row.address !== seat.address) {
      const other = cart.seats.find((s) => s.address === row.address)
      if (other) return 'Wrong seat. This address belongs to route #' + other.id + '.'
      if (row.address === cart.vault) return 'Missing seat ID. This is the shared till.'
      return 'Wrong destination. Expected the full address for route #' + seat.id + '.'
    }
    if (typeof row.amount === 'string') {
      try {
        if (stroops(row.amount) === stroops(seat.due)) return ''
      } catch {
        /* Show the exact amount for invalid decimals too. */
      }
    }
    return 'Send exactly ' + seat.due + ' ' + cart.code + ' for this seat.'
  })
}

export function seatTransfer(cart: Cart, index: number): xdr.Operation {
  const seat = cart.seats[index]
  if (!seat) throw Error('Unknown seat')
  return new Contract(cart.asset).call(
    'transfer',
    addr(cart.payer),
    addr(seat.address),
    i128(stroops(seat.due)),
  )
}

export function cartPayment(cart: Cart) {
  return new Contract(cart.vault).call(
    'buy',
    addr(cart.payer),
    addr(cart.asset),
    xdr.ScVal.scvVec(
      cart.seats.map((s) => xdr.ScVal.scvVec([addr(s.address), i128(stroops(s.due))])),
    ),
  )
}

export function preparePayments(cart: Cart, drafts: Draft[]) {
  const issues = paymentIssues(cart, drafts)
  const index = issues.findIndex(Boolean)
  if (index !== -1) throw Error('Payment ' + (index + 1) + ' blocked. ' + issues[index])
  return cart.seats.map((_, i) => seatTransfer(cart, i))
}

// The only allowed earlier deposits are confirmed transfers from this checkout, in seat order.
export function checkProgress(cart: Cart, till: OpenTill, sent: string[]) {
  if (till.closed !== false) throw Error('Checkout closed')
  const j = till.journal
  if (reconcile({ ...j, receipts: [] }).digest !== cart.digest)
    throw Error('Till or order list changed')
  const { transfers } = reconcile(j)
  if (
    sent.length > cart.seats.length ||
    new Set(sent).size !== sent.length ||
    transfers.length !== sent.length ||
    j.receipts.length !== sent.length
  )
    throw Error('Unexpected payment activity. Check the till before continuing.')
  for (const [i, tx] of sent.entries()) {
    const seat = cart.seats[i]
    const payment = transfers.find((c) => c.tx === tx)
    if (
      !payment ||
      payment.from !== cart.payer ||
      payment.id !== seat.id ||
      payment.amount !== stroops(seat.due)
    )
      throw Error('Previous payment differs from the selected seat')
  }
}

// Re-read the serialized operation after RPC preparation, immediately before signing.
// Also accepts an existing signed envelope for the read-only historical replay.
export function checkEnvelope(cart: Cart, index: number | 'cart', prepared: Transaction) {
  if (prepared.networkPassphrase !== network) throw Error('Wrong checkout network')
  const tx = new Transaction(prepared.toXDR(), network)
  const op = tx.operations[0]
  const expected = invocation(index === 'cart' ? cartPayment(cart) : seatTransfer(cart, index))
  if (
    tx.source !== cart.payer ||
    tx.operations.length !== 1 ||
    tx.memo.type !== 'none' ||
    op.type !== 'invokeHostFunction' ||
    op.source ||
    op.func.toXDR('base64') !== expected.toXDR('base64')
  )
    throw Error('Prepared transfer differs from the selected seat, payer or asset')
  const entry = op.auth?.[0]
  if (
    op.auth?.length !== 1 ||
    !entry ||
    entry.credentials.type !== 'sorobanCredentialsSourceAccount' ||
    entry.rootInvocation.subInvocations.length !== (index === 'cart' ? cart.seats.length : 0) ||
    entry.rootInvocation.subInvocations.some((child, i) => {
      const fn = invocation(seatTransfer(cart, i))
      return (
        child.subInvocations.length ||
        child.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
        fn.type !== 'hostFunctionTypeInvokeContract' ||
        child.function.contractFn.toXDR('base64') !== fn.value.toXDR('base64')
      )
    }) ||
    entry.rootInvocation.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    expected.type !== 'hostFunctionTypeInvokeContract' ||
    entry.rootInvocation.function.contractFn.toXDR('base64') !== expected.value.toXDR('base64')
  )
    throw Error('Unexpected checkout authorization')
}

// Checkpoints describe a single till and contain public transaction IDs only.
// Never replay an uncertain broadcast, even when discovery currently reports zero.
export type Checkpoint = { confirmed: string[]; pending?: string }
export function resumePoint(cart: Cart, till: OpenTill, saved: Checkpoint) {
  const ids = [...saved.confirmed]
  if (saved.pending !== undefined) {
    if (!till.journal.receipts.some((r) => r.tx === saved.pending))
      throw Error('Payment unconfirmed. Check the transaction before continuing. Do not resend.')
    ids.push(saved.pending)
  }
  checkProgress(cart, till, ids)
  return ids
}
export type Choice = 'pay' | 'finish'

export type CheckoutReview = {
  atomic?: boolean
  authorize?: (cart: Cart, index: number, confirmed: string[]) => Promise<Choice>
  checkpoint?: (state: Checkpoint) => void

  review: (cart: Cart) => Promise<Draft[]>
  recheck?: (cart: Cart, index: number) => Promise<Draft[]>
  settle?: (cart: Cart) => Promise<Draft[]>
}

// Extra credits never authorize a new charge. Each expected signed transfer
// must still be present, intact and on the right route.
export function fundedProgress(cart: Cart, till: OpenTill, sent: string[]) {
  const j = till.journal
  checkProgress(
    cart,
    { ...till, journal: { ...j, receipts: j.receipts.filter((r) => sent.includes(r.tx)) } },
    sent,
  )
  const { transfers } = reconcile(j)
  if (
    !sent.length ||
    j.receipts.length > 20 ||
    transfers.length !== j.receipts.length ||
    new Set(transfers.map((t) => t.tx)).size !== j.receipts.length ||
    transfers.some((t) => t.from !== cart.payer || !cart.seats.some((s) => s.id === t.id))
  )
    throw Error('Unexpected payment activity. Check the till before continuing.')
  return transfers.some((t) => cart.seats.slice(sent.length).some((s) => s.id === t.id))
}

// A cart is a single broadcast, including on recovery. Never infer a
// successful cart just from its total, or fall back to individual charges.
export function checkCartPayment(cart: Cart, till: OpenTill, id: string) {
  const j = till.journal
  const receipts = j.receipts.filter((r) => r.tx === id)
  const book = reconcile({ ...j, receipts })
  if (
    till.closed !== false ||
    j.canceled !== undefined ||
    reconcile({ ...j, receipts: [] }).digest !== cart.digest ||
    receipts.length !== 1 ||
    book.transfers.length !== cart.seats.length ||
    book.rows.some(
      (r) => r.entries.length !== 1 || r.state !== 'Matched' || r.entries[0].from !== cart.payer,
    )
  )
    throw Error('Incomplete or altered cart receipt. Do not resend.')
}

export async function paySeats(
  cart: Cart,
  io: CheckoutReview & {
    read: (sent: string[]) => Promise<OpenTill>
    prepare: (op: xdr.Operation) => Promise<Transaction>
    sign?: (tx: Transaction, index: number) => Promise<Transaction>
    send: (tx: Transaction, index: number) => Promise<string>
  },
  saved: Checkpoint = { confirmed: [] },
) {
  if (io.atomic) {
    const ids = saved.pending === undefined ? saved.confirmed : [...saved.confirmed, saved.pending]
    if (ids.length > 1) throw Error('Unexpected cart checkpoints')
    const verify = async (id: string) => {
      const till = await io.read([id])
      checkCartPayment(cart, till, id)
      if (!io.settle && till.journal.receipts.length !== 1)
        throw Error('Unexpected payment activity')
      io.checkpoint?.({ confirmed: [id] })
      return [id]
    }
    if (ids.length) return verify(ids[0])
    const fresh = async () => {
      checkProgress(cart, await io.read([]), [])
      if (io.recheck) preparePayments(cart, await io.recheck(cart, 0))
    }
    checkProgress(cart, await io.read([]), [])
    preparePayments(cart, await io.review(cart))
    if (io.authorize && (await io.authorize(cart, 0, [])) !== 'pay')
      throw Error('No cart authorized')
    let tx = await io.prepare(cartPayment(cart))
    await fresh()
    checkEnvelope(cart, 'cart', tx)
    if (tx.signatures.length) throw Error('Expected an unsigned checkout')
    const expected = hex(tx.hash())
    if (io.sign) {
      tx = await io.sign(tx, 0)
      if (hex(tx.hash()) !== expected) throw Error('Wallet changed the transaction')
      await fresh()
    }
    io.checkpoint?.({ confirmed: [], pending: expected })
    if ((await io.send(tx, 0)) !== expected)
      throw Error('Checkout transaction ID changed. Check the till.')
    return verify(expected)
  }
  const sent = resumePoint(cart, await io.read([...saved.confirmed]), saved)
  io.checkpoint?.({ confirmed: [...sent] })
  const operations = preparePayments(cart, await io.review(cart))
  const stopForSettlement = async () => {
    const state = await io.read([...sent])
    if (sent.length && io.settle) {
      if (fundedProgress(cart, state, sent)) return true
      const fresh = await io.settle(cart)
      if (fresh.some((row) => row.canceled)) return true
      preparePayments(cart, fresh)
    } else checkProgress(cart, state, sent)
    return false
  }
  for (const [index, op] of operations.entries()) {
    if (index < sent.length) continue
    if (io.authorize) {
      if (await stopForSettlement()) break
      const decision = await io.authorize(cart, index, [...sent])
      if (decision === 'finish' && sent.length) {
        if (io.recheck && !io.settle) preparePayments(cart, await io.recheck(cart, index))
        break
      }
      if (decision !== 'pay') throw Error('No payment authorized')
    }
    let tx = await io.prepare(op)
    if (await stopForSettlement()) break
    if (io.recheck) preparePayments(cart, await io.recheck(cart, index))
    checkEnvelope(cart, index, tx)
    if (tx.signatures.length) throw Error('Expected an unsigned checkout')
    const expectedHash = hex(tx.hash())
    if (io.sign) {
      tx = await io.sign(tx, index)
      if (hex(tx.hash()) !== expectedHash)
        throw Error('Signed payment differs from prepared transaction')
      if (await stopForSettlement()) break
      if (io.recheck) preparePayments(cart, await io.recheck(cart, index))
    }
    io.checkpoint?.({ confirmed: [...sent], pending: expectedHash })
    const id = await io.send(tx, index)
    if (id !== expectedHash) throw Error('Checkout transaction ID changed. Check the till.')
    sent.push(id)
    io.checkpoint?.({ confirmed: [...sent] })
  }
  if (io.settle) fundedProgress(cart, await io.read([...sent]), sent)
  else checkProgress(cart, await io.read([...sent]), sent)
  return sent
}
