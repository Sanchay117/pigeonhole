import { challenge, simulateRepeat, txs, type Case } from '../lib/challenge.ts'
import bench from '../proof/benchmark.json'
import fees from '../proof/fees-2c60bfa3.json'
import max from '../proof/run-2c60bfa3.json'

type Exercise = {
  id: Case
  title: string
  description: string
  question: string
  input: string
  tx: string
}
const cases: Exercise[] = [
  {
    id: 'amount',
    title: 'Edit an invoice',
    description:
      'The shop committed to 12 USDC for INK-041 before collecting payments. Change the amount in the proposed book.',
    question: 'Amount due in USDC',
    input: '<input id="change" inputmode="decimal" value="13" maxlength="20">',
    tx: txs.close,
  },
  {
    id: 'swap',
    title: 'Swap two receipts',
    description:
      'Both payments came from one wallet for 12 USDC each. Switch their event records while leaving the transaction hashes in place.',
    question: 'Receipt order',
    input:
      '<select id="change"><option value="swap">Swap routes 4101 and 4102</option><option value="original">Keep the original assignments</option></select>',
    tx: txs.close,
  },
  {
    id: 'reserve',
    title: 'Add a stray payment',
    description:
      'An unregistered sender sent 1 USDC to an otherwise paid invoice. Can the shop keep it or make it disappear?',
    question: 'Treatment of the extra 1 USDC',
    input:
      '<select id="change"><option value="count">Count it toward invoice 4101</option><option value="hide">Hide the reserve</option><option value="hold">Keep it separate for its payer</option></select>',
    tx: txs.refund,
  },
  {
    id: 'redirect',
    title: 'Redirect a refund',
    description:
      'A late 2 USDC transfer belongs to its original sender. Change the credited account in the saved payout record.',
    question: 'Credit the refund to',
    input:
      '<select id="change"><option value="shop">The shop</option><option value="reviewer">The reviewer</option><option value="payer">The original payer</option></select>',
    tx: txs.late,
  },
  {
    id: 'mapping',
    title: 'Substitute an event',
    description:
      'The original event ID is print-night. Keep the same order codes and prices, but try to use this receipt for a different event.',
    question: 'pretix event ID',
    input: '<input id="change" value="print-day" spellcheck="false" maxlength="48">',
    tx: txs.tickets,
  },
  {
    id: 'repeat',
    title: 'Claim twice',
    description:
      'This payer already recovered 2 USDC. Check the captured receipt or simulate the same claim on Stellar testnet. Neither option can submit a transaction.',
    question: '',
    input: '',
    tx: txs.late,
  },
]
const external = (tx: string, label: string) =>
  '<a href="https://horizon-testnet.stellar.org/transactions/' +
  tx +
  '" target="_blank" rel="noopener">' +
  label +
  ' ↗</a>'

export function showChallenge(root: HTMLElement, wasm: Uint8Array) {
  const solved = new Set<Case>()
  let current = 0
  function render() {
    const c = cases[current]
    root.innerHTML = `
 <section class="intro"><small>Interactive challenge &nbsp; / &nbsp; Stellar testnet</small><h1>Try to break the book</h1>
 <p>Change a copy of the payment records. See what the reviewer and contract catch.</p></section>
 <div class="lab">
 <section class="paper scenarios"><div class="bar"><h3>Six checks</h3><small id="score">${solved.size} / 6 caught</small></div>
 ${cases.map((test, i) => `<button data-exercise="${i}" aria-pressed="${i === current}"><span>${solved.has(test.id) ? '✓' : '0' + (i + 1)}</span>${test.title}</button>`).join('')}
 </section>
 <section class="paper sandbox"><div class="bar"><small>Check 0${current + 1}</small>${external(c.tx, 'Original transaction')}</div>
 <h2>${c.title}</h2><p>${c.description}</p>
 ${c.question ? '<label for="change">' + c.question + '</label>' + c.input : ''}
 <div class="labButtons"><button id="try" class="blue">${c.id === 'repeat' ? 'Check recorded refund' : 'Run check'}</button>
 ${c.id === 'repeat' ? '<button id="simulate" class="light">Simulate on Stellar</button>' : ''}
 <button id="reset">Reset</button></div>
 <div role="status" id="outcome" class="outcome"><b>Ready to test</b><p>Offline checks use saved transaction envelopes and effects. No wallet or login required.</p></div>
 <button id="next" hidden>Next check →</button></section></div>
 <section class="paper pad runStats"><div class="bar"><h3>Measured results</h3>${external(fees.close, '20-payment close')}</div>
 <div class="measure"><div><small>Synthetic cases</small><h2>${bench.passed.toLocaleString('en-US')} passed</h2><p>Offline accounting checks with ${bench.failed} failures.</p></div>
 <div><small>Live discovery</small><h2>${max.journal.receipts.length} payments</h2><p>${max.timing.discoveryMs / 1000} s to find payments and reconstruct the book.</p></div>
 <div><small>Live settlement</small><h2>${max.timing.settlementMs / 1000} s</h2><p>${fees.xlmByStage.settlement} test XLM charged for the close.</p></div></div>
 <p class="fine">One Stellar testnet run. Timings include network requests. Reproduce the separate synthetic experiment with <code>npm run benchmark -- --compare</code>.</p></section>`
    const find = (s: string) => root.querySelector<HTMLButtonElement>(s)!
    root.querySelectorAll<HTMLButtonElement>('[data-exercise]').forEach(
      (button) =>
        (button.onclick = () => {
          current = Number(button.dataset.exercise)
          render()
        }),
    )
    find('#reset').onclick = render
    find('#next').onclick = () => {
      current = (current + 1) % cases.length
      render()
    }
    const result = root.querySelector<HTMLElement>('#outcome')!
    const submit = async (live = false) => {
      const buttons = root.querySelectorAll<HTMLButtonElement>('.labButtons button')
      buttons.forEach((b) => (b.disabled = true))
      find('#next').hidden = true
      result.className = 'outcome'
      result.textContent = live
        ? 'Reading Horizon and simulating on Stellar…'
        : 'Checking contract, payments and authorization…'
      try {
        const decision = live
          ? await simulateRepeat(wasm)
          : await challenge(c.id, find('#change')?.value.trim() ?? '', wasm)
        if (!result.isConnected) return
        const label = document.createElement('b'),
          details = document.createElement('p')
        if (decision.blocked) {
          solved.add(c.id)
          find('#score').textContent = solved.size + ' / 6 caught'
          find('[aria-pressed="true"] span').textContent = '✓'
        }
        label.textContent = decision.blocked
          ? live
            ? 'Rejected on Stellar'
            : c.id === 'repeat'
              ? 'Prior refund found'
              : 'Change caught'
          : 'Check passed'
        details.textContent = decision.detail
        result.classList.add(decision.blocked ? 'caught' : 'allowed')
        result.replaceChildren(label, details)
        find('#next').textContent =
          solved.size === cases.length ? 'All six caught · Start again' : 'Next check →'
        find('#next').hidden = !decision.blocked
        find('#next').onclick = () => {
          if (solved.size === cases.length) {
            solved.clear()
            current = 0
          } else {
            do {
              current = (current + 1) % cases.length
            } while (solved.has(cases[current].id))
          }
          render()
        }
      } catch (e) {
        result.textContent = 'Check incomplete. ' + String(e).slice(0, 170)
      } finally {
        buttons.forEach((b) => (b.disabled = false))
      }
    }
    find('#try').onclick = () => void submit()
    if (c.id === 'repeat') find('#simulate').onclick = () => void submit(true)
  }
  render()
}
