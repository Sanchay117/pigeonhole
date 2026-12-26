// One persistent process per test. No network. Synthetic signed history is kept
// separate from the disposable index and from the temporary pretix database.
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import {
  Account,
  Contract,
  Keypair,
  StrKey,
  Transaction,
  hash,
  Operation,
  authorizeInvocation,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { network, usdc } from '../lib/assets.ts'
import { checkout, preparePayments, type Draft } from '../lib/checkout.ts'
import { money, stroops, unit, credits, type Invoice, type Receipt } from '../lib/book.ts'
import { checkJointSignatures } from '../lib/settlement-proof.ts'
import { addr, closeOp, hex, i128, lateOp, checkAuthorization } from '../lib/protocol.ts'
import { previewPayment } from '../lib/checkout-preview.ts'
import { reviewedJournal, settlementPlan } from '../lib/settlement.ts'
import { strictReviewer } from '../lib/strict-reviewer.ts'
import {
  builder,
  classicPurchase,
  classicIndex,
  classicRelease,
  checkRelease,
  mux,
  requireSigners,
} from '../lib/classic.ts'
import cases from '../examples/settlement/cases.json'

function setup(rows: Invoice[], initial: Draft[], id: string) {
  const s = cases.find((c) => c.id === id)!
  const invoices = rows.map(({ id, ref, due }) => ({ id, ref, due: money(stroops(due)) }))
  const [shop, review, buyer, pot] = Array.from({ length: 4 }, () => Keypair.random())
  const [treasury, reviewer, payer, escrow] = [shop, review, buyer, pot].map((k) => k.publicKey())
  const m = { treasury, reviewer, payer, escrow, invoices }
  const vault = StrKey.encodeContract(hash(Buffer.from(escrow)))
  const cart = checkout(invoices, vault, treasury, usdc, payer)
  const index = {
    reviewer,
    upload: hex(hash(Buffer.from('lab build'))),
    deploy: hex(hash(Buffer.from(vault))),
  }
  const open = {
    M: { vault: escrow, treasury, addresses: invoices.map((r) => mux(escrow, r.id)) },
    W: { vault, treasury, addresses: cart.seats.map((i) => i.address) },
  }
  const run = async (arm: 'M' | 'W', drafts: Draft[] | null, first: Draft[]) => {
    const isM = arm === 'M'
    const account = new Account(payer, '0')
    const holding = new Account(escrow, '0')
    const sign = (tx: Transaction, ...keys: Keypair[]) => {
      tx.sign(...keys)
      const raw = tx.toXDR()
      requireSigners(
        new Transaction(raw, network),
        keys.map((k) => k.publicKey()),
      )
      return raw
    }
    // Build a test invocation tree locally. The source signs the envelope and
    // the reviewer signs only the Soroban authorization for that invocation.
    const joint = async (from: Account, source: Keypair, op: xdr.Operation) => {
      const [preview] = previewPayment(new Account(from.accountId(), '0'), op, 100).operations
      if (preview.type !== 'invokeHostFunction' || !preview.auth?.length)
        throw Error('Missing invocation')
      const auth = [
        preview.auth[0],
        await authorizeInvocation({
          signer: review,
          validUntilLedgerSeq: 100,
          networkPassphrase: network,
          invocation: preview.auth[0].rootInvocation,
        }),
      ]
      checkAuthorization(auth, preview.func, reviewer)
      const tx = builder(from)
        .addOperation(Operation.invokeHostFunction({ func: preview.func, auth }))
        .setTimeout(100)
        .build()
      const raw = sign(tx, source)
      checkJointSignatures(
        { envelope_xdr: raw, ledger: 5, successful: true },
        source.publicKey(),
        reviewer,
      )
      return { id: hex(tx.hash()), signed: auth.map((e) => e.toXDR('base64')) }
    }
    const history: string[] = []
    const transfer = (i: number, amount: number) =>
      previewPayment(
        account,
        new Contract(usdc).call(
          'transfer',
          addr(payer),
          addr(cart.seats[i].address),
          i128(BigInt(amount) * unit),
        ),
        100,
      )
    const receipt = (envelope: string, i: number): Receipt => ({
      ledger: i + 1,
      events: [],
      envelope,
      tx: hex(new Transaction(envelope, network).hash()),
    })
    if (isM) history.push(sign(classicPurchase(m, account), buyer))
    else
      for (const op of preparePayments(cart, first))
        history.push(sign(previewPayment(account, op, 100), buyer))
    const purchaseApprovals = history.length
    if (s.extraA)
      history.push(
        sign(isM ? classicPurchase(m, account, String(s.extraA)) : transfer(0, s.extraA), buyer),
      )
    const read = () =>
      isM
        ? classicIndex(m, history)
        : new Map(
            settlementPlan(cart, {
              closed: false,
              journal: {
                vault,
                treasury,
                asset: usdc,
                batch: 0,
                invoices,
                receipts: history.map(receipt),
              },
            }).seats.map((r) => [r.id, r.paid]),
          )
    const bySeat = read()
    const received = [...bySeat.values()].reduce((a, b) => a + b, 0n)
    let released = 0n,
      returned = 0n,
      exceptions = 0,
      blocked = 0,
      shopReturns = 0,
      payerReturns = 0,
      reviewReturns = 0
    let close = ''
    let signLate: ((deposit: string, amount: bigint) => Promise<void>) | undefined
    let states: string[] = []
    if (isM) {
      states = invoices.map((r, i) =>
        bySeat.get(r.id)! >= stroops(r.due) && !(i === 1 && s.cancelB === 'before')
          ? 'Matched'
          : 'Returned',
      )
      released = BigInt(states.filter((v) => v === 'Matched').length) * 12n * unit
      returned = received - released
      const link = receipt(history[0], 0).tx
      const payout = classicRelease(m, holding, link, released, returned)
      checkRelease(m, sign(payout, pot, review), link, released, returned)
      close = hex(payout.hash())
    } else {
      const raw = {
        vault,
        treasury,
        asset: usdc,
        batch: 0,
        invoices,
        receipts: history.map(receipt),
      }
      const observed = { closed: false, journal: raw }
      if (!drafts) throw Error('Missing settlement order read')
      const journal = reviewedJournal(cart, observed, drafts)
      const till = { closed: false, journal }
      const noLongerPayable = Error('Order no longer payable')
      let requested: { deposit: string; amount: bigint } | undefined
      const gate = strictReviewer(
        review,
        async (msg, beforeSign) => {
          if (msg.action === 'late') {
            if (!requested || requested.deposit !== msg.deposit || msg.close !== close)
              throw Error('Wrong refund link')
            const op = lateOp(
              vault,
              close,
              requested.deposit,
              payer,
              requested.amount,
              settlementPlan(cart, till).book.digest,
            )
            return { reviewer, signed: (await joint(account, buyer, op)).signed }
          }
          if (msg.action !== 'close') return { reviewer }
          await beforeSign?.()
          const result = await joint(
            new Account(treasury, '0'),
            shop,
            closeOp(msg.journal, msg.index),
          )
          close = result.id
          return { reviewer, signed: result.signed }
        },
        async (_, bound) => {
          if (!bound) return initial
          if (!drafts) throw noLongerPayable
          return drafts
        },
        async () => observed,
        async () => {
          exceptions++
          return true
        },
        async (id) => {
          assert.equal(id, close)
          return { vault, reviewer, digest: settlementPlan(cart, till).book.digest }
        },
      )
      signLate = async (deposit, amount) => {
        requested = { deposit, amount }
        const response = await gate({ action: 'late', close, deposit, auth: [] })
        assert.equal(response.signed?.length, 2)
      }
      await gate({ action: 'enroll', policy: { treasury, asset: usdc, invoices, buyers: [payer] } })
      try {
        await gate({ action: 'close', journal, index, auth: [] })
        const plan = settlementPlan(cart, till)
        states = plan.seats.map((row) => row.state)
        released = plan.book.release
        returned = plan.book.retained
      } catch (e) {
        if (e !== noLongerPayable || s.cancelB !== 'before') throw e
        states = ['Paused', 'Paused']
      }
    }
    const late = BigInt(s.lateA ?? 0) * unit
    if (s.lateA) {
      assert.ok(close)
      const tx = isM ? classicPurchase(m, account, String(s.lateA)) : transfer(0, s.lateA)
      const raw = sign(tx, buyer)
      const link = hex(tx.hash())
      if (isM) {
        assert.equal(
          classicIndex(m, [...history, raw]).get(invoices[0].id)! - bySeat.get(invoices[0].id)!,
          late,
        )
        const refund = classicRelease(m, holding, link, 0n, late)
        if (s.shopOffline) {
          refund.sign(review)
          assert.throws(() => checkRelease(m, refund.toXDR(), link, 0n, late), /approval/)
          blocked++
        } else {
          checkRelease(m, sign(refund, pot, review), link, 0n, late)
          shopReturns++
          reviewReturns++
          returned += late
        }
      } else {
        const [credit] = credits(vault, receipt(raw, history.length + 1), usdc)
        assert.equal(credit.amount, late)
        assert.equal(credit.from, payer)
        assert.ok(signLate)
        await signLate(link, credit.amount)
        payerReturns++
        reviewReturns++
        returned += late
      }
    }
    const erased = s.erase ? bySeat.size : 0
    if (erased) {
      const snapshot = [...bySeat]
      bySeat.clear()
      assert.equal(bySeat.size, 0)
      // Reconstruct the pre-close credit index using only serialized history.
      for (const [key, value] of read()) bySeat.set(key, value)
      assert.deepEqual([...bySeat], snapshot)
      const recovered = invoices.map((o, i) => {
        const paid = bySeat.get(o.id)!
        if (isM)
          return paid >= stroops(o.due) && !(s.cancelB === 'before' && i === 1)
            ? 'Matched'
            : 'Returned'
        const replay = {
          closed: false,
          journal: {
            vault,
            treasury,
            asset: usdc,
            batch: 0,
            invoices,
            receipts: history.map(receipt),
          },
        }
        return settlementPlan(cart, { ...replay, journal: reviewedJournal(cart, replay, drafts!) })
          .seats[i].state
      })
      assert.deepEqual(recovered, states)
      states = recovered
    }
    const held = received + late - released - returned
    assert.ok(held >= 0n)
    return {
      close,
      states,
      received: Number(money(received + late)),
      released: Number(money(released)),
      returned: Number(money(returned)),
      held: Number(money(held)),
      erased,
      purchaseApprovals,
      closeApprovals: close ? 2 : 0,
      exceptions,
      shopReturns,
      blocked,
      payerReturns,
      reviewReturns,
    }
  }
  return { open, run }
}
let session: ReturnType<typeof setup>
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line)
  if (request.rows) {
    session = setup(request.rows, request.initial, request.id)
    console.log(JSON.stringify(session.open))
  } else console.log(JSON.stringify(await session!.run(request.arm, request.drafts, request.first)))
}
