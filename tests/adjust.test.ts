import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile, unit } from '../lib/book.ts'
import { checkPayouts } from '../lib/verify.ts'
import { issuer } from '../lib/assets.ts'
import { exportCsv } from '../lib/export.ts'
import { deposit } from '../lib/comparison-input.ts'
import sample from '../proof/run-7515ed0f.json'

const invoices = ['2', '10'].map((id) => ({ id, due: '12', ref: 'seat' + id }))
const receipts = invoices.map(({ id }, i) =>
  deposit({ reference: 'A', sender: 'buyer', route: id, amount: i ? 12 : 14 }, i),
)
const raw = { ...sample.journal, invoices, receipts }
const settled = { ...raw, canceled: ['10'] }
test('the close binds cancellations, caps the kept seat and returns exactly the difference', () => {
  const book = reconcile(settled)
  assert.deepEqual([book.total, book.release, book.retained], [26n * unit, 12n * unit, 14n * unit])
  assert.deepEqual(
    book.rows.map((r) => [r.state, r.applied, r.returned]),
    [
      ['Canceled', 0n, 12n * unit],
      ['Matched', 12n * unit, 2n * unit],
    ],
  )
  assert.match(exportCsv(book, true), /14,Matched,[0-9]+,2/)
  assert.equal(reconcile({ ...raw, canceled: [] }).release, 24n * unit)
  assert.equal(reconcile({ ...raw, canceled: ['2', '10'] }).release, 0n)
  assert.equal(
    new Set(
      [
        book,
        reconcile(raw),
        reconcile({ ...raw, canceled: [] }),
        reconcile({ ...raw, canceled: ['2'] }),
      ].map((b) => b.digest),
    ).size,
    4,
  )
  for (const canceled of [['2', '2'], ['10', '2'], ['88']])
    assert.throws(() => reconcile({ ...raw, canceled }))
  assert.throws(() =>
    reconcile({
      ...settled,
      receipts: [
        ...receipts,
        deposit({ route: '2', reference: 'A', sender: 'guest', amount: 1 }, 2),
      ],
    }),
  )
  const asset = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer }
  const effects = [
    { ...asset, account: '', contract: raw.vault, type: 'contract_debited', amount: '26' },
    { ...asset, account: raw.treasury, type: 'account_credited', amount: '12' },
    { ...asset, account: sample.payer, type: 'account_credited', amount: '14' },
  ]
  checkPayouts(settled, effects)
  assert.throws(() =>
    checkPayouts(settled, [
      effects[0],
      { ...effects[1], amount: '14' },
      { ...effects[2], amount: '12' },
    ]),
  )
})

