import { Keypair } from '@stellar/stellar-sdk/base'
import { usdc } from './assets.ts'
import { settlementPlan, reviewedJournal, ReviewChanged } from './settlement.ts'
import { checkout, type Draft, type OpenTill } from './checkout.ts'
import { reconcile, stroops } from './book.ts'
import type { Index } from './protocol.ts'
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

// The read-only walkthrough uses this same refusal before any signing request.
export function checkProposal(expected: string, proposed: import('./book.ts').Journal) {
  if (expected !== reconcile(proposed).digest)
    throw new ReviewChanged('Proposed receipts disagree with independent discovery')
}

// A stricter policy for one exact local pretix cart. The signer uses its own
// order read and RPC scan in addition to the usual Horizon reconstruction.
export function strictReviewer(
  key: Keypair,
  review: RequestReview,
  orders: (
    ids: string[],
    vault?: string,
    treasury?: string,
    refund?: { route: string; close: string },
  ) => Promise<Draft[]>,
  scan: (vault: string) => Promise<OpenTill>,
  resolve?: (description: string) => Promise<boolean>,
  readClose?: (hash: string) => Promise<{ vault: string; digest: string; reviewer: string }>,
  verifyOpen?: (till: OpenTill, index: Index, p: Policy) => Promise<void>,
): RequestReview {
  let policy: Policy | undefined
  let approved: { vault: string; digest: string } | undefined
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
      const ids = p.invoices.map((s) => s.id)
      if (msg.resume) {
        const { vault, index } = msg.resume
        if (!verifyOpen || index.reviewer !== key.publicKey())
          throw Error('Wrong recovery reviewer')
        const cart = checkout(p.invoices, vault, p.treasury, p.asset, p.buyers[0])
        const till = await scan(vault)
        const rows = await orders(ids, vault, p.treasury)
        reviewedJournal(cart, till, rows)
        await verifyOpen(till, index, p)
      } else {
        const rows = await orders(ids)
        if (
          rows.length !== p.invoices.length ||
          rows.some(
            (r, i) =>
              r.canceled !== undefined ||
              r.ref !== p.invoices[i].ref ||
              r.amount !== p.invoices[i].due ||
              r.address,
          )
        )
          throw Error('Local pretix orders disagree with enrollment')
      }
      const response = await review(msg)
      policy = p
      return response
    }
    if (msg.action === 'cancel') {
      if (!policy || !approved || !readClose) throw Error('No approved checkout for cancellation')
      const { vault, digest, reviewer } = await readClose(msg.close)
      if (vault !== approved.vault || digest !== approved.digest || reviewer !== key.publicKey())
        throw Error('Cancellation belongs to another checkout')
      const cart = checkout(policy.invoices, vault, policy.treasury, policy.asset, policy.buyers[0])
      const seat = cart.seats.find((s) => s.id === msg.route)
      if (!seat) throw Error('Unknown order')
      const check = async () => {
        const rows = await orders(
          cart.seats.map((s) => s.id),
          vault,
          cart.treasury,
          { route: seat.id, close: msg.close },
        )
        const row = rows[0]
        if (
          rows.length !== 1 ||
          row.canceled !== true ||
          row.ref !== seat.ref ||
          row.address !== seat.address ||
          stroops(row.amount) !== stroops(seat.due)
        )
          throw Error('Canceled order or refund status changed')
      }
      await check()
      return review(msg, check)
    }
    if (msg.action === 'late') {
      if (!approved || !readClose) throw Error('No approved checkout for late return')
      const closed = await readClose(msg.close)
      if (
        closed.vault !== approved.vault ||
        closed.digest !== approved.digest ||
        closed.reviewer !== key.publicKey()
      )
        throw Error('Late return belongs to another checkout')
      // The underlying reviewer independently reconstructs the deposit and
      // demands fresh consent plus the original payer's authorization.
      return review(msg)
    }
    if (!policy || approved || msg.action !== 'close')
      throw Error('Expected one enrolled checkout close')
    const { journal: j, index } = msg
    const cart = checkout(policy.invoices, j.vault, policy.treasury, policy.asset, policy.buyers[0])
    const ids = cart.seats.map((s) => s.id)
    const inspect = async () => {
      const till = await scan(j.vault)
      const drafts = await orders(ids, j.vault, cart.treasury)
      return settlementPlan(cart, { ...till, journal: reviewedJournal(cart, till, drafts) })
    }
    const plan = await inspect()
    if (index.unexpected?.length || BigInt(index.reserve ?? 0) !== 0n)
      throw Error('Reserved transfers require separate investigation')
    const { digest } = plan.book
    try {
      checkProposal(digest, j)
    } catch (e) {
      if (e instanceof ReviewChanged) rejections++
      throw e
    }
    if (!plan.exact) {
      if (!resolve || !(await resolve(plan.description)))
        throw Error('Paused for explicit exception review')
      if ((await inspect()).book.digest !== digest)
        throw new ReviewChanged('Payment changed during exception review')
    }
    const result = await review(msg, async () => {
      if ((await inspect()).book.digest !== digest)
        throw new ReviewChanged('Orders or receipts changed during approval')
    })
    if (result.reviewer !== key.publicKey() || !result.signed?.length)
      throw Error('Missing reviewer approval')
    approved = { vault: j.vault, digest }
    const fields = { reviewer: result.reviewer, vault: j.vault, digest, rejections }
    return {
      ...result,
      record: { ...fields, signature: Buffer.from(key.sign(message(fields))).toString('base64') },
    }
  }
}
