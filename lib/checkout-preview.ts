// Offline test adapter. No keys, signatures, RPC simulation or submitted transactions.
import {
  Account,
  Operation,
  StrKey,
  hash,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk/base'
import { network, usdc } from './assets.ts'
import { checkout, paySeats, seatTransfer, type Cart, type Draft } from './checkout.ts'
import { reconcile, type Invoice, type Journal } from './book.ts'
import { hex, invocation } from './protocol.ts'

export const workshopSeats = ['12', '12', '18', '12'].map((due, index) => ({
  ref: 'Seat ' + 'ABCD'[index],
  due,
  id: String(4101 + index),
}))

const previewId = (value: number) => hash(new TextEncoder().encode('pigeonhole-preview-' + value))
export function previewCart(invoices: Invoice[], asset = usdc) {
  return checkout(
    invoices,
    StrKey.encodeContract(previewId(17)),
    StrKey.encodeEd25519PublicKey(previewId(18)),
    asset,
    StrKey.encodeEd25519PublicKey(previewId(19)),
  )
}

export async function rehearseCheckout(cart: Cart, drafts: Draft[], atomic = false) {
  const journal: Journal = {
    vault: cart.vault,
    asset: cart.asset,
    treasury: cart.treasury,
    batch: 0,
    invoices: cart.seats.map(({ ref, id, due }) => ({ ref, id, due })),
    receipts: [],
  }
  const payer = new Account(cart.payer, '1')
  await paySeats(cart, {
    atomic,
    review: async () => drafts,
    read: async () => ({ journal, closed: false }),
    prepare: async (op) => {
      return previewPayment(payer, op, 0, atomic ? cart : undefined)
    },
    send: async (tx, index) => {
      const id = hex(tx.hash())
      journal.receipts.push({ tx: id, ledger: index + 1, events: [], envelope: tx.toXDR() })
      return id
    },
  })
  return reconcile(journal)
}

export function previewPayment(payer: Account, op: xdr.Operation, seconds = 0, cart?: Cart) {
  const func = invocation(op)
  if (func.type !== 'hostFunctionTypeInvokeContract') throw Error('Expected a transfer')
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.value),
      subInvocations:
        cart?.seats.map((_, i) => {
          const fn = invocation(seatTransfer(cart, i))
          if (fn.type !== 'hostFunctionTypeInvokeContract') throw Error('Expected a seat transfer')
          return new xdr.SorobanAuthorizedInvocation({
            function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
              fn.value,
            ),
            subInvocations: [],
          })
        }) ?? [],
    }),
  })
  return new TransactionBuilder(payer, { networkPassphrase: network, fee: '1000' })
    .addOperation(Operation.invokeHostFunction({ func, auth: [auth] }))
    .setTimeout(seconds)
    .build()
}
