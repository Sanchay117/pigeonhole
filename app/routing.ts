import { compareRouting, labels, type Label } from '../lib/routing.ts'
import './routing.css'

type Instruction = ReturnType<typeof compareRouting>['memo']
const choices = Object.entries(labels)
function control(field: 'memo' | 'route', title: string, subtitle: string) {
  return `<section class="paper pad"><small>${subtitle}</small><h2>${title}</h2>
    <label for="${field}">${field === 'memo' ? 'Memo ID' : 'Destination ID'}</label>
    <select id="${field}">${choices.map(([k, row]) => `<option value="${k}">${row.display}${row.id ? ' · ' + row.id : ''}</option>`).join('')}</select>
    <div id="${field}Result" aria-live="polite"></div></section>`
}
function outcome(result: Instruction, classic: boolean) {
  const { matched, id, to, envelope } = result
  const correct = matched === 'Seat A'
  const verdict = correct
    ? 'Seat A matched'
    : matched
      ? 'Seat B matched by mistake'
      : classic
        ? 'Needs review'
        : 'Return 12 at close'
  const explanation = matched
    ? correct
      ? classic
        ? 'The memo identifies invoice 4101.'
        : 'The W address carries invoice 4101. No memo is needed.'
      : 'The payment identifies a real invoice at the same price. Its ID points to B.'
    : classic
      ? 'Neither price nor payer distinguishes A from B. This importer leaves the payment unassigned.'
      : 'No invoice matches this destination. The enrolled payer gets the full amount back when both signers close the batch.'
  return `<dl><dt>Destination</dt><dd>${to}</dd><dt>Memo</dt><dd>${classic && id ? id : 'None'}</dd><dt>Decoded ID</dt><dd>${id ?? 'None'}</dd></dl>
    <span class="badge ${correct ? 'green' : 'amber'}">${verdict}</span><p>${explanation}</p>
    <details><summary>Inspect unsigned XDR</summary><code>${envelope}</code></details>`
}
export function showRouting(root: HTMLElement) {
  root.innerHTML = `<section class="intro"><small>Stellar testnet / Routing comparison</small>
    <h1>Where does the invoice ID go?</h1>
    <p>One buyer, two seats at 12 USDC each. The buyer wants A. Change either instruction to see which invoice gets paid.</p></section>
    <div class="presets" role="group" aria-label="Try a payment"><button data-pair="correct correct">Both correct</button><button data-pair="missing correct">Drop the memo</button><button data-pair="correct missing">Remove the route</button><button data-pair="other other">Both point to B</button></div>
    <div class="routes">${control('memo', 'Shared account + memo', 'Classic payment')}${control('route', 'Invoice address', 'Protocol 30 / USDC contract transfer')}</div>
    <section class="routeCheck"><div><h3 id="guard" aria-live="polite"></h3><p>The checkout checks the proposed address against the seat selected before signing. A buyer can still choose the wrong seat at the start.</p></div>
    <a class="blue" href="#checkout">Try checkout →</a></section>
    <p class="fine">Offline example using two unsigned Stellar transactions. The left side models a strict memo ID importer. The right side decodes a direct transfer and projects settlement. Outcomes depend on the receiving service. These cases measure behavior, not error rates.</p>
    <a class="labLink" href="#workflows">Explore the spreadsheet and pretix results →</a>`
  const memo = root.querySelector<HTMLSelectElement>('#memo')!
  const route = root.querySelector<HTMLSelectElement>('#route')!
  const presets = root.querySelectorAll<HTMLButtonElement>('[data-pair]')
  function draw() {
    const result = compareRouting(memo.value as Label, route.value as Label)
    root.querySelector('#memoResult')!.innerHTML = outcome(result.memo, true)
    root.querySelector('#routeResult')!.innerHTML = outcome(result.route, false)
    root.querySelector('#guard')!.textContent = result.issue
      ? 'Checkout blocks this transfer. ' + result.issue
      : 'Checkout accepts the address for A.'
    presets.forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.pair === memo.value + ' ' + route.value)),
    )
  }
  memo.onchange = route.onchange = draw
  presets.forEach(
    (b) =>
      (b.onclick = () => {
        const pair = b.dataset.pair!.split(' ')
        memo.value = pair[0]
        route.value = pair[1]
        draw()
      }),
  )
  memo.value = 'missing'
  draw()
}
