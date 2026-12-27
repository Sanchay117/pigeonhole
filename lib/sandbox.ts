import { Account, Keypair, StrKey, Transaction, hash } from '@stellar/stellar-sdk/base'
import { network, usdc } from './assets.ts'
import { money, reconcile, stroops, type Invoice, type Journal } from './book.ts'
import { cartPayment, checkEnvelope, checkout, exactPayments, preparePayments } from './checkout.ts'
import { previewPayment } from './checkout-preview.ts'
import { hex } from './protocol.ts'
import { reviewedJournal } from './settlement.ts'
import { checkProposal } from './strict-reviewer.ts'
import { cancellationPlan } from './verify.ts'
import { signedBy } from './wallet.ts'

export type Action =
  'cancel A' | 'cancel B' | 'settle' | 'import' | 'refund' | 'lose response' | 'recover'
export type Sale = {
  invoices: Invoice[]
  payer: string
  signed: string
  actions: Action[]
}

const id = (payer: string, label: string) =>
  hash(new TextEncoder().encode('ph:sandbox:' + payer + ':' + label))
function selection(payer: string, invoices: Invoice[]) {
  if (invoices.length !== 2) throw Error('Choose two workshop seats.')
  return checkout(
    invoices,
    StrKey.encodeContract(
      id(payer, JSON.stringify(invoices.map(({ id, ref, due }) => [id, ref, due]))),
    ),
    StrKey.encodeEd25519PublicKey(id(payer, 'shop')),
    usdc,
    payer,
  )
}

// The sandbox uses an ephemeral, unfunded account. Only the signed envelope
// is retained. No wallet secrets, ledger simulation or network calls.
export function newSale(prices: string[], swap = false, orders?: Invoice[]): Sale {
  const key = Keypair.random()
  const payer = key.publicKey()
  const invoices =
    orders ??
    prices.map((price, i) => {
      if (!/^\d{1,2}(\.\d{1,2})?$/.test(price))
        throw Error('Use prices with up to two decimal places.')
      return { ref: 'Workshop ' + 'AB'[i], id: String(i + 1), due: money(stroops(price)) }
    })
  const cart = selection(payer, invoices)
  const drafts = exactPayments(cart)
  if (swap) [drafts[0].address, drafts[1].address] = [drafts[1].address, drafts[0].address]
  preparePayments(cart, drafts)
  const body = previewPayment(new Account(payer, '1'), cartPayment(cart), 0, cart)
  checkEnvelope(cart, 'cart', body)
  body.sign(key)
  return { payer, invoices, signed: body.toXDR(), actions: [] }
}

// Replay decisions, never trust saved totals, statuses or a second import.
// The signature authenticates the purchase only. Shop actions are simulated.
export function replaySale(s: Sale) {
  if (!Array.isArray(s.actions) || s.actions.length > 100) throw Error('Start a new sandbox cart.')
  const cart = selection(s.payer, s.invoices)
  const unsigned = new Transaction(s.signed, network)
  unsigned.signatures.length = 0
  const payment = signedBy(unsigned, s.signed, s.payer)
  checkEnvelope(cart, 'cart', payment)
  const tx = hex(payment.hash())
  const original: Journal = {
    asset: cart.asset,
    vault: cart.vault,
    treasury: cart.treasury,
    batch: 0,
    invoices: s.invoices,
    receipts: [{ tx, ledger: 1, events: [], envelope: s.signed }],
  }
  const read = (index: number) =>
    reviewedJournal(
      cart,
      { journal: original, closed: false },
      exactPayments(cart).map((d, i) => (i === index ? { ...d, canceled: true } : d)),
    )
  let canceled = -1,
    imports = 0,
    lost = false
  let closed: Journal | undefined
  let refund = 0n
  const issued = new Set<string>()
  const log = ['Verified one buyer signature for two seat transfers.']
  for (const action of s.actions) {
    if (lost && action !== 'recover') throw Error('Recover the original receipt before continuing.')
    switch (action) {
      case 'lose response':
        if (closed) throw Error('Already settled')
        lost = true
        log.push('Payment response lost. Import paused.')
        break
      case 'recover':
        if (!lost) throw Error('No missing response.')
        lost = false
        log.push('Rebuilt both seats from the signed envelope. No second charge.')
        break
      case 'cancel A':
      case 'cancel B':
        if (canceled !== -1) throw Error('One cancellation per exercise.')
        canceled = action === 'cancel A' ? 0 : 1
        issued.delete(cart.seats[canceled].id)
        log.push(
          'Canceled seat ' + 'AB'[canceled] + (closed ? ' after payout.' : ' before payout.'),
        )
        break
      case 'settle':
        if (closed) throw Error('Already settled.')
        closed = read(canceled)
        checkProposal(reconcile(closed).digest, read(canceled))
        log.push('Closed the till. ' + money(reconcile(closed).release) + ' USDC released.')
        break
      case 'import': {
        if (!closed) throw Error('Wait for the signed settlement.')
        const old = issued.size
        for (const row of reconcile(closed).rows)
          if (row.state === 'Matched' && row.id !== cart.seats[canceled]?.id) issued.add(row.id)
        log.push('Import ' + ++imports + ' added ' + (issued.size - old) + ' tickets.')
        break
      }
      case 'refund': {
        if (!closed || canceled < 0 || closed.canceled) throw Error('No organizer refund is due.')
        const plan = cancellationPlan(closed, reconcile(closed).digest, cart.seats[canceled].id)
        if (plan.payer !== cart.payer) throw Error('Buyer changed.')
        log.push(
          refund
            ? 'Duplicate refund refused. No additional debit.'
            : 'Organizer returned ' + plan.amount + ' USDC to the original payer.',
        )
        refund = stroops(plan.amount)
        break
      }
      default:
        throw Error('Unknown sandbox action.')
    }
  }
  const journal = closed ?? read(canceled)
  const book = reconcile(journal)
  const due =
    closed && !closed.canceled && canceled >= 0 && !refund ? stroops(cart.seats[canceled].due) : 0n
  return {
    cart,
    tx,
    log,
    book,
    canceled,
    imports,
    lost,
    settled: !!closed,
    issued,
    refund,
    due,
    returned: closed ? book.retained + refund : 0n,
    shop: closed ? book.release - refund : 0n,
    held: closed ? 0n : book.total,
    checkWrongSeat() {
      if (closed || canceled === -1 || lost) throw Error('Cancel a seat before settlement first.')
      checkProposal(book.digest, read(1 - canceled))
    },
  }
}
