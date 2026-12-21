import sample from '../proof/run-98647abf.json'
import records from '../tests/horizon-32f88080.json'
import event from '../examples/pretix/event.json'
import original from '../examples/pretix/orders.json'
import updated from '../examples/pretix/latest.json'
import { orderCsv, compareTickets, ticketCsv } from '../lib/tickets.ts'
import { recoverAny } from '../lib/verify.ts'

export async function showTickets(
  root: HTMLElement,
  bytes: Uint8Array,
  download: (name: string, body: string, mime: string) => void,
) {
  const data: Record<string, unknown> = records
  const { book } = await recoverAny(sample.late.refund, bytes, async (id, s = '') => data[id + s])
  let latest = true
  function render() {
    const rows = compareTickets(event, original, latest ? updated : original, book)
    const review = rows.filter((r) => r.action === 'Review').length
    const matched = book.rows.filter((r) => r.state === 'Matched').length
    root.innerHTML = `
    <section class="intro"><small>Ink &amp; Fold / pretix test orders</small>
    <h1>Ticket review</h1>
    <p>Three invoices matched. Would you still issue all three tickets?</p></section>
    <div class="layout">
      <section class="paper ledger">
        <div class="bar"><h3>Print night</h3><button class="light" id="roster">Export review CSV</button></div>
        <div class="filters">
        <button aria-pressed="${!latest}" id="original">At close</button>
        <button aria-pressed="${latest}" id="latest">After cancellation</button>
        </div>
        <div class="ticketRow head"><span>Order</span><span>Route</span><span>Payment</span><span>Decision</span></div>
        ${rows.map((r, i) => `<div class="ticketRow"><code>${r.code}</code><b title="${r.ref}">#${book.rows[i].id}</b><span>${book.rows[i].state === 'Matched' ? r.amount + ' USDC' : 'Open'}</span><div><span class="badge ${r.action === 'Hold' ? 'amber' : 'green'}">${r.action}</span><div class="fine">${r.reason}</div></div></div>`).join('')}
        <div class="foot">Synthetic pretix orders · Recorded USDC run · Offline replay</div>
      </section>
      <section class="paper pad"><small>Before issuing tickets</small>
        <h2>${review} for review, ${rows.length - review} on hold</h2>
        <p>${latest ? 'Order BM4EZ was canceled after its 12 USDC payment settled. Hold the ticket and review the payment with the buyer.' : 'Three orders match the original export. The last invoice never received a routed payment before close.'}</p>
        <div class="pair">Matched at close<b>${matched}</b></div>
        <div class="pair">Canceled after close<b>${matched - review}</b></div>
        <div class="pair">Unpaid<b>${rows.length - matched}</b></div>
        <div class="rule"></div>
        <a class="light wide" href="./recover.html#${sample.late.refund}">Check receipts on Horizon ↗</a>
      </section>
    </div>
    <section class="paper pad provenance"><h3>Keep order details local</h3>
    <p>Compare two test order exports against the same receipt. Each invoice reference commits to the original order and event. The public CSV contains that digest, a route and the amount. Keep the original file to link them back to tickets. No tickets or additional refunds are issued here.</p>
    <button class="light" id="plan">Download sample order CSV</button>
    <a class="labLink" href="#checkout">Try a multi-seat checkout →</a>
    <p class="fine">Run <code>npm run tickets</code> for the same example. The CLI also accepts test-mode USD event and order files. Each test dollar maps to one test USDC for this rehearsal.</p></section>`
    root.querySelector<HTMLButtonElement>('#original')!.onclick = () => {
      latest = false
      render()
    }
    root.querySelector<HTMLButtonElement>('#latest')!.onclick = () => {
      latest = true
      render()
    }
    root.querySelector<HTMLButtonElement>('#roster')!.onclick = () =>
      download('order-review.csv', ticketCsv(rows), 'text/csv')
    root.querySelector<HTMLButtonElement>('#plan')!.onclick = () =>
      download('orders.csv', orderCsv(event, original), 'text/csv')
  }
  render()
}
