import type { RequestReview } from '../lib/reviewer.ts'

export function capacity(args = process.argv.slice(2)) {
  const count = Number(args.find((a) => a.startsWith('--buyers='))?.slice(9) ?? 1)
  if (!Number.isInteger(count) || count < 1 || count > 5)
    throw Error('Choose one to five buyer sessions')
  return count
}

// Keep independent policy snapshots per connection. Reserve routes before
// the first async read, and retain successful bindings across disconnects.
export function reviewPool(
  limit: number,
  create: () => RequestReview,
  findVault?: (close: string) => Promise<string>,
) {
  const approved = new Map<string, RequestReview>()
  const used = new Set<string>()
  let enrolled = 0
  return () => {
    const review = create()
    let busy = false,
      accepted = false
    const serve: RequestReview = async (msg) => {
      if (busy) throw Error('Reviewer busy')
      busy = true
      try {
        if (!accepted && findVault && (msg.action === 'late' || msg.action === 'cancel')) {
          const session = approved.get(await findVault(msg.close))
          if (!session) throw Error('No approved session on this station')
          // Dispatch to the original strict policy. It re-reads the close and
          // checks its digest, key and applicable order before fresh consent.
          return await session(msg)
        }
        if (msg.action === 'close') {
          const response = await review(msg)
          if (accepted && response.record && response.signed?.length)
            approved.set(response.record.vault, serve)
          return response
        }
        if (msg.action !== 'enroll') return await review(msg)
        if (accepted || enrolled >= limit) throw Error('Reviewer at capacity')
        const claims = [
          ...msg.policy.invoices.flatMap((i) => ['id:' + i.id, 'ref:' + i.ref]),
          ...msg.policy.buyers.map((b) => 'buyer:' + b),
        ]
        if (claims.some((k) => used.has(k))) throw Error('Order or wallet is already enrolled')
        enrolled++
        for (const k of claims) used.add(k)
        try {
          const result = await review(msg)
          accepted = true
          return result
        } catch (error) {
          enrolled--
          for (const k of claims) used.delete(k)
          throw error
        }
      } finally {
        busy = false
      }
    }
    return serve
  }
}

// Consent prompts share a terminal. Finish one prompt before presenting
// another, even when an earlier applicant disconnects or is refused.
export function sequentialConsent(ask: (message: string) => Promise<string>) {
  let tail = Promise.resolve()
  return (message: string) => {
    const next = tail.then(() => ask(message))
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }
}
