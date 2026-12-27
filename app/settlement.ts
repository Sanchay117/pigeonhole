import { showCosts } from './costs.ts'
import { showWorkload } from './workload.ts'
import report from '../proof/settlement-atomic.json'
import previous from '../proof/settlement.json'
import repeat from '../proof/atomic-repeat.json'
import adjusted from '../proof/pretix-68af9ae6.json'
import classic from '../proof/classic-checkout.json'
import { varialCheckout } from '../lib/recordings.ts'
import { checkoutCost } from '../lib/checkout-cost.ts'
import { checkSettlement } from '../lib/settlement-proof.ts'
import { horizon } from '../lib/verify.ts'
import { refund } from '../lib/disaster.ts'
import './settlement.css'

type Case = keyof typeof report.cases
const prompts: Record<Case, [string, string, string]> = {
  'late-offline': [
    'Late credit · shop offline',
    'After payout the buyer sends another 2 USDC to A. The shop signer is offline.',
    'W removes one shop signature. The buyer signs the return with the reviewer instead. Both tickets remain paid.',
  ],
  'late-online': [
    'Late credit · shop online',
    'The same 2 USDC arrives after payout. All three signers are available.',
    'Both return the same amount. Classic needs the shop and reviewer. Pigeonhole needs the buyer and reviewer.',
  ],
  clean: [
    'Clean purchase',
    'One buyer pays exactly 12 USDC per seat. Both orders stay eligible.',
    'Both pay for both seats with one signature. Classic has lower network fees.',
  ],
  'cancel-before': [
    'Cancel B before payout',
    'B is canceled after payment and before the signers review the payout.',
    'Both confirm A and return 12 for B. Pigeonhole asks the reviewer to check the canceled route before signing.',
  ],
  'cancel-after': [
    'Cancel B after payout',
    'B is canceled after the 24 USDC payout but before the first import.',
    'Both hold back the canceled ticket. The shop has already received its 12 USDC and owes a separate resolution.',
  ],
  extra: [
    'Extra credit to A',
    'The same buyer sends 2 USDC too much to A before payout.',
    'Both keep 12 per seat and return the extra 2. Pigeonhole asks the reviewer to approve the split. The buyer keeps both tickets.',
  ],
  rebuild: [
    'Erase the payment index',
    'Delete both seat balances. Keep signed transfer history and private orders.',
    'Both rebuild the index and confirm both seats. Only the derived index was lost.',
  ],
  combined: [
    'Extra, cancellation and loss',
    'Add 2 to A, release, cancel B, then erase the payment index.',
    'Both owe a decision on the canceled payout. Both keep A paid and return the extra 2, even after rebuilding the index.',
  ],
  'combined-offline': [
    'Combined case + late credit',
    'Repeat the combined case. Another 2 arrives after payout with the shop offline.',
    'Both confirm A. W returns the late 2 with the buyer and reviewer. Both need organizer action on the canceled payout.',
  ],
}
const link = (id: string, label: string) =>
  `<a class="labLink" href="https://horizon-testnet.stellar.org/transactions/${id}" target="_blank" rel="noopener">${label} ↗</a>`
const line = (text: string, value: string | number) =>
  `<div><dt>${text}</dt><dd>${value}</dd></div>`
const label = { M: 'Classic M', W: 'Pigeonhole W' }
function outcome(id: Case, arm: 'M' | 'W') {
  const d = report.cases[id][arm]
  const balance = d.unresolved
  const approval = d.blocked
    ? 'Shop unavailable'
    : d.shopReturns
      ? 'Shop + reviewer'
      : d.payerReturns
        ? 'Buyer + reviewer'
        : 'No late credit'
  const tickets = d.paid.length ? d.paid.join(' + ') : 'None'
  const select = (k: 'import' | 'repeat') => d[k].map((v, i) => 'AB'[i] + ' · ' + v).join('<br>')
  return `<section class="paper result ${arm}"><div class="settleTop"><h3>${label[arm]}</h3><span>${d.purchaseApprovals} purchase signature</span></div>
 <p class="balance ${balance ? 'pending' : ''}"><b>${balance}</b> USDC unresolved</p>
 <div class="fundSplit" aria-hidden="true">${[12 * d.paid.length, d.returned, balance].map((n) => `<i style="width:${(100 * n) / d.received}%"></i>`).join('')}</div>
 <p class="sum">${d.received} in = ${12 * d.paid.length} ticketed + ${d.returned} returned + ${balance} pending</p>
 <dl>${line('Tickets confirmed', tickets)}${line('Late return', approval)}${line('Shop signatures after close', d.blocked ? '1 missing' : d.shopReturns)}${line('New purchases needed', d.rebook)}</dl>
 <details><summary>Decisions and import log</summary><dl>
 ${line('Routine close approvals', d.closeApprovals)}${line('Extra review decisions', d.exceptions)}
 ${line('Shop received', d.released)}${line('Canceled payout in review', d.canceledPayout)}
 ${line('Still held', d.held)}${line('Balances rebuilt', d.erased)}
 ${line('First import', select('import'))}${line('Repeat import', select('repeat'))}
 </dl></details></section>`
}

