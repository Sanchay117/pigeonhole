// Strong classic control for the two-seat lab. All amounts are pinned test USDC.
import { Buffer } from 'buffer'
import {
  Account,
  Keypair,
  Memo,
  MuxedAccount,
  Operation,
  Transaction,
  TransactionBuilder,
  hash,
} from '@stellar/stellar-sdk/base'
import { dollar, network, usdc } from './assets.ts'
import { money, stroops, type Invoice } from './book.ts'
import { seatBatch } from './checkout.ts'
import { hex } from './protocol.ts'

export type Manifest = {
  invoices: Invoice[]
  payer: string
  escrow: string
  treasury: string
  reviewer: string
}
export const mux = (base: string, id: string) =>
  new MuxedAccount(new Account(base, '0'), id).accountId()
export const builder = (account: Account) =>
  new TransactionBuilder(account, { fee: '1000', networkPassphrase: network })
export function commitment(m: Manifest) {
  const { invoices } = seatBatch(m.invoices)
  if (
    invoices.length !== 2 ||
    invoices.some((i) => i.due !== '12') ||
    new Set([m.escrow, m.payer, m.reviewer, m.treasury]).size !== 4
  )
    throw Error('Expected two distinct seats and independent participants')
  return hash(
    Buffer.from(
      JSON.stringify([
        'pretix-joint-cart/v1',
        network,
        usdc,
        m.escrow,
        m.treasury,
        m.reviewer,
        m.payer,
        invoices.map((i) => [i.ref, i.id, String(stroops(i.due))]),
      ]),
    ),
  )
}

export function classicPurchase(m: Manifest, payer: Account, extra?: string) {
  const tx = builder(payer).addMemo(Memo.hash(commitment(m)))
  for (const row of extra ? [{ ...m.invoices[0], due: extra }] : m.invoices) {
    tx.addOperation(
      Operation.payment({ destination: mux(m.escrow, row.id), asset: dollar, amount: row.due }),
    )
  }
  return tx.setTimeout(100).build()
}

export function requireSigners(tx: Transaction, signers: string[]) {
  if (
    tx.signatures.length !== signers.length ||
    new Set(signers).size !== signers.length ||
    signers.some((address) => {
      const key = Keypair.fromPublicKey(address)
      return !tx.signatures.some(
        (s) =>
          hex(key.signatureHint()) === hex(s.hint.toXDR()) && key.verify(tx.hash(), s.signature),
      )
    })
  )
    throw Error('Missing required approval')
}

export function classicIndex(m: Manifest, history: string[]) {
  const credits = new Map<string, bigint>()
  const seen = new Set<string>()
  for (const [n, raw] of history.entries()) {
    const tx = new Transaction(raw, network)
    requireSigners(tx, [m.payer])
    const id = hex(tx.hash())
    if (
      seen.has(id) ||
      tx.source !== m.payer ||
      tx.memo.type !== 'hash' ||
      !(tx.memo.value instanceof Uint8Array) ||
      hex(tx.memo.value) !== hex(commitment(m)) ||
      tx.operations.length !== (n === 0 ? 2 : 1)
    )
      throw Error('Invalid cart or duplicate envelope')
    seen.add(id)
    for (const [i, op] of tx.operations.entries()) {
      const row = m.invoices[i]
      if (
        op.type !== 'payment' ||
        op.source ||
        !op.asset.equals(dollar) ||
        op.destination !== mux(m.escrow, row.id) ||
        (n === 0 && stroops(op.amount) !== stroops(row.due)) ||
        stroops(op.amount) <= 0n
      )
        throw Error('Wrong amount, asset or seat')
      credits.set(row.id, (credits.get(row.id) ?? 0n) + stroops(op.amount))
    }
  }
  if (!seen.size) throw Error('Missing purchase')
  return credits
}

export function classicRelease(
  m: Manifest,
  account: Account,
  link: string,
  sale: bigint,
  refund: bigint,
) {
  if (
    account.accountId() !== m.escrow ||
    sale < 0n ||
    refund < 0n ||
    !(sale + refund) ||
    !/^[a-f0-9]{64}$/.test(link)
  )
    throw Error('Invalid payout')
  const tx = builder(account).addMemo(Memo.return(Buffer.from(link, 'hex')))
  for (const [destination, amount] of [
    [m.treasury, sale],
    [m.payer, refund],
  ] as const)
    if (amount)
      tx.addOperation(Operation.payment({ destination, asset: dollar, amount: money(amount) }))
  return tx.setTimeout(100).build()
}

export function checkRelease(m: Manifest, raw: string, link: string, sale: bigint, refund: bigint) {
  const tx = new Transaction(raw, network)
  requireSigners(tx, [m.escrow, m.reviewer])
  const expected = classicRelease(m, new Account(m.escrow, '0'), link, sale, refund)
  if (
    tx.source !== m.escrow ||
    tx.memo.type !== 'return' ||
    !(tx.memo.value instanceof Uint8Array) ||
    hex(tx.memo.value) !== link ||
    tx.operations.length !== expected.operations.length ||
    tx.operations.some((op, i) => {
      const e = expected.operations[i]
      return (
        op.type !== 'payment' ||
        op.source ||
        !op.asset.equals(dollar) ||
        e.type !== 'payment' ||
        e.destination !== op.destination ||
        stroops(e.amount) !== stroops(op.amount)
      )
    })
  )
    throw Error('Wrong payout or link')
}
