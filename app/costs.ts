import { defaults, estimate, presets, purchaseCosts, type Assumptions } from '../lib/costs.ts'
import { atomicClose } from '../lib/atomic-proof.ts'
const label: Record<keyof Assumptions, string> = {
  carts: 'Carts',
  late: 'Late deposits',
  extra: 'Exceptions',
  mismatches: 'Reference errors',
  callback: 'Shop minutes per case',
  review: 'Reviewer minutes per case',
  rate: 'Time value ($/hour)',
  price: 'Assumed $ per XLM',
  buyer: 'Buyer minutes per return',
  setup: 'Extra setup minutes for W',
}
export function showCosts(root: HTMLElement, download: (name: string, text: string) => void) {
  const fees = purchaseCosts()
  const keys = Object.keys(label) as (keyof Assumptions)[]
  root.innerHTML = `<small>One purchase signature each / Cost model</small>
 <h2>When does a late refund justify the cost?</h2>
 <p>The nine paired cases recorded three late returns and four extra reviews. Change the workload and the cost of getting the shop back online. Time, dollar rates and checked-reference handling are assumptions.</p>
 <div class="settleActions"><button class="light" id="paired">Nine cases</button><button class="light" id="quiet">Quiet week</button><button class="light" id="outage">Shop outage</button></div>
 <div class="assumptions">${keys.map((k) => `<label>${label[k]}<input type="number" step="any" min="0" max="10000" id="assume-${k}" value="${defaults[k]}"></label>`).join('')}</div>
 <div id="costVerdict" role="status"></div>
 <p class="settleFine">Incremental cost, in illustrative dollars. Each late deposit needs a review and either a shop callback (M) or buyer time (W). Other exceptions need an extra W review. Checked references assume one shop callback per incident, no reviewer and zero fees. All three exclude routine labor, outage delay, ongoing support and follow-up network fees.</p>
 <details><summary>Inspect measured fees and assumptions</summary><p>Stellar testnet recorded ${fees.total} XLM from funding to close for the atomic cart in ${fees.seconds} seconds. Uploading code cost ${fees.once} XLM. The model pays that once, then budgets ${fees.warm} XLM per cart. Classic cost ${fees.classic} XLM per cart. One run each, with different signing delays.</p>
 <p>Quiet week and Shop outage are hypothetical. The nine-case counts come from local pretix replays. Reference errors are additional hypothetical cases. The separate 16-cart trial tested actual import behavior.</p>
 <div class="settleActions"><a class="labLink" href="./recover.html#${atomicClose}">Recover purchase ↗</a><a class="labLink" href="#trial">16-cart trial →</a><button class="light" id="costExport">Download calculation</button></div></details>`
  const input = (k: keyof Assumptions) => root.querySelector<HTMLInputElement>('#assume-' + k)!
  const verdict = root.querySelector<HTMLElement>('#costVerdict')!
  const save = root.querySelector<HTMLButtonElement>('#costExport')!
  const f = (v: number) => v.toFixed(2)
  const update = () => {
    try {
      const values = { ...defaults }
      for (const k of keys) values[k] = input(k).valueAsNumber
      const result = estimate(values)
      const line = (n: number | null) =>
        n === null ? 'no time crossover' : f(n) + ' min per callback'
      const win = result.vsClassic > 0 ? 'Pigeonhole' : 'Classic M'
      verdict.innerHTML = `<h3>${Math.abs(result.vsClassic) < 0.005 ? 'Even against Classic M' : win + ' costs $' + f(Math.abs(result.vsClassic)) + ' less in this scenario'}</h3>
   <div class="modelRows">${result.rows.map((r) => `<div><b>${r.name} · $${f(r.cost)}</b><span>${f(r.organizer)} shop min</span><span>${f(r.reviewer)} reviewer min</span><span>${f(r.buyerMinutes)} buyer min</span><span>${r.xlm.toFixed(5)} XLM</span></div>`).join('')}</div>
   <p>Pigeonhole breaks even against Classic M at ${line(result.classicBreakEven)} and against checked references at ${line(result.checkedBreakEven)}.</p>`
      save.disabled = false
      save.onclick = () =>
        download(
          'workshop-cost-model.json',
          JSON.stringify(
            { scope: 'Hypothetical incremental costs. See SETTLEMENT.md.', fees, ...result },
            null,
            2,
          ),
        )
    } catch (e) {
      verdict.textContent = String(e)
      save.disabled = true
    }
  }
  for (const k of keys) input(k).oninput = update
  for (const [id, p] of Object.entries(presets))
    root.querySelector<HTMLButtonElement>('#' + id)!.onclick = () => {
      const values = { ...defaults, ...p }
      for (const k of keys) input(k).value = String(values[k])
      update()
    }
  update()
}