export function showSettlement(
  root: HTMLElement,
  wasm: Uint8Array,
  download: (name: string, text: string, mime?: string) => void,
) {
  const all = Object.values(report.cases)
  const active = all.reduce((n, r) => n + r.M.active.length, 0)
  const stats = (arm: 'M' | 'W') =>
    all.reduce(
      (sum, r) => ({
        paid: sum.paid + r[arm].paid.length,
        pending: sum.pending + r[arm].unresolved,
      }),
      { paid: 0, pending: 0 },
    )
  const mStats = stats('M'),
    wStats = stats('W')
  const v = varialCheckout,
    cost = checkoutCost(v.proof)
  root.innerHTML = `<section class="intro"><small>Settlement / Two seats at 12 USDC each</small>
 <h1>Who can return a late payment?</h1><p>The workshop has closed. The buyer paid again. See whose signature stands between the buyer and a refund.</p></section>
 <section class="caseStrip"><div><label for="settleCase">9 simulated cases · Local pretix</label>
 <select id="settleCase">${Object.entries(prompts)
   .map(([key, [title]]) => `<option value="${key}">${title}</option>`)
   .join('')}</select></div>
 <p id="scenario"></p><button class="light" id="shopToggle"></button></section>
 <div id="outcomes" aria-live="polite"></div>
 <section class="paper evidenceBlock" id="costs"></section>
 <details class="paper evidenceBlock"><summary>Explore staff effort in review units</summary><div id="effort"></div></details>
 <section class="paper evidenceBlock"><small>Recorded evidence / Stellar testnet</small>
 <h2>Two seats, one cancellation, 14 USDC back</h2>
 <p>A buyer sent 14 for seat A and 12 for B through direct transfers. The organizer canceled B before payout. The reviewer rejected a proposal that switched the canceled seat.</p>
 <div class="adjustFlow" aria-label="Testnet payout in USDC">
 <div><small>Seat A · paid once</small><strong>12 kept</strong><span>2 excess returned</span></div>
 <div><small>Seat B · canceled</small><strong>0 kept</strong><span>12 returned in full</span></div>
 <div><small>One signed close</small><strong>14 returned</strong><span>26 received · 0 held</span></div>
 </div>
 <p class="settleFine">Two local pretix imports, one ticket confirmed. Verify this close, both earlier purchases and the separate late refund. No wallet needed.</p>
 <div class="settleActions"><button id="verifySaved" class="blue">Verify saved receipts</button><button id="verifyNetwork" class="light">Check live Horizon</button><a class="labLink" id="adjustedLink" href="./recover.html#${adjusted.close}">Open 14 USDC return ↗</a><a class="labLink" href="./recover.html#${refund}">Open late refund ↗</a></div>
 <div role="status" id="auditResult"></div>
 <h3>Compare the original purchases</h3>
 <div class="settleGrid" id="publicRuns">
 ${(['M', 'W'] as const)
   .map((arm) => {
     const m = arm === 'M',
       t = m ? classic.timing : cost
     return `<article><small>${m ? 'Classic M / Scripted' : 'Pigeonhole W / Varial 5.54.0'}</small><h3>${t.total} s · ${t.fees} XLM</h3>
 <p>${t.setup} s setup + ${t.payment} s checkout + ${t.close} s release</p>
 <p>${m ? 'One signed payment, two destinations. Both the shop and reviewer signed the payout.' : 'Two separate transfers. The browser reloaded after A. The reviewer rejected swapped receipts before signing.'}</p>
 <div class="settleActions">${m ? link(classic.events[4].hash, 'Payment') + link(classic.events[5].hash, 'Payout') : `<a class="labLink" id="varialReceipt" href="./recover.html#${v.proof.close}">Varial receipt ↗</a><a class="labLink" href="https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md#varial-on-testnet">Wallet steps ↗</a>`}</div></article>`
   })
   .join('')}</div>
 <p class="settleFine">One original testnet purchase each, measured from funding through release. The Varial run included manual inspection. One operator ran both roles. Wallet brand and pretix status come from local observations. The ledger shows the signed transactions.</p>
 </section>
 <section class="paper evidenceBlock"><small>Full comparison / Synthetic orders</small><h3>Classic confirmed ${mStats.paid} of ${active} active seats. Pigeonhole confirmed ${wStats.paid}.</h3>
 <p>Neither issued a wrong or duplicate confirmation. Across the nine cases, Classic left ${mStats.pending} USDC unresolved and W left ${wStats.pending}. All 36 unresolved under W came from cancellations after payout. Classic also held two late credits of 2 each while the shop was offline. The test cases give no estimate of how often these events happen.</p>
 <p>On these same inputs, the previous Pigeonhole build confirmed ${Object.values(previous.cases).flatMap((c) => c.W.paid).length} of ${active} seats and required three repeat purchases. This build required none. Four exceptions needed an extra reviewer decision.</p>
 <p>Classic uses a dedicated 2 of 2 account. A different signer policy or a way to prevent late deposits could remove the need for the shop to return. W depends on the original payer and reviewer being available.</p>
 <div class="settleActions"><button id="saveSettlement" class="light">Download all nine cases</button>
 <a class="labLink" href="https://github.com/Sanchay117/pigeonhole/blob/main/SETTLEMENT.md">Method and timings ↗</a>
 <a class="labLink" href="#disaster">Rebuild the refund ledger →</a></div></section>`
  const get = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>('#' + id)!
  showCosts(get('costs'), download)
  showWorkload(get('effort'))
  const picker = get<HTMLSelectElement>('settleCase')
  const toggle = get<HTMLButtonElement>('shopToggle')
  const show = () => {
    const id = picker.value as Case
    const [, s, verdict] = prompts[id]
    get('scenario').textContent = s
    toggle.textContent =
      id === 'late-offline'
        ? 'Bring shop online'
        : id === 'late-online'
          ? 'Take shop offline'
          : 'Show late refund'
    const old = previous.cases[id].W,
      now = report.cases[id].W
    const diff =
      old.paid.length === now.paid.length
        ? ''
        : `<details class="oldResult"><summary>What changed for this buyer?</summary><dl>${line('Previous tickets → current', (old.paid.join(' + ') || 'None') + ' → ' + now.paid.join(' + '))}${line('New purchases needed', old.rebook + ' → ' + now.rebook)}${line('USDC held', old.held + ' → ' + now.held)}${line('USDC returned', old.returned + ' → ' + now.returned)}</dl></details>`
    const follow = now.canceledPayout
      ? '<p class="settleFine">At this cutoff both shops still owe 12. With a funded organizer and reviewer back online, all three canceled payouts pass the compiled W refund test. <a class="labLink" href="#judge">Replay a separate paid cancellation →</a></p>'
      : ''
    get('outcomes').innerHTML =
      `<div class="settleGrid">${outcome(id, 'M')}${outcome(id, 'W')}</div><p id="takeaway">${verdict}</p>${follow}${diff}`
  }
  picker.onchange = show
  toggle.onclick = () => {
    picker.value = picker.value === 'late-offline' ? 'late-online' : 'late-offline'
    show()
  }
  show()
  get('saveSettlement').onclick = () =>
    download(
      'settlement.json',
      JSON.stringify(
        {
          scope: 'Simulated transfers and local test orders',
          ...report,
          previousCases: previous.cases,
          warmCleanRepeats: repeat,
        },
        null,
        2,
      ),
    )
  const status = get('auditResult')
  const saved = get<HTMLButtonElement>('verifySaved')
  const network = get<HTMLButtonElement>('verifyNetwork')
  const verify = async (live: boolean) => {
    network.disabled = saved.disabled = true
    status.textContent = live ? 'Reading public Horizon records…' : 'Checking archived envelopes…'
    try {
      const evidence = await checkSettlement(wasm, live ? horizon : undefined)
      status.innerHTML = `<strong>${live ? 'Horizon' : 'Saved receipts'} verified · 3 purchases and 1 late refund</strong>
    <p>Verified the 12 USDC payout and the 14 USDC return. The two local imports show one confirmation for A and none for B.</p>
    <p>The payer and reviewer signed the 2 USDC return. The shop signed the original close only.</p>
    <dl>${line('Payer', evidence.payer)}${line('Reviewer', evidence.reviewer)}${line('Shop', evidence.shop)}</dl>
    <div class="settleActions">${link(evidence.linkedClose, 'Original close')}${link(evidence.lateDeposit, 'Late payment')}${link(evidence.refund, 'Refund')}<button class="light" id="saveRefund">Save refund receipt</button></div>`
      get('saveRefund').onclick = () =>
        download(
          'late-refund-' + evidence.refund.slice(0, 8) + '.txt',
          [
            'Pigeonhole | Late payment returned | Stellar testnet',
            '',
            evidence.amount + ' test USDC returned to the original payer.',
            'Payer account ' + evidence.payer,
            'The payer and reviewer signed the return. No further shop signature was required.',
            'This receipt covers only the late transfer. It does not grant admission or settle a canceled order.',
            '',
            'Original payout https://horizon-testnet.stellar.org/transactions/' +
              evidence.linkedClose,
            'Late payment https://horizon-testnet.stellar.org/transactions/' + evidence.lateDeposit,
            'Return https://horizon-testnet.stellar.org/transactions/' + evidence.refund,
            'Check this receipt https://pigeonhole-nu.vercel.app/recover.html#' + evidence.refund,
            '',
            live ? 'Checked against testnet Horizon.' : 'Checked against saved testnet responses.',
          ].join('\n') + '\n',
          'text/plain;charset=utf-8',
        )
    } catch (e) {
      status.textContent =
        (live ? 'Live verification failed. Try saved receipts. ' : 'Saved verification failed. ') +
        String(e)
    } finally {
      network.disabled = saved.disabled = false
    }
  }
  saved.onclick = () => void verify(false)
  network.onclick = () => void verify(true)
}
