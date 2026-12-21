import {
  compareWorkflows,
  comparisonCsv,
  methods,
  names,
  summarize,
  type Row,
} from '../lib/comparison.ts'
import data from '../examples/comparison.json'
import evidence from '../proof/comparison-pretix.json'
import './comparison.css'

const tickets = (keys: string[]) => (keys.length ? keys.join(' + ') : 'None')
const groups = ['All batches', ...new Set(data.cases.map((b) => b.group))]
const guide = [
  'All three methods agree on the controls. pretix confirms the most intended tickets here. Pigeonhole leaves the least money unresolved, partly by returning non-exact payments in full.',
  'All three methods handle clean payments, reversed arrival, installments, an unpaid order and a reformatted reference.',
  'Each payment reaches the correct route. A missing, mistyped or incorrect reference changes what both text-based methods can confirm.',
  'Each bank reference is correct. A payment to the wrong valid route can confirm the wrong ticket. A route proves the destination, not the buyer’s intent.',
  'When both labels are wrong, all three methods can confirm the wrong seat. When both are absent, Pigeonhole returns the payment.',
  'pretix can divide one transfer across two orders. Pigeonhole separates unenrolled senders and returns non-exact payments in full. The buyer may need to pay again.',
]
function totals(rows: Row[]) {
  const target = rows.reduce((s, b) => s + b.expected.length, 0)
  const count = rows.reduce((s, b) => s + b.payments.length, 0)
  const gross = summarize(rows, 'sheet').gross
  return `<div class="context"><b>${rows.length} batches</b> / ${count} transfers / $${gross} received / ${target} intended tickets</div>
 <table class="outcomes"><thead><tr><th scope="col">Workflow</th><th scope="col">Correct tickets</th><th scope="col">Wrong</th><th scope="col">Missed</th><th scope="col">Follow-up batches</th><th scope="col">Returned</th><th scope="col">Unresolved</th></tr></thead>
 <tbody>${methods
   .map((m) => {
     const t = summarize(rows, m)
     return `<tr><th scope="row">${names[m]}</th>
   <td data-label="Correct"><span class="countBar"><i style="width:${(100 * t.correct) / target}%"></i></span>${t.correct} / ${target}</td>
   <td data-label="Wrong">${t.wrong}</td><td data-label="Missed">${t.missed}</td>
   <td data-label="Follow-up">${t.followUp} / ${rows.length}</td>
   <td data-label="Returned">$${t.returned}</td><td data-label="Unresolved">$${t.pending}</td></tr>`
   })
   .join('')}</tbody></table>`
}
function batchDetails(b: Row) {
  return `<div class="caseFacts"><div><small>Payment details</small><p>${b.note}</p>
 <div class="paymentsList">${b.payments.map((p) => `<div><b>$${p.amount} from ${p.sender}</b><code>${p.reference || 'No reference'}</code><code>${p.route ? '#' + p.route : 'No route'}</code></div>`).join('')}</div>
 <p class="fine">Seat A uses INK-A0AAA and #4101. Seat B uses INK-B0BBB and #4102. Each costs $12.</p></div>
 <div><small>Intended tickets</small><h3>${tickets(b.expected)}</h3>
 ${methods
   .map((m) => {
     const r = b.results[m]
     return `<div class="methodDecision"><div><b>${names[m]}</b><span class="badge ${r.wrong ? 'amber' : r.missed ? 'gray' : 'green'}">Paid · ${tickets(r.paid)}</span></div>
    <p>${r.wrong ? r.wrong + ' wrong · ' : ''}${r.missed ? r.missed + ' missed · ' : ''}$${r.applied} applied · $${r.returned} returned · $${r.pending} unresolved</p></div>`
   })
   .join('')}</div></div>`
}

export function showComparison(
  root: HTMLElement,
  download: (name: string, body: string, mime: string) => void,
) {
  const rows = compareWorkflows()
  const subsets = groups.map((g, i) => (i === 0 ? rows : rows.filter((r) => r.group === g)))
  root.innerHTML = `<section class="intro"><small>Workflow comparison / Synthetic orders</small>
 <h1>Which tickets get paid?</h1>
 <p>Same orders, three ways to match payments. Choose a group to see when the results change.</p></section>
 <section class="paper pad">
 <div class="batchGroups" role="group" aria-label="Select batches">${groups.map((g, i) => `<button aria-pressed="${i === 0}">${g} <span>${subsets[i].length}</span></button>`).join('')}</div>
 <div id="comparisonResults" aria-live="polite"></div>
 <div class="compareFoot"><p class="fine">Follow-up counts batches with unresolved funds. It excludes buyer retries and undetected mistakes. All amounts are simulated USD.</p><button class="light" id="decisions">Export results CSV</button></div></section>
 <section class="paper pad">
 <div class="caseChoice"><h3>Inspect a batch</h3><div><button class="light" id="previousBatch" aria-label="Previous batch">←</button>
 <select id="batchChoice" aria-label="Batch"></select><button class="light" id="nextBatch" aria-label="Next batch">→</button></div></div>
 <div id="comparisonCase" aria-live="polite"></div></section>
 <section class="paper pad comparisonNotes"><h3>How to check the results</h3>
 <p>These deliberately selected cases test behavior. Their frequency says nothing about how often customers make mistakes. The organizer’s intended tickets were fixed before the run. A wrong confirmation can leave no money unresolved.</p>
 <p>The spreadsheet sums normalized references. We imported the same payments into pretix ${evidence.pretix}, then tested the Pigeonhole provider in a separate local checkout. The browser replays captured checkout decisions and recalculates the settlement with synthetic Stellar events. No funds moved.</p>
 <p>For the complete set, run <code>npm run compare</code>. The workbook covers all 20 batches, even when this view is filtered.</p>
 <a class="light" download href="${import.meta.env.BASE_URL}comparison.xlsx">Download spreadsheet (.xlsx)</a>
 <a class="labLink" href="#challenge">Try the challenge →</a></section>`
  const get = (s: string) => root.querySelector<HTMLElement>(s)!
  const select = root.querySelector<HTMLSelectElement>('#batchChoice')!
  const buttons = root.querySelectorAll<HTMLButtonElement>('.batchGroups button')
  let current = rows
  const detail = () => {
    get('#comparisonCase').innerHTML = batchDetails(current[select.selectedIndex])
  }
  const choose = (index: number) => {
    current = subsets[index]
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
    get('#comparisonResults').innerHTML =
      totals(current) + `<p class="comparisonFinding">${guide[index]}</p>`
    select.replaceChildren(...current.map((b) => new Option(b.name, b.id)))
    if (index === 0) select.value = 'wrong-text'
    detail()
  }
  buttons.forEach((button, i) => (button.onclick = () => choose(i)))
  select.onchange = detail
  for (const [query, direction] of [
    ['#previousBatch', -1],
    ['#nextBatch', 1],
  ] as const)
    get(query).onclick = () => {
      select.selectedIndex = (select.selectedIndex + direction + current.length) % current.length
      detail()
    }
  get('#decisions').onclick = () =>
    download('pigeonhole-comparison.csv', comparisonCsv(current), 'text/csv')
  choose(0)
}
