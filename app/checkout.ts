import { atomicClose, verifyPurchase, purchase } from '../lib/atomic-proof.ts'
import { contractFor, type Currency } from '../lib/assets.ts'
import { money, type Invoice } from '../lib/book.ts'
import { exactPayments, paymentIssues, type Cart, type Draft } from '../lib/checkout.ts'
import { previewCart, rehearseCheckout, workshopSeats as options } from '../lib/checkout-preview.ts'
import { checkoutCost } from '../lib/checkout-cost.ts'
import { browserCheckout } from '../lib/recordings.ts'
import { checkSignatures } from '../lib/checkout-evidence.ts'
import './checkout.css'
import { liveNotice } from './resume.ts'

const { shop: guarded, proof: run } = browserCheckout
export function showCheckout(root: HTMLElement, live: (orders: Invoice[], code: Currency) => void) {
  const cost = checkoutCost(run)
  root.innerHTML = `<section class="intro"><small>Ink &amp; Fold / Buyer checkout</small>
  <h1>One signature for the whole cart</h1>
  <p>Check each seat’s address and price, then approve the whole cart once. Either every transfer succeeds or none does.</p><div class="checkoutTools"><a class="labLink" href="#resume">Resume an interrupted checkout →</a><a class="labLink" href="#settlement">Check the Varial purchase →</a></div></section>
  <div class="cartColumns">
    <section class="paper pickSeats">
      <small>Print night</small><h3>Workshop seats</h3>
      <p>Choose two or more seats.</p>
      <div class="seatChoices">${options
        .map(
          (o, i) => `<label>
        <input type="checkbox" value="${o.id}" ${i < 2 ? 'checked' : ''}/>
        <strong>${o.ref}</strong><span>${i === 2 ? 'With kit' : 'Standard'}</span><b>${o.due}</b>
      </label>`,
        )
        .join('')}</div>
      <label class="cartAsset">Test currency<select id="cartCurrency"><option>USDC</option><option>XLM</option></select></label>
      <div class="basket"><small>Cart total</small><h2 id="cartTotal"></h2><p id="cartSummary"></p></div>
    </section>
    <section class="paper paymentReview">
      <div class="bar"><h3>Review payments</h3><span class="previewTag">Offline preview</span></div>
      <p>These are practice addresses. Never send funds to them.</p>
      <div id="seatDrafts"></div>
      <div class="checkoutTools">
        <button class="light" id="swapSeats">Swap addresses</button>
        <button class="light" id="bundleSeats">Combine amounts</button>
        <button class="light" id="resetSeats">Restore exact payments</button>
      </div>
      <div id="cartNotice" role="status"></div>
      <a id="originalBundle" href="#compare-bundle" hidden>See what happens with a single 24 USDC payment →</a>
      <div class="cartActions">
        <button class="blue" id="tryCheckout">Rehearse checkout</button>
        <button class="light" id="liveCheckout">Run on testnet</button>
      </div>
      <p class="fine">The rehearsal builds one unsigned transaction. Testnet uses fresh addresses and a disposable wallet. Wallet setup can require separate approval.</p>
    </section>
  </div>
  <section class="paper seatProof"><div><small>One purchase signature / Testnet</small><h3>One transaction paid for A and B</h3>
    <p id="atomicStatus" role="status">A disposable CLI wallet approved two 12 USDC transfers together. The reviewer blocked reversed seat records. The shop imported the corrected settlement twice.</p>
    <a class="labLink" href="https://horizon-testnet.stellar.org/transactions/${purchase}">Inspect the signed purchase ↗</a></div>
    <div><a class="light" href="./recover.html#${atomicClose}">Recover settlement ↗</a><button class="blue" id="atomicCheck">Verify one signature</button></div>
  </section>
  <section class="paper seatProof"><div><small>Separate payments / Earlier recording</small><h3>Two orders, 24 test USDC</h3>
    <p>The browser reloaded after seat A. The same wallet signed only B on return. A restricted reviewer rejected swapped receipts and approved the corrected book. One operator ran both terminals.</p></div>
    <div><a class="light" href="./recover.html#${guarded.close}">Check the receipt ↗</a>
    <button class="blue" id="inspectSignatures">Verify saved signatures</button></div>
  </section>
  <section class="paper auditProof">
    <small>Recorded payments / Browser wallet</small>
    <h3>What did the buyer sign?</h3>
    <div class="auditGrid">${run.journal.receipts.map(({ tx }, i) => `<a target="_blank" rel="noopener" href="https://horizon-testnet.stellar.org/transactions/${tx}"><b>Route #${run.journal.invoices[i].id} · 12 USDC</b><code>${tx.slice(0, 10)}…${tx.slice(-6)} ↗</code></a>`).join('')}</div>
    <div id="signatureStatus" role="status">Verify both buyer signatures and the reviewer’s signed statement offline.</div>
    <div class="auditFoot"><small>Local pretix / Synthetic orders</small><a target="_blank" rel="noopener" href="https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-${run.close.slice(0, 8)}.json">View import log ↗</a></div>
    <h3>Two imports. One confirmation per seat.</h3>
    <div class="auditGrid">${guarded.after.map((order, i) => `<div><b>Order for route #${order.route}</b><span>Before import <strong>${guarded.before[i].status}</strong></span><span>First import <strong>${order.status}</strong></span><span>Repeat import <strong>${guarded.again[i].confirmations} confirmation</strong></span></div>`).join('')}</div>
    <p class="fine">Stellar records the payments and settlement. The local shop records order status. The 54 USDC workshop in the Inbox is a separate run.</p>
    <details id="checkoutTiming"><summary>How long did this checkout take?</summary>
      <p>${cost.total} seconds from test shop funding to close. Setup took ${cost.setup} seconds. Both payments and the reload took ${cost.payment} seconds. Review and settlement took ${cost.close} seconds.</p>
      <p class="fine">Recorded testnet ledger times · ${cost.events.length} transactions · ${cost.fees} XLM in total fees. Excludes order creation, enrollment before funding and the final imports. <a href="https://github.com/Sanchay117/pigeonhole/blob/main/BENCHMARK.md#two-seat-checkout">Check the timing boundaries ↗</a></p>
    </details>
    <a class="labLink" href="#trial">Compare against bank transfers →</a>
  </section>`
  liveNotice(root)
  const get = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!
  get('#atomicCheck').onclick = async () => {
    const label = get('#atomicStatus')
    try {
      const wasm = await fetch(import.meta.env.BASE_URL + 'pigeonhole.wasm')
      if (!wasm.ok) throw Error('Missing contract')
      await verifyPurchase(new Uint8Array(await wasm.arrayBuffer()))
      label.textContent =
        'Verified from saved records. One buyer signature, two 12 USDC transfers and one 24 USDC payout. Local imports recorded one confirmation per seat.'
    } catch {
      label.textContent = 'Verification failed. Reload and inspect the receipt.'
    }
  }
  get('#inspectSignatures').onclick = async () => {
    const status = get('#signatureStatus')
    try {
      const result = checkSignatures((await browserCheckout.archive()).default, guarded)
      status.textContent =
        result.signatures +
        ' buyer signatures verified. Reviewer signature verified · ' +
        result.rejections +
        ' rejected proposal recorded.'
      status.className = 'verified'
    } catch (error) {
      console.error(error)
      status.className = 'blocked'
      status.textContent = 'Could not verify the saved signatures. Check the receipt and reload.'
    }
    status.closest('section')!.scrollIntoView({ block: 'start' })
  }
  const field = (id: string) => get<HTMLInputElement | HTMLTextAreaElement>('#' + id)
  const panel = get('#seatDrafts')
  const notice = get('#cartNotice')
  const controls = [...root.querySelectorAll<HTMLButtonElement>('.paymentReview button')]
  const selection = [...root.querySelectorAll<HTMLInputElement>('.seatChoices input')]
  const currency = get<HTMLSelectElement>('#cartCurrency')
  let cart: Cart | undefined
  let revision = 0
  function drafts(c: Cart): Draft[] {
    return c.seats.map((seat, i) => ({
      ref: seat.ref,
      amount: field('due' + i).value,
      address: field('dest' + i).value,
    }))
  }
  function status(kind: string, text: string) {
    notice.className = kind
    notice.textContent = text
  }
  function validate() {
    revision++
    if (!cart) return false
    const issues = paymentIssues(cart, drafts(cart))
    issues.forEach((issue, i) => {
      const line = get('#seatLine' + i)
      line.classList.toggle('mistake', !!issue)
      get('#issue' + i).textContent = issue || 'Exact amount and destination'
      const wrong = field('dest' + i).value !== cart!.seats[i].address
      field('dest' + i).setAttribute('aria-invalid', String(wrong))
      field('due' + i).setAttribute('aria-invalid', String(!!issue && !wrong))
    })
    const count = issues.filter(Boolean).length
    const ready = !count
    get<HTMLButtonElement>('#tryCheckout').disabled = !ready
    get<HTMLButtonElement>('#liveCheckout').disabled = !ready
    if (ready)
      status('ready', cart.seats.length + ' payments ready. One signature covers all seats.')
    else
      status(
        'blocked',
        'Checkout blocked. Fix ' +
          count +
          (count === 1 ? ' payment' : ' payments') +
          ' before continuing.',
      )
    return ready
  }
  function restore() {
    if (!cart) return
    exactPayments(cart).forEach((p, i) => {
      field('due' + i).value = p.amount
      field('dest' + i).value = p.address
    })
    validate()
  }
  function update() {
    revision++
    const orders = options.filter((_, i) => selection[i].checked)
    const code = currency.value as Currency
    get('#originalBundle').hidden = !(
      orders.length === 2 &&
      selection[0].checked &&
      selection[1].checked &&
      code === 'USDC'
    )
    controls.forEach((b) => (b.disabled = orders.length < 2))
    if (orders.length < 2) {
      cart = undefined
      panel.replaceChildren()
      get('#cartTotal').textContent = (orders[0]?.due ?? '0') + ' ' + code
      get('#cartSummary').textContent = orders.length + ' of 4 selected'
      status('blocked', 'Choose at least two seats to prepare a checkout.')
      return
    }
    cart = previewCart(orders, contractFor(code))
    get('#cartTotal').textContent = cart.total + ' ' + code
    get('#cartSummary').textContent =
      cart.seats.length + ' seats · ' + cart.seats.length + ' transfers'
    panel.innerHTML = cart.seats
      .map(
        (seat, i) => `<div class="seatLine" id="seatLine${i}">
      <div class="seatLabel"><b>${seat.ref}</b><code>#${seat.id}</code></div>
      <label class="seatAmount">Amount in ${code}<input id="due${i}" inputmode="decimal" maxlength="30" autocomplete="off" aria-label="${seat.ref} amount" aria-describedby="issue${i}"></label>
      <label class="seatAddress">Destination<textarea rows="2" id="dest${i}" maxlength="100" spellcheck="false" autocomplete="off" aria-label="${seat.ref} destination" aria-describedby="issue${i}"></textarea></label>
      <div id="issue${i}" class="seatIssue"></div>
    </div>`,
      )
      .join('')
    restore()
  }
  selection.forEach((el) => (el.onchange = update))
  currency.onchange = update
  panel.oninput = validate
  get('#swapSeats').onclick = () => {
    if (!cart) return
    restore()
    const first = field('dest0').value
    field('dest0').value = field('dest1').value
    field('dest1').value = first
    validate()
  }
  get('#bundleSeats').onclick = () => {
    if (!cart) return
    restore()
    cart.seats.forEach((_, i) => (field('due' + i).value = i === 0 ? cart!.total : '0'))
    validate()
  }
  get('#resetSeats').onclick = restore
  get('#tryCheckout').onclick = async () => {
    if (!cart || !validate()) return
    const version = revision
    const current = cart
    try {
      const book = await rehearseCheckout(current, drafts(current), true)
      if (version !== revision) return
      status(
        'complete',
        'Rehearsal passed. ' +
          book.rows.length +
          ' seats matched, ' +
          money(book.release) +
          ' ' +
          book.code +
          ' allocated, ' +
          money(book.retained) +
          ' returned. One transaction. Nothing was sent.',
      )
    } catch (e) {
      if (version === revision) status('blocked', 'Rehearsal stopped. ' + String(e))
    }
  }
  get('#liveCheckout').onclick = () => {
    if (cart && validate())
      live(
        cart.seats.map(({ id, ref, due }) => ({ id, ref, due })),
        cart.code,
      )
  }
  update()
}
