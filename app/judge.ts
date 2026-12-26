import { replayChoice } from '../lib/judge.ts'
import { checkMerchant } from '../lib/merchant-proof.ts'
import { checkSettlement } from '../lib/settlement-proof.ts'
import { money } from '../lib/book.ts'
import { horizon } from '../lib/verify.ts'
import { available } from '../lib/workload.ts'
import sale from '../proof/pretix-68af9ae6.json'
import merchant from '../proof/merchant-05822e22.json'
import restored from '../proof/pretix-05822e22.json'
import { refund } from '../lib/disaster.ts'
import './judge.css'

const receipt = (hash: string) =>
  `<a href="./recover.html#${hash}" class="labLink">Receipt ${hash.slice(0, 8)} ↗</a>`
const tile = (key: string, title: string, note: string) =>
  `<div class="jtile"><small>${key}</small><strong>${title}</strong><span>${note}</span></div>`
const tabs = ['Check the seat', 'Restart checkout', 'Refund a sale', 'Lose a signer']
export function showJudge(root: HTMLElement, wasm: Uint8Array) {
  root.innerHTML = `<div class="jtop"><small>90-second tour / Synthetic orders · Test USDC</small>
 <div><button class="blue" id="jSaved">Verify saved receipts</button><button class="light" id="jLive">Check live Horizon</button></div></div>
 <p id="jverify" role="status">Read-only replay. No wallet or test funds required.</p>
 <div class="jtabs">${tabs.map((t, i) => `<button data-step="${i}">0${i + 1} &nbsp; ${t}</button>`).join('')}</div>
 <section class="paper" id="jpage"></section>
 <div class="jfoot"><p>One operator ran separate signing processes. Stellar proves transfers and authorizations. The restart and ticket states are local observations.</p>
 <a class="labLink" href="#settlement">Compare Classic M →</a></div>`
  const get = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const page = get('jpage')
  const btn = (id: string) => get(id) as HTMLButtonElement
  const set = (i: number) => {
    root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b, n) => {
      b.setAttribute('aria-pressed', String(i === n))
      b.onclick = () => set(n)
    })
    const [eyebrow, title, desc, tiles, actions, hash] = [
      [
        'Checkout 1 / Before payout',
        'Both refunds add up to 14.',
        'One buyer sent 26 for two 12 USDC seats. The organizer canceled B. Try canceling the wrong seat and see what the reviewer catches.',
        tile('Seat A · #15', '14 received', 'Order open · 2 extra') +
          tile('Seat B · #16', '12 received', 'Order canceled') +
          tile('Organizer', '12 due', 'One active ticket'),
        '<button class="light" id="jWrong">Cancel A instead</button><button class="blue" id="jRight">Cancel B</button>',
        sale.close,
      ],
      [
        'Checkout 2 / New buyer and till',
        'The shop crashed after seat A.',
        'The test stopped both the storefront and reviewer. Fresh processes unlocked the original keys, checked the open till and read both orders again. The same wallet tab reloaded.',
        tile('A · Before restart', '12 confirmed', restored.confirmed[0].slice(0, 12) + '…') +
          tile('After restart', 'Only B left', 'A could not be selected') +
          tile('B · Fresh signature', '12 confirmed', restored.confirmed[1].slice(0, 12) + '…'),
        '<button class="blue" id="jResume">Inspect the recovered checkout</button>',
        restored.close,
      ],
      [
        'Checkout 2 / After payout',
        'B is canceled. Who owes 12?',
        'Both tickets were confirmed. The organizer now owes B’s buyer a refund. The shop and reviewer must approve it. The contract fixes the amount and payer from the original sale.',
        tile('Paid to organizer', '24 USDC', 'A and B confirmed') +
          tile('Canceled later', '12 owed', 'B stays canceled') +
          tile('While shop is offline', 'On hold', 'Other deposits stay separate'),
        '<button class="blue" id="jRefund">Replay merchant refund</button>',
        merchant.refund,
      ],
      [
        'Checkout 3 / Separate late deposit',
        'Can the buyer get 2 back?',
        'An extra 2 arrived after payout. The buyer and reviewer signed this return without the shop key. Change who is available to compare the two policies.',
        '',
        ['Shop', 'Buyer', 'Reviewer']
          .map(
            (label, n) =>
              `<label><input type="checkbox" id="role${n}" ${n ? 'checked' : ''}> ${label} online</label>`,
          )
          .join(''),
        refund,
      ],
    ][i]
    page.innerHTML = `<small>${eyebrow}</small><h1 tabindex="-1">${title}</h1><p>${desc}</p>
   <div class="jtiles" id="jtiles">${tiles}</div><div class="jactions">${actions}</div>
   <div id="janswer" role="status"></div>
   <div class="jbottom">${receipt(hash)}${i === 3 ? '<a class="blue" href="#settlement">Compare workload →</a>' : `<button class="light" id="jNext">Next · ${tabs[i + 1]} →</button>`}</div>`
    const answer = (head: string, note: string, warning = false) => {
      get('janswer').className = warning ? 'warning' : ''
      get('janswer').innerHTML = `<b>${head}</b> ${note}`
    }
    if (i !== 3)
      btn('jNext').onclick = () => {
        set(i + 1)
        page.querySelector('h1')!.focus({ preventScroll: true })
      }
    if (!i) {
      const choose = (seat: 0 | 1) => {
        const p = replayChoice(seat)
        get('jtiles').innerHTML =
          p.seats
            .map((s, k) =>
              tile(
                'Seat ' + 'AB'[k] + ' · #' + s.id,
                money(s.returned) + ' back',
                money(s.applied) + ' kept · ' + s.state,
              ),
            )
            .join('') + tile('Proposed split', p.release + ' kept', p.returned + ' returned')
        if (p.refused)
          answer(
            'Refused before signing.',
            'A is still open. The independent order read shows B was canceled. The totals alone cannot catch this.',
            true,
          )
        else
          answer(
            'Correct seat.',
            'The recorded close returned 2 for A and 12 for B. Two pretix imports left one confirmed ticket for A and none for B.',
          )
      }
      btn('jWrong').onclick = () => choose(0)
      btn('jRight').onclick = () => choose(1)
    }
    if (i === 1)
      btn('jResume').onclick = () =>
        answer(
          'Two distinct payments.',
          'The reviewer refused swapped receipts. The 24 USDC payout and two imports left one confirmation per seat.',
        )
    if (i === 2)
      btn('jRefund').onclick = () => {
        get('jtiles').innerHTML =
          tile('Seat A', '12 kept', 'Ticket confirmed') +
          tile('Seat B', '12 returned', 'Original buyer') +
          tile('Second import', 'No change', 'One refund · 0 owed')
        answer(
          'Organizer paid the buyer.',
          'The refund came from the treasury. The original payout is unchanged. A second import reported “' +
            merchant.second +
            '”.',
        )
      }
    if (i === 3) {
      const roles = [0, 1, 2].map((n) => get('role' + n) as HTMLInputElement)
      const run = () => {
        const [s, b, r] = roles.map((v) => v.checked)
        const { M, W, merchant } = available(s, b, r)
        const result = (ok: boolean) => (ok ? 'Can return' : 'Blocked')
        get('jtiles').innerHTML =
          tile('Classic M · Late', result(M), 'Shop + reviewer') +
          tile('Pigeonhole · Late', result(W), 'Buyer + reviewer') +
          tile('Paid cancellation', result(merchant), 'Shop + reviewer')
        answer(
          'Modeled availability.',
          !r
            ? 'Both designs need the reviewer.'
            : M && !W
              ? 'Classic can act while the buyer is away.'
              : W && !M
                ? 'Only the buyer and reviewer are needed for a late W deposit.'
                : M
                  ? 'Both can return the late deposit. Classic needs fewer purchase signatures.'
                  : 'Neither return has both signers.',
        )
      }
      roles.forEach((v) => (v.onchange = run))
      run()
    }
  }
  set(0)
  const check = async (live: boolean) => {
    btn('jLive').disabled = btn('jSaved').disabled = true
    get('jverify').textContent = live
      ? 'Reading public Stellar testnet transactions…'
      : 'Rebuilding the recorded books…'
    try {
      const read = live ? horizon : undefined
      await Promise.all([checkSettlement(wasm, read), checkMerchant(wasm, read)])
      get('jverify').textContent =
        (live ? 'Horizon verified' : 'Saved receipts verified') +
        ' · 14 returned at payout · 12 from the organizer · 2 late. Signatures and recorded imports agree.'
    } catch {
      get('jverify').textContent = live
        ? 'Live check failed. Verify the saved receipts separately.'
        : 'Saved evidence could not be verified.'
    } finally {
      btn('jLive').disabled = btn('jSaved').disabled = false
    }
  }
  btn('jLive').onclick = () => void check(true)
  btn('jSaved').onclick = () => void check(false)
}