import { Keypair } from '@stellar/stellar-sdk/base'
import { checkout, exactPayments, preparePayments, fundedProgress } from '../lib/checkout.ts'
import { reviewedJournal, settlementPlan } from '../lib/settlement.ts'
import { strictReviewer } from '../lib/strict-reviewer.ts'
import adjusted from '../proof/settlement-adjusted.json'
import prior from '../proof/settlement.json'
const cart = checkout(invoices, raw.vault, raw.treasury, raw.asset, sample.payer)
const drafts = exactPayments(cart)
const orders = [drafts[0], { ...drafts[1], canceled: true as const }]
const observed = { closed: false, journal: raw }
test('orders remain unpayable after cancellation, the bound read can still return funds', () => {
  assert.throws(() => preparePayments(cart, orders), /Canceled/)
  assert.deepEqual(reviewedJournal(cart, observed, orders), settled)
  assert.deepEqual(reviewedJournal(cart, observed, drafts).canceled, [])
  assert.throws(() => reviewedJournal(cart, observed, orders.slice().reverse()))
  assert.throws(() => reviewedJournal(cart, { ...observed, journal: settled }, drafts))
  assert.equal(settlementPlan(cart, { closed: false, journal: settled }).exact, false)
  const exact = deposit({ route: '2', sender: 'buyer', amount: 12, reference: 'A' }, 2)
  const state = { closed: false, journal: { ...raw, receipts: [exact, receipts[0]] } }
  assert.equal(fundedProgress(cart, state, [exact.tx]), false)
  assert.equal(
    fundedProgress(cart, { ...state, journal: { ...raw, receipts: [exact, ...receipts] } }, [
      exact.tx,
    ]),
    true,
  )
  assert.throws(() => fundedProgress(cart, state, [receipts[0].tx]))
  assert.throws(() =>
    fundedProgress(
      cart,
      {
        ...state,
        journal: {
          ...raw,
          receipts: [exact, deposit({ sender: 'guest', amount: 1, route: '2', reference: 'A' }, 4)],
        },
      },
      [exact.tx],
    ),
  )
})
test('reviewer rejects a substituted cancellation with identical totals and rechecks after consent', async () => {
  const key = Keypair.random(),
    reviewer = key.publicKey()
  let change = true,
    dialog = false
  const gate = strictReviewer(
    key,
    async (msg, beforeSign) => {
      if (msg.action === 'close') {
        dialog = true
        await beforeSign!()
        return { reviewer, signed: ['stub'] }
      }
      return { reviewer }
    },
    async (_, v) =>
      !v ? drafts.map((d) => ({ ...d, address: '' })) : change && dialog ? drafts : orders,
    async () => observed,
    async (d) => d.includes('return 2') && d.includes('return 12'),
  )
  await gate({
    action: 'enroll',
    policy: { asset: raw.asset, invoices, treasury: raw.treasury, buyers: [cart.payer] },
  })
  const close = {
    action: 'close' as const,
    journal: settled,
    index: { reviewer, upload: sample.upload, deploy: sample.deploy },
    auth: [],
  }
  for (const journal of [raw, { ...raw, canceled: [] }, { ...raw, canceled: ['2'] }])
    await assert.rejects(gate({ ...close, journal }), /disagree/)
  await assert.rejects(gate(close), /changed during approval/)
  change = false
  assert.equal((await gate(close)).record?.rejections, 3)
})
test('all nine original inputs preserve M and confirm every eligible funded seat without rebooking', () => {
  assert.equal(adjusted.sha256, prior.sha256)
  assert.deepEqual(Object.keys(adjusted.cases), Object.keys(prior.cases))
  const rows = Object.values(adjusted.cases)
  for (const [i, { M, W }] of rows.entries()) {
    assert.deepEqual(M, Object.values(prior.cases)[i].M)
    assert.deepEqual(W.paid, W.active)
    assert.equal(W.held + W.duplicates + W.wrong + W.rebook, 0)
    assert.equal(W.received, W.released + W.returned)
    assert.equal(W.unresolved, W.canceledPayout)
    assert.ok(!W.repeat.includes('confirmed'))
  }
  assert.equal(rows.flatMap((r) => r.W.paid).length, 14)
  assert.deepEqual(
    ['released', 'returned', 'unresolved', 'exceptions'].map((k) =>
      rows.reduce((n, { W }) => n + Number(W[k as keyof typeof W]), 0),
    ),
    [204, 24, 36, 4],
  )
})

import { checkAdjustment } from '../lib/settlement-proof.ts'
import adjustedRun from '../proof/run-68af9ae6.json'
import captured from './horizon-68af9ae6.json'
import shop from '../proof/pretix-68af9ae6.json'
import { recoverAny, verify } from '../lib/verify.ts'
import { readFileSync } from 'node:fs'
test('one public close proves the split, both signers and the route that was canceled', async () => {
  const wasm = readFileSync('public/pigeonhole.wasm')
  const docs: Record<string, any> = captured
  const read = async (id: string, suffix = '') => docs[id + suffix]
  const book = await verify(adjustedRun, wasm, read)
  const recovered = await recoverAny(adjustedRun.close, wasm, read)
  assert.deepEqual(recovered.journal.canceled, [adjustedRun.journal.invoices[1].id])
  assert.equal(recovered.book.digest, book.digest)
  assert.equal(checkAdjustment(book, docs).close, shop.close)
  const wrong = structuredClone(shop)
  wrong.again[1].confirmations++
  assert.throws(() => checkAdjustment(book, docs, wrong), /imports/)
  const altered = structuredClone(adjustedRun)
  altered.journal.canceled = [altered.journal.invoices[0].id]
  altered.digest = reconcile(altered.journal).digest
  await assert.rejects(verify(altered, wasm, read), /differs/)
})

