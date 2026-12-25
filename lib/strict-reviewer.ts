import { Keypair } from '@stellar/stellar-sdk/base'
import { usdc } from './assets.ts'
import { settlementPlan } from './settlement.ts'
import { checkout, preparePayments, type Draft, type OpenTill } from './checkout.ts'
import { reconcile } from './book.ts'
import type { Policy, RequestReview } from './reviewer.ts'
import { Buffer } from 'buffer'

export type ReviewRecord = {
  reviewer: string
  vault: string
  digest: string
  rejections: number
  signature: string
}
function message(r: Omit<ReviewRecord, 'signature'>) {
  return Buffer.from(
    JSON.stringify([
      'pigeonhole/testnet/pretix-review/v1',
      r.reviewer,
      r.vault,
      r.digest,
      r.rejections,
    ]),
  )
}
export function verifyRecord(r: ReviewRecord) {
  return Keypair.fromPublicKey(r.reviewer).verify(message(r), Buffer.from(r.signature, 'base64'))
}

// A stricter policy for one exact local pretix cart. The signer uses its own
// order read and RPC scan in addition to the usual Horizon reconstruction.
export function strictReviewer(
  key: Keypair,
  review: RequestReview,
  orders: (ids: string[], vault?: string, treasury?: string) => Promise<Draft[]>,
  scan: (vault: string) => Promise<OpenTill>,
  resolve?: (description: string) => Promise<boolean>,
): RequestReview {
  let policy: Policy | undefined
  let used = false
  let rejections = 0
  return async (msg) => {
    if (msg.action === 'identify') return { ...(await review(msg)), strict: true }
    if (msg.action === 'enroll') {
      const p = structuredClone(msg.policy)
      if (
        policy ||
        p.asset !== usdc ||
        p.buyers.length !== 1 ||
        p.invoices.length < 2 ||
        p.invoices.length > 20
      )
        throw Error('Expected one USDC checkout with one buyer')
      const rows = await orders(p.invoices.map((s) => s.id))
      if (
        rows.length !== p.invoices.length ||
        rows.some(
          (r, i) => r.ref !== p.invoices[i].ref || r.amount !== p.invoices[i].due || r.address,
        )
      )
        throw Error('Local pretix orders disagree with enrollment')
      const response = await review(msg)
      policy = p
      return response
    }
    if (!policy || used || msg.action !== 'close')
      throw Error('Expected one enrolled checkout close')
    const { journal: j, index } = msg
    const cart = checkout(policy.invoices, j.vault, policy.treasury, policy.asset, policy.buyers[0])
    const ids = cart.seats.map((s) => s.id)
    const drafts = await orders(ids, j.vault, cart.treasury)
    preparePayments(cart, drafts)
    const independent = await scan(j.vault)
    const plan = settlementPlan(cart, independent)
    if (index.unexpected?.length || BigInt(index.reserve ?? 0) !== 0n)
      throw Error('Reserved transfers require separate investigation')
    const { digest } = plan.book
    if (digest !== reconcile(j).digest) {
      rejections++
      throw Error('Proposed receipts disagree with independent discovery')
    }
    if (!plan.exact) {
      if (!resolve || !(await resolve(plan.description)))
        throw Error('Paused for explicit exception review')
      preparePayments(cart, await orders(ids, j.vault, cart.treasury))
      if (settlementPlan(cart, await scan(j.vault)).book.digest !== digest)
        throw Error('Payment changed during exception review')
    }
    const result = await review(msg)
    if (result.reviewer !== key.publicKey() || !result.signed?.length)
      throw Error('Missing reviewer approval')
    used = true
    const fields = { reviewer: result.reviewer, vault: j.vault, digest, rejections }
    return {
      ...result,
      record: { ...fields, signature: Buffer.from(key.sign(message(fields))).toString('base64') },
    }
  }
}
