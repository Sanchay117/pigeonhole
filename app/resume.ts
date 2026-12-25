import { Transaction } from '@stellar/stellar-sdk/base'
import { network } from '../lib/assets.ts'
import { checkout, exactPayments, paySeats, resumePoint, type Checkpoint } from '../lib/checkout.ts'
import { settlementPlan } from '../lib/settlement.ts'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import { browserCheckout } from '../lib/recordings.ts'
import './checkout.css'

const { proof: run, shop } = browserCheckout
const slot = 'pigeonhole/rehearsal/' + run.close.slice(0, 8)
export const liveSlot = 'pigeonhole/live-checkpoint/v1'
export function liveNotice(root: HTMLElement) {
  let raw
  try {
    raw = sessionStorage.getItem(liveSlot)
  } catch {
    return
  }
  if (!raw) return
  const { vault, confirmed, pending, close } = JSON.parse(raw)
  const panel = document.createElement('section')
  panel.className = 'paper auditProof'
  const msg = document.createElement('p')
  msg.textContent =
    'Previous testnet checkout · ' +
    confirmed.length +
    ' confirmed. ' +
    (pending ? 'One transaction has unknown status. Do not resend. ' : '') +
    (close
      ? 'Closed.'
      : 'The temporary signing session ended. Inspect the till before taking further action.') +
    ' ' +
    vault
  msg.style.overflowWrap = 'anywhere'
  panel.append(msg)
  for (const [index, id] of [
    ...confirmed,
    ...(pending ? [pending] : []),
    ...(close ? [close] : []),
  ].entries()) {
    if (!/^[a-f0-9]{64}$/.test(id)) continue
    const a = document.createElement('a')
    a.className = 'light'
    a.href =
      id === close
        ? './recover.html#' + id
        : 'https://horizon-testnet.stellar.org/transactions/' + id
    a.textContent =
      id === close
        ? 'Recover close'
        : id === pending
          ? 'Check pending payment'
          : 'Payment ' + (index + 1)
    panel.append(a)
  }
  const dismiss = document.createElement('button')
  dismiss.className = 'light'
  dismiss.textContent = 'Dismiss receipt links'
  dismiss.onclick = () => {
    sessionStorage.removeItem(liveSlot)
    panel.remove()
  }
  panel.append(dismiss)
  root.prepend(panel)
}
export async function showResume(root: HTMLElement) {
  const docs = (await browserCheckout.archive()).default as Record<string, unknown>
  checkSignatures(docs, shop)
  const j = run.journal
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, run.payer)
  const ids = j.receipts.map((r) => r.tx)
  const read = async (n: number) => ({
    closed: false,
    journal: { ...j, receipts: j.receipts.slice(0, n) },
  })
  const stored = sessionStorage.getItem(slot)
  const stage = stored === 'paid' || stored === 'end' || stored === 'unknown' ? stored : 'paused'
  const saved: Checkpoint = { confirmed: ids.slice(0, stage === 'paid' ? 2 : 1) }
  const till = await read(saved.confirmed.length)
  resumePoint(cart, till, saved)
  const plan = settlementPlan(cart, till)
  const title =
    stage === 'paid'
      ? 'Two seats paid once'
      : stage === 'end'
        ? 'One seat sent for review'
        : stage === 'unknown'
          ? 'Waiting for confirmation'
          : 'The browser reloaded after seat A'
  const detail =
    stage === 'paid'
      ? 'Both buyer signatures verified. The saved close releases 24 USDC.'
      : stage === 'end'
        ? 'B stays unpaid. A reviewer must approve closing with 12 USDC to the shop. A new checkout is needed for B.'
        : stage === 'unknown'
          ? 'B was submitted but the result is unknown. Sending is disabled until its hash appears in the till.'
          : 'We found one matching transfer. Only B still needs payment.'
  root.innerHTML = `<section class="intro"><small>Offline drill / Testnet receipts</small><h1>${title}</h1><p role="status">${detail}</p></section>
  <section class="paper auditProof"><small>Print night / 24 USDC</small>
  <div class="auditGrid">${plan.seats
    .map((r, i) => {
      const tx = r.entries[0]?.tx
      const state = tx
        ? 'Confirmed'
        : stage === 'unknown'
          ? 'Unknown'
          : stage === 'end'
            ? 'Unpaid'
            : 'Remaining'
      return `<div><b>Seat ${'AB'[i]} · Route #${r.id}</b><span>${r.due} USDC <strong>${state}</strong></span>${tx ? `<a href="https://horizon-testnet.stellar.org/transactions/${tx}" target="_blank" rel="noopener">${tx.slice(0, 14)}… ↗</a>` : ''}</div>`
    })
    .join('')}</div>
  <div class="checkoutTools">${stage === 'paused' ? `<button class="blue" id="complete">Pay only B · 12 test USDC</button><button class="light" id="end">Stop with A only</button><button class="light" id="lost">Simulate missing response</button><button class="light" id="reload">Reload page</button>` : stage === 'unknown' ? '<button class="blue" id="find">Find B by transaction hash</button>' : stage === 'paid' ? `<a class="blue" href="./recover.html#${run.close}">Inspect the close ↗</a>` : ''}
  ${stage === 'paused' ? '' : '<button class="light" id="reset">Restart drill</button>'}</div>
  <p class="fine">The <a href="https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-${run.close.slice(0, 8)}.json">local shop log</a> records one real reload after A. The ledger verifies both payments. This offline replay also simulates a missing response and an early stop. No funds move.</p><a href="#checkout">Back to checkout →</a></section>`
  const next = (value: string) => {
    sessionStorage.setItem(slot, value)
    void showResume(root)
  }
  root.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = async () => {
        if (b.id === 'reload') return location.reload()
        if (b.id === 'reset') return next('paused')
        if (b.id === 'find') {
          resumePoint(cart, await read(2), { ...saved, pending: ids[1] })
          return next('paid')
        }
        root.querySelectorAll('button').forEach((x) => (x.disabled = true))
        let count = 1
        try {
          await paySeats(
            cart,
            {
              review: async () => exactPayments(cart),
              read: () => read(count),
              authorize: async () => (b.id === 'end' ? 'finish' : 'pay'),
              prepare: async () => {
                const tx = new Transaction(
                  (docs[ids[1]] as { envelope_xdr: string }).envelope_xdr,
                  network,
                )
                tx.signatures.splice(0)
                return tx
              },
              send: async (_tx, i) => {
                if (i !== 1 || count !== 1) throw Error('Duplicate attempt')
                count++
                return ids[i]
              },
            },
            saved,
          )
          next(count === 1 ? 'end' : b.id === 'lost' ? 'unknown' : 'paid')
        } catch (error) {
          root.textContent = String(error)
        }
      }),
  )
}