import { prepareReviewedClose, ReviewChanged } from '../lib/settlement.ts'
test('a cancellation during approval requires a fresh proposal and an explicit second decision', async () => {
  let proposed = reviewedJournal(cart, observed, drafts)
  let current = drafts
  let prompts = 0,
    refreshes = 0,
    signatures = 0
  const key = Keypair.random(),
    reviewer = key.publicKey()
  const gate = strictReviewer(
    key,
    async (msg, check) => {
      if (msg.action === 'close') {
        current = orders
        await check!()
        signatures++
        return { reviewer, signed: ['stub'] }
      }
      return { reviewer }
    },
    async (_, v) => (v ? current : drafts.map((d) => ({ ...d, address: '' }))),
    async () => observed,
    async () => {
      prompts++
      return true
    },
  )
  await gate({
    action: 'enroll',
    policy: { asset: raw.asset, invoices, treasury: raw.treasury, buyers: [cart.payer] },
  })
  const reply = await prepareReviewedClose(
    () =>
      gate({
        action: 'close',
        journal: proposed,
        index: { reviewer, upload: sample.upload, deploy: sample.deploy },
        auth: [],
      }),
    async () => {
      refreshes++
      proposed = reviewedJournal(cart, observed, current)
    },
  )
  assert.equal(reply.record?.digest, reconcile(settled).digest)
  assert.deepEqual([prompts, refreshes, signatures], [2, 1, 1])
  for (const error of [Error('declined'), Error('Timeout'), Error('Disconnected')]) {
    await assert.rejects(
      prepareReviewedClose(
        async () => {
          throw error
        },
        async () => {
          refreshes++
        },
      ),
      error,
    )
  }
  assert.equal(refreshes, 1)
  await assert.rejects(
    prepareReviewedClose(
      async () => {
        throw new ReviewChanged('busy')
      },
      async () => {
        refreshes++
      },
    ),
    /busy/,
  )
  assert.equal(refreshes, 2)
})

import { cancellationPlan, checkCancellationEffects } from '../lib/verify.ts'
test('merchant cancellation is capped at net price and debits only the original treasury', () => {
  const close = sample.close
  const { amount, payer } = cancellationPlan(settled, close, '2')
  assert.equal(amount, '12')
  assert.equal(payer, sample.payer)
  assert.throws(() => cancellationPlan(settled, close, '10'))
  assert.throws(() => cancellationPlan(settled, close, '3'))
  const asset = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer, amount }
  const debit = { ...asset, account: raw.treasury, type: 'account_debited' }
  const credit = { ...asset, account: payer, type: 'account_credited' }
  checkCancellationEffects(settled, close, '2', [debit, credit])
  for (const altered of [
    [{ ...debit, account: raw.vault }, credit],
    [debit, { ...credit, account: raw.treasury }],
    [debit, { ...credit, amount: '14' }],
    [debit, credit, credit],
  ])
    assert.throws(() => checkCancellationEffects(settled, close, '2', altered))
  const csv = exportCsv(reconcile(settled), {
    close,
    reserve: 0n,
    cancellation: { amount, route: '2', payer, refund: 'a'.repeat(64) },
  })
  assert.match(csv, /,2,,,,Merchant refund,a{64},12/)
})
