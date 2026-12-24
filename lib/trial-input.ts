import { hash } from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import { previewCart, rehearseCheckout } from './checkout-preview.ts'
import { exactPayments, paymentIssues } from './checkout.ts'
import { simulate } from './comparison-input.ts'
import { destination } from './book.ts'
import { hex } from './protocol.ts'
import fixture from '../examples/comparison.json'
import trials from '../examples/checkout-trial.json'

const { orders } = fixture
const cart = previewCart(orders.map((o) => ({ id: o.route, ref: o.code, due: String(o.due) })))
const original = () =>
  orders.map((o) => ({
    sender: 'buyer',
    route: o.route as string | null,
    reference: 'INK-' + o.code,
    amount: o.due,
  }))
type Payments = ReturnType<typeof original>
function mutate(kind: string) {
  const p = original()
  switch (kind) {
    case 'none':
      break
    case 'swap':
      p.reverse()
      break
    case 'other':
      p[0].reference = 'INK-C0CCC'
      p[0].route = '4199'
      break
    case 'empty':
      p[0].reference = ''
      p[0].route = null
      break
    case 'bundle':
      p[0].amount += p[1].amount
      p[0].reference += ' ' + p.pop()!.reference
      break
    case 'under':
      p[0].amount--
      break
    case 'over':
      p[0].amount++
      break
    case 'duplicate':
      p[1] = { ...p[0] }
      break
    default:
      throw Error('Unknown draft mutation')
  }
  return p
}
function deliver(p: Payments, event: string) {
  switch (event) {
    case 'none':
    case 'cancel':
      break
    case 'reverse':
      p.reverse()
      break
    case 'stop':
      p.pop()
      break
    case 'extra':
      p.push({ ...p[0] })
      break
    case 'lost':
      p[0].reference = ''
      break
    case 'misread':
      p[0].reference = p[1].reference
      break
    case 'bypass':
      p[0].route = p[1].route
      break
    case 'bare':
      p[0].route = null
      break
    default:
      throw Error('Unknown delivery mutation')
  }
  return p
}
const toDrafts = (p: Payments) =>
  p.map(({ route, amount }, i) => ({
    ref: orders[i].code,
    amount: String(amount),
    address: route === null ? cart.vault : destination(cart.vault, route),
  }))

export const arms = ['bank', 'checked', 'routed'] as const
export type Arm = (typeof arms)[number]
export function trialInputs() {
  const batches = trials.flatMap(([id, , mutation, event]) =>
    arms.map((arm) => {
      const p = mutate(mutation)
      const reference = original()
      const blocked =
        arm === 'bank'
          ? false
          : p.length !== orders.length ||
            (arm === 'checked'
              ? p.some(
                  (r, i) =>
                    r.reference !== reference[i].reference || r.amount !== reference[i].amount,
                )
              : paymentIssues(cart, toDrafts(p)).some(Boolean))
      const payments = deliver(blocked ? original() : p, event)
      const canceled = event === 'cancel' ? ['A'] : []
      return {
        id: id + '-' + arm,
        arm,
        blocked,
        payments,
        canceled,
        settlement: simulate(payments),
      }
    }),
  )
  const data = { orders, batches }
  return { ...data, digest: hex(hash(Buffer.from(JSON.stringify(data)))) }
}

// Exercise the full unsigned XDR rehearsal as a cross-check on the guard.
export async function checkTrialDrafts() {
  const input = trialInputs()
  for (const [id, , mutation] of trials) {
    const batch = input.batches.find((b) => b.id === id + '-routed')!
    let rejected = false
    try {
      await rehearseCheckout(cart, toDrafts(mutate(mutation)))
    } catch {
      rejected = true
    }
    if (batch.blocked !== rejected) throw Error('Rehearsal disagrees for ' + id)
    const book = await rehearseCheckout(
      cart,
      toDrafts(batch.blocked ? original() : mutate(mutation)),
    )
    if (book.rows.some((r) => r.state !== 'Matched')) throw Error('Corrected rehearsal failed')
  }
}
