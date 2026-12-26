// Offline Django adapter. Use fresh private order commitments, synthetic events
// and the production preflight. Stop before the signer or any network access.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Keypair } from '@stellar/stellar-sdk/base'
import { checkout, exactPayments, type Draft } from '../lib/checkout.ts'
import { money, stroops, type Invoice } from '../lib/book.ts'
import { trialInputs } from '../lib/trial-input.ts'
import { deposit } from '../lib/comparison-input.ts'
import { strictReviewer } from '../lib/strict-reviewer.ts'
import { settlementPlan, reviewedJournal } from '../lib/settlement.ts'
import sample from '../proof/run-7515ed0f.json'

const data: { id: string; invoices: Invoice[]; initial: Draft[]; drafts?: Draft[] }[] = JSON.parse(
  readFileSync(0, 'utf8'),
)
const { vault, treasury, asset } = sample.journal
const { orders, batches } = trialInputs()
const results = []
for (const { id, invoices: rows, initial, drafts } of data) {
  const invoices = rows.map(({ ref, id, due }) => ({ ref, id, due: money(stroops(due)) }))
  const cart = checkout(invoices, vault, treasury, asset, sample.payer)
  if (!drafts) {
    results.push({ vault, treasury, addresses: exactPayments(cart).map((d) => d.address) })
    continue
  }
  const batch = batches.find((b) => b.id === id && b.arm === 'routed')!
  const receipts = batch.payments.map((payment, i) => {
    const slot = orders.findIndex((o) => o.route === payment.route)
    return deposit({ ...payment, route: slot < 0 ? payment.route : invoices[slot].id }, i)
  })
  const journal = { ...sample.journal, invoices, receipts }
  const till = { closed: false, journal }
  const marker = Error('Reached Horizon handoff')
  const request = async (allow: boolean) => {
    const review = strictReviewer(
      Keypair.fromPublicKey(sample.reviewer),
      async (msg) => {
        if (msg.action === 'close') throw marker
        return { reviewer: sample.reviewer }
      },
      async (_, v) => (v ? drafts : initial),
      async () => till,
      allow ? async () => true : undefined,
    )
    await review({
      action: 'enroll',
      policy: { treasury, asset, invoices, buyers: [sample.payer] },
    })
    try {
      await review({
        action: 'close',
        journal: reviewedJournal(cart, till, drafts),
        index: { reviewer: sample.reviewer, upload: sample.upload, deploy: sample.deploy },
        auth: [],
      })
    } catch (e) {
      if (e === marker) return true
      if (e instanceof Error && e.message === 'Paused for explicit exception review') return false
      throw e
    }
    throw Error('Unexpected signature')
  }
  const pass = await request(false)
  if (!pass) assert.equal(await request(true), true)
  // Preserve historical outcomes alongside the current reviewed close.
  const current = process.argv.includes('--current')
  const { book, resume } = settlementPlan(
    cart,
    current ? { ...till, journal: reviewedJournal(cart, till, drafts) } : till,
  )
  const states = invoices.map((o) => book.rows.find((r) => r.id === o.id)!.state)
  if (!current) assert.deepEqual(states, batch.settlement.states)
  results.push({
    id,
    gate: pass ? 'ready' : resume ? 'resume' : 'exception',
    states,
    received: Number(money(book.total)),
    returned: Number(money(book.retained)),
  })
}
console.log(JSON.stringify(results))
