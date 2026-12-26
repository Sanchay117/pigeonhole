import { compareRouting, labels, methods, type Label, type Method } from '../lib/routing.ts'
import './routing.css'

const choices = Object.entries(labels)
const names = {
  memo: ['G + memo', 'Classic payment'],
  muxed: ['M address', 'Muxed account'],
  route: ['W address', 'Protocol 30 contract'],
}
function control(field: Method) {
  const [title, subtitle] = names[field]
  return `<section class="paper pad"><small>${subtitle}</small><h2>${title}</h2>
 <label for="${field}">${field === 'memo' ? 'Memo ID' : 'Destination ID'}</label>
 <select id="${field}">${choices.map(([k, row]) => `<option value="${k}">${row.display}${row.id ? ' · ' + row.id : ''}</option>`).join('')}</select>
 <div id="${field}Result" aria-live="polite"></div></section>`
}
function outcome(result: ReturnType<typeof compareRouting>['memo'], method: Method) {
  const { matched, id, to, pair, allowed } = result
  const correct = matched === 'Seat A'
  const verdict = correct
    ? 'Seat A matched'
    : matched
      ? method === 'route'
        ? 'Keep B, return 12'
        : 'B overpaid by 12'
      : method === 'route'
        ? 'Return 12 at close'
        : 'Needs review'
  const explanation = matched
    ? correct
      ? method === 'memo'
        ? 'The memo identifies seat A.'
        : 'The address carries the ID for seat A. No memo is needed.'
      : method === 'route'
        ? 'B has 24 against 12 due. The reviewer can keep B paid and return 12. A stays unpaid.'
        : 'Both transfers paid B. The importer holds that order for review.'
    : method === 'route'
      ? 'For this enrolled payer, both signers can approve a return at close.'
      : 'The account received funds. The importer has no matching seat.'
  return `<dl><dt>Destination</dt><dd>${to}</dd><dt>Memo</dt><dd>${method === 'memo' && id ? id : 'None'}</dd><dt>Decoded ID</dt><dd>${id ?? 'None'}</dd></dl>
 <strong class="routingGuard">${allowed ? 'Accept both transfers' : 'Block before signing'}</strong>
 <p class="fine">If both transfers bypass checks</p><span class="badge ${correct ? 'green' : 'amber'}">${verdict}</span><p>${explanation}</p>
 <p class="fine">Shop ${result.outcome.shop} · ${method === 'route' ? 'Return ' + result.outcome.returned : 'In review ' + result.outcome.review} USDC</p>
 <details><summary>Inspect both unsigned transfers</summary>${pair.map((p, i) => `<code>${'AB'[i]} · ${p.amount} USDC<br>${p.envelope}</code>`).join('')}</details>`
}
export function showRouting(root: HTMLElement) {
  const presets = [
    ['correct correct correct', 'All correct'],
    ['missing correct correct', 'Drop the memo'],
    ['correct correct missing', 'Remove the W route'],
    ['missing missing missing', 'Strip all IDs'],
    ['other other other', 'All point to B'],
  ]
  root.innerHTML = `<section class="intro"><small>Stellar testnet / Routing comparison</small>
 <h1>Which seat gets paid?</h1><p>One buyer, two seats, 12 USDC each. Change the first payment. The second always points to B. All three checkouts enforce the same amount and seat rules.</p></section>
 <div class="presets" role="group" aria-label="Try a payment">${presets.map(([value, name]) => `<button data-pair="${value}">${name}</button>`).join('')}</div>
 <div class="routes">${methods.map(control).join('')}</div>
 <section class="routeCheck"><div><h3 id="guard" aria-live="polite"></h3>
 <p>M and W both carry the ID in the address. A muxed account works for straightforward routing. Pigeonhole uses a contract to hold the payments until two signers approve the payout and returns. One receipt links back to the book.</p></div>
 <a class="blue" href="#disaster">Try recovery →</a></section>
 <p class="fine">Six unsigned Stellar envelopes decoded locally. The classic examples credit an account directly. An operator can add refunds and recovery separately. The W example projects a direct USDC contract transfer and an approved close. No submissions or wallet compatibility estimates.</p>
 <a class="labLink" href="#workflows">Explore the spreadsheet and pretix results →</a>`
  const select = (m: Method) => root.querySelector<HTMLSelectElement>('#' + m)!
  const buttons = root.querySelectorAll<HTMLButtonElement>('[data-pair]')
  function draw() {
    const values = methods.map((m) => select(m).value as Label)
    const result = compareRouting(values[0], values[2], values[1])
    for (const m of methods)
      root.querySelector('#' + m + 'Result')!.innerHTML = outcome(result[m], m)
    const blocked = methods.filter((m) => !result[m].allowed)
    root.querySelector('#guard')!.textContent =
      blocked.length === 3
        ? 'Every checkout blocks this mistake.'
        : blocked.length
          ? blocked.map((m) => names[m][0]).join(' and ') + ' blocked before signing.'
          : 'All three match both seats.'
    buttons.forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.pair === values.join(' '))),
    )
  }
  for (const m of methods) select(m).onchange = draw
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        methods.forEach((m, i) => (select(m).value = b.dataset.pair!.split(' ')[i]))
        draw()
      }),
  )
  select('memo').value = 'missing'
  draw()
}
