import { trialRows, trialTotals, trialCsv, trialLabels } from '../lib/trial.ts'
import { arms } from '../lib/trial-input.ts'
import cases from '../examples/checkout-trial.json'
import './comparison.css'
import './trial.css'

export function showTrial(
  root: HTMLElement,
  download: (name: string, body: string, mime: string) => void,
) {
  const base = trialRows()
  const max = trialTotals(base, 'routed').blocked
  root.innerHTML = `<section class="intro"><small>Checkout policy / 16 synthetic carts</small>
 <h1>Who has to try again?</h1><p>Two $12 seats per cart. One cancellation leaves 31 intended tickets. Compare the local pretix bank importer, the same importer with a reference check, and Pigeonhole’s address check.</p></section>
 <section class="paper pad">
 <label class="includeTickets"><input type="checkbox" id="currentTrial" checked>Keep funded seats and return only the excess</label>
 <p class="fine">Uncheck for the original full-return policy. Both versions measure the balance before a separate organizer refund. <a href="#settlement">Compare settlement</a></p>
 <div class="trialRange"><label for="corrected">How many blocked carts do buyers fix?</label>
 <output id="repairCount" for="corrected"></output>
 <input id="corrected" type="range" min="0" max="${max}" value="${max}" step="1">
 <span>All leave</span><span>All correct the draft</span></div>
 <label class="includeTickets"><input type="checkbox" id="resolveTrial" checked>Model explicit reviewer approval for four paused carts</label>
 <div id="trialSummary"  aria-live="polite"></div>
 <p class="fine">Both checks block the same seven damaged drafts. Move the slider to model buyers leaving without paying. The ordinary importer has no prepayment check.</p>
 <button class="light" id="trialDownload">Export all 48 outcomes</button>
 </section>
 <section class="paper pad trialInspect"><div class="caseChoice"><h3>Inspect a cart</h3><div><select id="trialCase" aria-label="Checkout trial cart">${cases.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></div></div>
 <div id="trialDecisions" aria-live="polite"></div>
 <p class="fine">Review counts exception decisions, unresolved money and incorrect confirmations. A paused cart needs a decision before any retry. A retry means an intended ticket is still unpaid. Each cart counts at most once in the combined column.</p>
 </section>
 <section class="paper pad comparisonNotes"><h3>What the clock measured</h3>
 <p>For the original policy we timed 144 first imports into local pretix, then repeated each one. No repeat confirmed an order twice. Median first imports with all drafts corrected took ${arms.map((a) => trialTotals(base, a).medianMs + ' ms for ' + trialLabels[a]).join(', ')}.</p>
 <p>These timings cover local software only. They exclude blockchain waits, signing and human decisions. Review and retry counts estimate workload under these scripted errors. Actual customer behavior is unknown.</p>
 <a class="labLink" href="https://github.com/Sanchay117/pigeonhole/blob/main/TRIAL.md" target="_blank" rel="noopener">Inspect the method and raw data ↗</a>
 <a class="labLink" href="#workflows">Original 20 batches →</a>
 <a class="labLink" href="#checkout">Try checkout →</a></section>`
  const find = (s: string) => root.querySelector<HTMLElement>(s)!
  const range = find('#corrected') as HTMLInputElement
  const current = find('#currentTrial') as HTMLInputElement
  const resolve = find('#resolveTrial') as HTMLInputElement
  const select = find('#trialCase') as HTMLSelectElement
  select.value = 'extra'
  let rows = base
  function detail() {
    find('#trialDecisions').innerHTML = rows
      .filter((r) => r.id === select.value)
      .map(
        (r) => `<div><b>${trialLabels[r.arm]}</b>
   <span>${r.abandoned ? 'Buyer left' : r.blocked ? 'Draft corrected' : 'Delivered'} · Paid ${r.paid.join(' + ') || 'none'}</span>
   ${r.exception ? '<span>' + (r.held ? (r.gate === 'resume' ? 'Paused · finish the unpaid seat' : 'Paused · inspect the payments') : 'Exception approved in simulation') + '</span>' : ''}
   <span>$${r.returned} returned · $${r.pending} unresolved</span></div>`,
      )
      .join('')
  }
  function update() {
    const corrected = +range.value
    rows = trialRows(max - corrected, undefined, resolve.checked, current.checked)
    const count = corrected + ' of ' + max
    find('#repairCount').textContent = count
    range.setAttribute('aria-valuetext', count + ' corrected')
    const results = arms.map((a) => trialTotals(rows, a))
    const [bank, , routed] = results
    const more = routed.correct - bank.correct
    find('#trialSummary').innerHTML =
      `<table class="outcomes"><thead><tr><th scope="col">Workflow</th><th scope="col">Correct tickets</th><th scope="col">Review</th><th scope="col">Retry</th><th scope="col">Either</th><th scope="col">Returned</th><th scope="col">Unresolved</th></tr></thead>
    <tbody>${results.map((r) => `<tr><th scope="row">${r.method}</th><td data-label="Correct">${r.correct} / 31</td><td data-label="Review">${r.review}</td><td data-label="Retry">${r.retry}</td><td data-label="Either">${r.either} / 16</td><td data-label="Returned">$${r.returned}</td><td data-label="Unresolved">$${r.unresolved}</td></tr>`).join('')}</tbody></table>
    <div class="comparisonFinding"><b>${more ? 'Pigeonhole confirms ' + Math.abs(more) + (more > 0 ? ' more' : ' fewer') + ' tickets than ordinary bank import.' : 'Both confirm 24 tickets.'}</b> Pigeonhole requires four exception decisions and one cancellation review. ${resolve.checked ? 'The $' + routed.returned + ' returned assumes approval of all four exceptions.' : 'The four paused carts hold $96. No refund is counted until close.'} These are simulated transfers with local pretix orders.</div>`
    detail()
  }
  current.onchange = update
  resolve.onchange = update
  range.oninput = update
  select.onchange = detail
  find('#trialDownload').onclick = () =>
    download(
      (current.checked ? 'checkout-adjusted-' : 'checkout-trial-') + range.value + '-corrected.csv',
      trialCsv(rows),
      'text/csv',
    )
  update()
}
