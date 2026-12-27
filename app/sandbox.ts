import { money } from '../lib/book.ts'
import { newSale, replaySale, type Action, type Sale } from '../lib/sandbox.ts'
import { ReviewChanged } from '../lib/settlement.ts'
import './sandbox.css'

const key = 'ph:sandbox:v1'
const button = (id: string, label: string, primary = false) =>
  `<button class="${primary ? 'blue' : 'light'}" data-do="${id}">${label}</button>`
export function showSandbox(root: HTMLElement, download: (name: string, text: string) => void) {
  root.innerHTML = `<section class="intro"><small>Merchant sandbox / Offline</small><h1>Run your own workshop</h1>
 <p>Set prices, cancel a seat and try importing twice. An unfunded browser key signs your practice purchase. Payouts, outages and ticket imports are simulations.</p></section>
 <div class="deskGrid"><section class="paper" id="orderDesk"></section>
 <section class="paper" id="tillDesk"><small>Cash book / Test USDC</small><div id="balances"></div>
 <h3>Activity</h3><ol id="history"></ol></section></div>
 <div id="deskNotice" role="status"></div>
 <div class="deskActions"><a class="labLink" href="#checkout">Check the real testnet purchase →</a>
 <a class="labLink" href="https://github.com/Sanchay117/pigeonhole/blob/main/integration/README.md#replay-your-sandbox-cart">Replay in local pretix ↗</a></div>`
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const notice = get('deskNotice')
  const order = get('orderDesk')
  const balances = (values: string[]) => {
    get('balances').innerHTML = ['In till', 'Organizer', 'Returned', 'Still owed']
      .map((k, i) => `<div><span>${k}</span><b>${values[i]}</b></div>`)
      .join('')
  }
  const history = (rows: string[]) =>
    get('history').replaceChildren(
      ...rows.toReversed().map((text) => {
        const li = document.createElement('li')
        li.textContent = text
        return li
      }),
    )
  const starting = () => {
    order.innerHTML = `<small>01 / Create order</small><h2>Two workshop seats</h2><p>Choose up to 90 test USDC in total.</p>
  <form><div class="pricePair">${['A', 'B'].map((k) => `<label>Seat ${k}<input id="price${k}" inputmode="decimal" value="12" maxlength="5" required /></label>`).join('')}</div>
  <div class="deskActions"><button class="blue" type="submit">Sign practice cart</button><button class="light" type="button" data-do="swap">Try swapped addresses</button></div></form>
  <p>To test a wrong refund, keep the prices equal. After signing, cancel B and try to refund A.</p>`
    balances(['0', '0', '0', '0'])
    history(['Waiting for a practice purchase. No wallet connection or network fees.'])
    order.querySelector('form')!.onsubmit = (event) => {
      event.preventDefault()
      act('sign')
    }
  }
  let sale: Sale | undefined
  function render(value: Sale) {
    const r = replaySale(value)
    sessionStorage.setItem(key, JSON.stringify(value))
    sale = value
    const { cart, canceled, settled, lost, issued, refund, due } = r
    const next = lost
      ? 'Response missing'
      : !settled
        ? 'Review the payout'
        : due
          ? 'Refund due'
          : !r.imports
            ? 'Ready for import'
            : 'Ticket register'
    const controls = lost
      ? button('recover', 'Recover from receipt', true)
      : [
          !settled
            ? button('settle', 'Approve payout', true)
            : button('import', r.imports ? 'Repeat import' : 'Import tickets', !due),
          due || refund
            ? button('refund', refund ? 'Retry refund' : 'Refund ' + money(due) + ' USDC', !!due)
            : '',
          canceled === -1
            ? button('cancel A', 'Cancel A') + button('cancel B', 'Cancel B')
            : !settled
              ? button('wrong', 'Try refunding ' + (canceled ? 'A' : 'B') + ' instead')
              : '',
          !settled ? button('lose response', 'Lose payment response') : '',
        ].join('')
    order.innerHTML = `<small>${settled ? '03 / After payout' : '02 / Before payout'}</small>
   <h2>${next}</h2>
   ${cart.seats.map((s, i) => `<div class="deskTicket"><b>${'AB'[i]}</b><div><strong>${s.due} USDC</strong><span>${lost ? 'Check receipt' : canceled === i ? 'Canceled' : issued.has(s.id) ? 'Ticket issued' : settled ? 'Awaiting import' : 'Paid · Held'}</span></div><code>#${s.id}</code></div>`).join('')}
   <div class="deskActions">${controls}</div>
   <p>${lost ? 'This tab reloaded. Check the original signed purchase before taking action.' : !settled ? 'A cancellation now returns the seat price from the till.' : due ? 'The organizer already received the money. Return it to the original buyer.' : 'A repeated import cannot issue a second ticket.'}</p>
   <div class="deskActions">${button('export', 'Download exercise')}${button('reset', 'New cart')}</div>
   <details><summary>Signed practice receipt</summary><code>${r.tx}</code><p>One signature · Two transfers · Stored in this tab only</p></details>`
    history(r.log)
    balances(lost ? ['?', '0', '0', '0'] : [r.held, r.shop, r.returned, r.due].map(money))
    notice.textContent = r.log.at(-1)!
    notice.className = ''
  }
  function act(id: string) {
    try {
      if (id === 'reset') {
        sessionStorage.removeItem(key)
        sale = undefined
        notice.textContent = ''
        starting()
        return
      }
      if (id === 'sign' || id === 'swap') {
        render(
          newSale(
            ['A', 'B'].map((k) => (get('price' + k) as HTMLInputElement).value.trim()),
            id === 'swap',
          ),
        )
        return
      }
      if (!sale) return
      if (id === 'wrong') {
        replaySale(sale).checkWrongSeat()
        return
      }
      if (id === 'export') {
        download('workshop-practice.json', JSON.stringify(sale, null, 2))
        return
      }
      render({ ...sale, actions: [...sale.actions, id as Action] })
      if (id === 'lose response') location.reload()
    } catch (error) {
      notice.className = 'refused'
      notice.textContent =
        error instanceof ReviewChanged
          ? 'Refused. The cancellation names a different seat. No payout made.'
          : String(error)
    }
  }
  root.onclick = (e) => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-do]')?.dataset.do
    if (id) act(id)
  }
  starting()
  try {
    const prior = sessionStorage.getItem(key)
    if (prior) render(JSON.parse(prior))
  } catch {
    notice.textContent =
      'Could not verify the saved practice receipt. Start a new cart in this tab.'
  }
}
