import { authorizeEntry, hash, Keypair, StrKey, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { network, money, reconcile, type Journal, type Invoice } from './book.ts'
import { currency } from './assets.ts'
import { checkAuthorization, invocation, hex, type Index } from './protocol.ts'
import {
  review,
  reviewCancellation,
  reviewLate,
  currentBuild,
  horizon,
  type Read,
} from './verify.ts'

export type Proposal =
  | { action: 'close'; journal: Journal; index: Index }
  | { action: 'cancel'; close: string; route: string }
  | { action: 'late'; close: string; deposit: string }
export type Policy = { treasury: string; asset: string; invoices: Invoice[]; buyers: string[] }
export type Request =
  | { action: 'identify' }
  | { action: 'enroll'; policy: Policy; resume?: { vault: string; index: Index } }
  | (Proposal & { auth: string[] })
export type Response = {
  reviewer: string
  strict?: boolean
  signed?: string[]
  record?: import('./strict-reviewer.ts').ReviewRecord
}
export type RequestReview = (
  message: Request,
  beforeSign?: () => Promise<void>,
) => Promise<Response>
type Consent = (description: string) => Promise<boolean>

// This module runs behind a message boundary. It constructs the operation
// again and never accepts an arbitrary payload, destination or expiry to sign.
export function createReviewer(
  wasm: Uint8Array,
  consent: Consent,
  read: Read = horizon,
  key = Keypair.random(),
  ledger = async () =>
    (await new Server('https://soroban-testnet.stellar.org', { timeout: 30000 }).getLatestLedger())
      .sequence,
): RequestReview {
  if (hex(hash(wasm)) !== currentBuild) throw Error('Unrecognised reviewer build')
  const reviewer = key.publicKey()
  let agreed: Policy | undefined
  const approve = async (text: string) => {
    if (!(await consent(text))) throw Error('Reviewer declined')
  }
  return async (message, beforeSign) => {
    if (message.action === 'identify') return { reviewer }
    if (message.action === 'enroll') {
      if (agreed) throw Error('Reviewer is already enrolled')
      const p = structuredClone(message.policy)
      if (
        !StrKey.isValidEd25519PublicKey(p.treasury) ||
        !p.buyers.every((b) => StrKey.isValidEd25519PublicKey(b)) ||
        !p.buyers.length ||
        p.buyers.length > 5 ||
        new Set([reviewer, p.treasury, ...p.buyers]).size !== p.buyers.length + 2 ||
        !p.invoices.length ||
        p.invoices.length > 20
      )
        throw Error('Invalid roles or order count')
      reconcile({ ...p, vault: p.asset, batch: 0, receipts: [] })
      await approve(
        'Enroll test ' + currency(p.asset) + ' shop and payers?\n' + JSON.stringify(p, null, 2),
      )
      agreed = p
      return { reviewer }
    }
    if (message.action !== 'close' && message.action !== 'cancel' && message.action !== 'late')
      throw Error('Unsupported request')
    let op, description, debit
    if (message.action === 'close') {
      const { journal: j, index } = message
      if (
        !agreed ||
        index.reviewer !== reviewer ||
        agreed.treasury !== j.treasury ||
        agreed.asset !== j.asset ||
        JSON.stringify(j.invoices) !== JSON.stringify(agreed.invoices)
      )
        throw Error('Proposal differs from enrolled shop, asset or orders')
      op = await review(j, index, wasm, new Set(agreed.buyers), read, true)
      const b = reconcile(j)
      description =
        'Close ' +
        j.vault +
        '?\nPay ' +
        money(b.release) +
        ' ' +
        b.code +
        ' to ' +
        j.treasury +
        '\nReturn ' +
        money(b.retained) +
        ' ' +
        b.code +
        ' to original payers.\nBook ' +
        b.digest +
        '\nIsolate ' +
        money(BigInt(index.reserve ?? 0)) +
        ' ' +
        b.code
    } else if (message.action === 'cancel') {
      if (!beforeSign || !agreed) throw Error('Strict cancellation review required')
      const plan = await reviewCancellation(message.close, message.route, wasm, read)
      if (
        plan.original.wasmId !== currentBuild ||
        plan.original.index.reviewer !== reviewer ||
        plan.original.journal.treasury !== agreed.treasury ||
        !agreed.buyers.includes(plan.payer)
      )
        throw Error('Unknown refund parties')
      op = plan.op
      debit = plan.debit
      description =
        'Refund canceled route #' +
        message.route +
        ' from ' +
        agreed.treasury +
        '?\nReturn ' +
        plan.amount +
        ' test USDC to ' +
        plan.payer +
        '\nClose ' +
        message.close
    } else {
      const late = await reviewLate(message.close, message.deposit, wasm, read)
      if (late.result.index.reviewer !== reviewer) throw Error('Different reviewer on this till')
      if (late.result.wasmId !== currentBuild) throw Error('Outdated signing contract')
      op = late.op
      description =
        'Return ' +
        money(late.credit.amount) +
        ' ' +
        late.result.book.code +
        ' to ' +
        late.credit.from +
        '?\nDeposit ' +
        message.deposit +
        '\nClose ' +
        message.close
    }
    const entries = message.auth.map((s) => xdr.SorobanAuthorizationEntry.fromXDR(s, 'base64'))
    checkAuthorization(entries, invocation(op), reviewer, debit)
    await approve(description)
    const expiration = (await ledger()) + 100
    await beforeSign?.()
    const signed = await Promise.all(
      entries.map(async (e) => (await authorizeEntry(e, key, expiration, network)).toXDR('base64')),
    )
    return { reviewer, signed }
  }
}
