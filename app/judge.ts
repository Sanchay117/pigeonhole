import { replayChoice } from '../lib/judge.ts'
import { verifyPurchase } from '../lib/atomic-proof.ts'
import { checkMerchant } from '../lib/merchant-proof.ts'
import { checkSettlement } from '../lib/settlement-proof.ts'
import { money } from '../lib/book.ts'
import { horizon } from '../lib/verify.ts'
import { trialRows, trialTotals } from '../lib/trial.ts'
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
export function showJudge(root: HTMLElement, wasm: Uint8Array, onReceipt: (hash: string) => void) {
  root.innerHTML = `<div class="jintro"><small>90-second tour · Stellar testnet</small>
 <div class="jpaths"><a class="labLink" href="#checkout">One-signature checkout →</a>
 <a class="labLink" href="#sandbox">Run your own workshop →</a></div></div>
 <div class="jtabs" role="group" aria-label="Tour steps">${tabs.map((t, i) => `<button data-step="${i}"><span>0${i + 1}</span>${t}</button>`).join('')}</div>
 <section class="paper" id="jpage"></section>
 <section class="jtop paper" aria-label="Verify testnet evidence"><div><h2>Verify a purchase and three returns</h2>
 <p id="jverify" role="status">Check the buyer, shop and reviewer signatures across separate testnet orders.</p></div>
 <div class="jchecks"><button class="blue" id="jSaved">Verify saved receipts</button><button class="light" id="jLive">Check live Horizon</button></div></section>
 <section class="paper" id="jimpact" aria-label="Organizer comparison"></section>
 <div class="jfoot"><p>One operator ran separate signing processes. Stellar proves transfers and authorizations. The restart and ticket states are local observations.</p>
 <a class="labLink" href="#settlement">Compare Classic M →</a>
 <a class="labLink" href="https://github.com/Sanchay117/pigeonhole">Source ↗</a></div>`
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
        'Workshop tickets / Before payout',
        'Same refund. Which seat?',
        'Both seats cost 12 USDC. Each has its own Stellar address. The shop canceled B in pretix, but either choice returns 14. Try canceling A first.',
        tile('Seat A · #15', '14 USDC', 'Open · 2 extra') +
          tile('Seat B · #16', '12 USDC', 'Canceled') +
          tile('Organizer', '12 kept', '14 to return'),
        '<button class="light" id="jWrong">Cancel A instead</button><button class="blue" id="jRight">Cancel B</button>',
        sale.close,
      ],
      [
        'Checkout 2 / Separate payments in the video',
        'The shop crashed after seat A.',
        'The video shows a payment per seat. Here the shop and reviewer restarted, checked the till and found A paid. The new one-signature checkout pays both seats together.',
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
    onReceipt(hash)
    page.dataset.scene = String(i)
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
        btn('jWrong').setAttribute('aria-pressed', String(seat === 0))
        btn('jRight').setAttribute('aria-pressed', String(seat === 1))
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
            'The reviewer checked pretix. A is still open and B was canceled. The totals alone cannot catch the switch. Now choose Cancel B.',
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
                  ? 'Both can return the late deposit. Both support one purchase signature.'
                  : 'Neither return has both signers.',
        )
      }
      roles.forEach((v) => (v.onchange = run))
      run()
    }
  }
  set(0)
  showImpact(get('jimpact'))
  const check = async (live: boolean) => {
    btn('jLive').disabled = btn('jSaved').disabled = true
    get('jverify').textContent = live
      ? 'Reading public Stellar testnet transactions…'
      : 'Rebuilding the recorded books…'
    try {
      const read = live ? horizon : undefined
      await Promise.all([
        verifyPurchase(wasm, read),
        checkSettlement(wasm, read),
        checkMerchant(wasm, read),
      ])
      get('jverify').textContent =
        (live ? 'Horizon verified' : 'Saved receipts verified') +
        ' · One signature paid for two seats. Separate orders returned 14 at payout, 12 from the organizer and 2 after a late payment. All amounts in test USDC.'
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

// Use the same recorded imports and abandonment order as the full trial.
function showImpact(root: HTMLElement) {
  root.innerHTML = `<div><small>16 synthetic carts · Local pretix</small>
    <h2>What changes for the organizer?</h2>
    <p>Each cart has two seats. One ticket was canceled. Four paused carts received approval. Change what happens when buyers see a payment error.</p>
    <label><input id="jDrop" type="checkbox"> Two buyers leave without paying</label>
    </div><div><div id="jNumbers" aria-live="polite"></div>
    <a href="#trial" class="labLink">Inspect all 48 outcomes →</a></div>`
  const drop = root.querySelector<HTMLInputElement>('#jDrop')!
  const update = () => {
    const rows = trialRows(drop.checked ? 2 : 0, undefined, true, true)
    const stats = (['bank', 'checked', 'routed'] as const).map((a) => trialTotals(rows, a))
    const [bank, checked, routed] = stats
    const total = routed.correct + routed.missed
    root.querySelector('#jNumbers')!.innerHTML = `
      <table><thead><tr><th>Workflow</th><th>Tickets</th><th>Reviews</th><th>Unresolved</th></tr></thead>
      <tbody>${stats.map((r, i) => `<tr><th scope="row">${['Bank import', 'Checked refs', 'Pigeonhole'][i]}</th><td>${r.correct} of ${total}</td><td>${r.review}</td><td>$${r.unresolved}</td></tr>`).join('')}</tbody></table>
      <p><strong>${routed.correct === bank.correct ? 'All three tie on tickets.' : `Correcting all ${routed.blocked} drafts confirms ${routed.correct - bank.correct} more tickets than bank import.`}</strong> Compared with checked references, Pigeonhole leaves $${checked.unresolved - routed.unresolved} less unresolved before merchant refunds and requires ${routed.review} reviews instead of ${checked.review}. Test amounts only.</p>`
  }
  drop.onchange = update
  update()
}
