import { baseline, observed, workload } from '../lib/workload.ts'

export function showWorkload(el: HTMLElement) {
  const controls: [keyof typeof baseline, string, number, number][] = [
    ['late', 'Late returns in nine carts', 9, 1],
    ['extra', 'Extra reviews in nine carts', 9, 1],
    ['callback', 'Staff cost per shop callback', 6, 0.25],
    ['setup', 'Extra setup across nine carts', 8, 0.5],
    ['buyer', 'Weight per extra buyer signature', 2, 0.05],
  ]
  el.innerHTML = `<small>Organizer workload / Nine synthetic carts</small>
 <h2>Is it worth asking buyers to sign twice?</h2>
 <p>Both designs confirmed all 14 active seats. Pigeonhole avoided ${observed.callbacks} shop callbacks, including ${observed.blocked} blocked during an outage. It added ${observed.exceptions} exception reviews and ${observed.extraBuyer} purchase signatures. A late return also needs the buyer.</p>
 <div class="effort"><div>${controls.map(([k, label, max, step]) => `<label>${label} <output id="out-${k}"></output><input id="cost-${k}" type="range" min="0" max="${max}" step="${step}" value="${baseline[k]}" aria-label="${label}"></label>`).join('')}</div>
 <div class="effortResult" role="status"></div></div>
 <div class="settleActions"><button class="light" id="costReset">Reset assumptions</button><button class="light" id="costOutage">Double callback cost</button><a class="labLink" href="#judge">Test signer availability →</a></div>
 <p class="settleFine">One unit equals one reviewer decision. These weights are assumptions. Routine closes, eventual late reviews and paid cancellations are held equal. Recovery effort and the cost of waiting are excluded. Cases can overlap. Ratios are rounded.</p>`
  const input = (k: string) => el.querySelector<HTMLInputElement>('#cost-' + k)!
  function update() {
    const opts = { ...baseline }
    for (const [k] of controls) {
      opts[k] = input(k).valueAsNumber
      el.querySelector('output#out-' + k)!.textContent = String(opts[k])
    }
    const { saved, threshold, buyerApprovals } = workload(opts)
    const amount = +Math.abs(saved).toFixed(2)
    const metric = opts.buyer ? 'weighted' : 'staff'
    el.querySelector('.effortResult')!.innerHTML =
      `<small>Modeled difference</small><h3>${!amount ? 'Equal effort' : (saved > 0 ? 'Pigeonhole' : 'Classic') + ' saves ' + amount + ' ' + metric + ' unit' + (amount === 1 ? '' : 's')}</h3>
  <p>${threshold === null ? 'No callbacks to avoid.' : 'Pigeonhole breaks even at ' + Number(threshold.toFixed(2)) + ' review units per shop callback.'}</p>
  <p>${opts.late} callbacks avoided × ${opts.callback} cost, less ${opts.extra} reviews, ${opts.setup} setup and ${buyerApprovals} buyer signatures × ${opts.buyer} weight.</p>`
  }
  for (const [k] of controls) input(k).oninput = update
  el.querySelector<HTMLButtonElement>('#costReset')!.onclick = () => {
    for (const [k] of controls) input(k).value = String(baseline[k])
    update()
  }
  el.querySelector<HTMLButtonElement>('#costOutage')!.onclick = () => {
    input('callback').value = '2'
    update()
  }
  update()
}
