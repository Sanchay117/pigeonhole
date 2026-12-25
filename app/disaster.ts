import { joinOrders, rebuild, refund, type Entry } from '../lib/disaster.ts'
import { horizon } from '../lib/verify.ts'
import './checkout.css'
import './disaster.css'

// A private database for this drill only. Closing the page discards the session.
async function write(entries: Entry[], name: string) {
  const open = indexedDB.open(name, 1)
  open.onupgradeneeded = () => open.result.createObjectStore('payments', { keyPath: 'key' })
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction('payments', 'readwrite')
      const store = tx.objectStore('payments')
      const read = store.getAll()
      let count = 0
      read.onsuccess = () => {
        const known = new Map((read.result as Entry[]).map((e) => [e.key, e]))
        for (const e of entries) {
          const prior = known.get(e.key)
          if (!prior) store.add(e)
          else if (JSON.stringify(prior) !== JSON.stringify(e)) {
            tx.abort()
            return
          }
        }
        const total = store.count()
        total.onsuccess = () => (count = total.result)
      }
      tx.oncomplete = () => resolve(count)
      tx.onabort = () => reject(Error('Conflict in the scratch ledger'))
    })
  } finally {
    db.close()
  }
}
export async function showDisaster(
  root: HTMLElement,
  wasm: Uint8Array,
  download: (n: string, body: string, mime: string) => void,
) {
  const db = 'pigeonhole-drill-' + crypto.randomUUID()
  const clean = () => indexedDB.deleteDatabase(db)
  window.addEventListener('pagehide', clean, { once: true })
  window.addEventListener('hashchange', clean, { once: true })
  const initial = await write([], db)
  if (initial) throw Error('Expected an empty ledger')
  let count = 0
  let compared = false
  let ledger: Awaited<ReturnType<typeof rebuild>> | undefined
  let live = false
  const $ = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  root.innerHTML = `<section class="intro"><small>Disaster recovery / Print night</small>
 <h1>The payment database is gone</h1><p>Two seats cost 12 USDC each. One was canceled. All you have is a refund receipt and the shop’s private order records.</p></section>
 <div class="drillGrid"><section class="paper pad"><small>01 / Surviving receipt</small><h3>2 USDC returned late</h3>
 <code>${refund}</code><div class="checkoutTools"><button class="blue" id="rebuild">Rebuild from refund</button><button class="light" id="liveRestore">Use live Horizon</button></div>
 <p class="fine">The default uses archived Stellar testnet responses. This exercise writes only to a temporary browser database.</p>
 <div id="restoredStatus" role="status">Empty database · 0 transactions</div></section>
 <section class="paper pad"><small>02 / Payment ledger</small><h3 id="transactionCount">0 transactions</h3><div id="ledgerRows"><p>Rebuild the payments, payout and late return before opening the ticket records.</p></div></section></div>
 <section class="paper auditProof"><small>03 / Local pretix orders</small><h3>Should both tickets be valid?</h3>
 <div id="decisions"><p>Only the shop can connect public commitments to private orders.</p></div>
 <div class="checkoutTools"><button class="blue" disabled id="joinOrders">Check surviving orders</button><button class="light" disabled id="repeatRestore">Import again</button><button class="light" disabled id="exportRestore">Download ledger CSV</button><button class="light" id="resetRestore">Start over</button></div>
 <p class="fine">The shop data here is a sanitized snapshot from a separate two-order test. No names, order secrets or tickets are restored. A cancellation refund requires a separate decision.</p>
 <a href="./recover.html#${refund}">Inspect the full settlement ↗</a></section>`
  const disable = (id: string, flag: boolean) => (($(id) as HTMLButtonElement).disabled = flag)
  function controls(busy: boolean) {
    for (const id of ['rebuild', 'liveRestore']) disable(id, busy || !!ledger)
    disable('joinOrders', busy || !ledger || compared)
    disable('repeatRestore', busy || !compared)
    disable('exportRestore', busy || !ledger)
    disable('resetRestore', busy)
  }
  async function restore() {
    controls(true)
    const start = performance.now()
    $('restoredStatus').textContent = 'Checking the refund, close, payments and contract…'
    try {
      const docs: Record<string, unknown> | undefined = live
        ? undefined
        : (await import('../tests/horizon-689a9409.json')).default
      const result = await rebuild(wasm, docs ? async (id, s = '') => docs[id + s] : horizon)
      const before = count
      count = await write(result.entries, db)
      ledger = result
      $('restoredStatus').textContent =
        (before
          ? 'Repeat import · ' + (count - before) + ' new transactions'
          : 'Restored ' + count + ' transactions') +
        ' · ' +
        result.reads +
        (live ? ' live' : ' saved') +
        ' responses · ' +
        Math.round(performance.now() - start) +
        ' ms'
      $('transactionCount').textContent = count + ' transactions'
      $('ledgerRows').innerHTML = result.entries
        .map(
          (e) =>
            `<a target="_blank" rel="noopener" href="https://horizon-testnet.stellar.org/transactions/${e.hash}"><span>${e.kind}${e.kind === 'Seat payment' ? ' #' + e.route : ''}</span><b>${e.amount} USDC ↗</b></a>`,
        )
        .join('')
    } catch (e) {
      $('restoredStatus').textContent =
        'Restore stopped. ' + String(e).slice(0, 145) + ' Try the saved responses.'
    } finally {
      controls(false)
    }
  }
  $('rebuild').onclick = () => {
    live = false
    void restore()
  }
  $('liveRestore').onclick = () => {
    live = true
    void restore()
  }
  $('joinOrders').onclick = async () => {
    controls(true)
    try {
      const shop = (await import('../proof/disaster.json')).default
      const rows = joinOrders(ledger!, shop.bindings)
      $('decisions').innerHTML =
        '<div class="auditGrid">' +
        rows
          .map(
            (r) =>
              `<div><b>Route #${r.route}</b><span>12 USDC paid</span><strong class="badge ${r.confirmed ? 'green' : 'amber'}">${r.decision}</strong></div>`,
          )
          .join('') +
        '</div>'
      compared = true
    } catch (e) {
      $('decisions').textContent = String(e)
    } finally {
      controls(false)
    }
  }
  $('repeatRestore').onclick = restore
  $('exportRestore').onclick = () => download('recovered-payments.csv', ledger!.csv, 'text/csv')
  $('resetRestore').onclick = () => {
    clean()
    location.reload()
  }
}
