import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import {
  createIcons,
  ArrowUpRight,
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  Download,
  FileText,
  Fingerprint,
  Inbox,
  Play,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  X,
  ArrowRight,
} from 'lucide'
import { follow } from './watch.ts'
import { withReviewer } from './desk.ts'
import { contractFor, currency, issuer, type Currency } from '../lib/assets.ts'
import { exportCsv, exportProof } from '../lib/export.ts'
import { amountOnly } from '../lib/compare.ts'
import { browserCheckout } from '../lib/recordings.ts'
import sample from '../proof/run-7515ed0f.json'
import { money, stroops, reconcile, type Journal, type Credit, type Invoice } from '../lib/book.ts'
import type { Proof } from '../lib/testnet.ts'

function chooseAsset(code: Currency, name: string) {
  return (
    '<label class="currency">Test asset<select name="' +
    name +
    '">' +
    (['USDC', 'XLM'] as const)
      .map(
        (c) =>
          '<option value="' +
          c +
          '" ' +
          (code === c ? 'selected' : '') +
          '>' +
          (c === 'USDC' ? 'USDC · Circle test issuer' : 'XLM · Native') +
          '</option>',
      )
      .join('') +
    '</select></label>'
  )
}

const icons = {
  ArrowUpRight,
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  Download,
  FileText,
  Fingerprint,
  Inbox,
  Play,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  X,
  ArrowRight,
}
const paint = () => createIcons({ icons, attrs: { 'stroke-width': 1.8 } })
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
const main = $('#main'),
  panel = $('#panel'),
  dialog = $<HTMLDialogElement>('dialog')
const icon = (name: string) => '<i data-lucide="' + name + '"></i>'
const safe = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const short = (s: string) => s.slice(0, 7) + '…' + s.slice(-6)
const number = (n: bigint) => {
  const [a, b = ''] = money(n).split('.')
  return a + '.' + b.padEnd(2, '0')
}
const link = (tx: string, label = short(tx)) =>
  '<a target="_blank" rel="noopener" href="https://horizon-testnet.stellar.org/transactions/' +
  tx +
  '">' +
  label +
  icon('arrow-up-right') +
  '</a>'
const copy = (s: string) =>
  '<button class="copy" aria-label="Copy ' +
  safe(s) +
  '" data-copy="' +
  safe(s) +
  '">' +
  icon('copy') +
  '</button>'
const code = (s: string) => '<div class="code"><code>' + safe(s) + '</code>' + copy(s) + '</div>'
const wasm = async () => {
  const res = await fetch(import.meta.env.BASE_URL + 'pigeonhole.wasm')
  if (!res.ok) throw Error('Contract file unavailable')
  return new Uint8Array(await res.arrayBuffer())
}
let proof: Proof = sample
let filter = 'All',
  checked = false,
  busy = false
let book: ReturnType<typeof reconcile>
let work: Journal | undefined
let timer: number

function toast(s: string) {
  const t = $('#toast')
  t.textContent = s
  t.className = 'visible'
  clearTimeout(timer)
  timer = window.setTimeout(() => (t.className = ''), 3500)
}
function modal(html: string) {
  panel.innerHTML = html
  paint()
  if (!dialog.open) dialog.showModal()
}
function download(name: string, text: string, mime = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: mime }))
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function badge(state: string) {
  const cls = state === 'Matched' ? 'green' : state === 'Open' ? 'gray' : 'amber'
  return (
    '<span class="badge ' +
    cls +
    '">' +
    icon(cls === 'green' ? 'circle-check' : cls === 'gray' ? 'clock-3' : 'triangle-alert') +
    state +
    '</span>'
  )
}
function entries(list: Credit[]) {
  return list
    .map(
      (c) =>
        '<div class="line"><b>' +
        money(c.amount) +
        ' ' +
        book.code +
        '</b><span>Ledger ' +
        c.ledger +
        '</span>' +
        link(c.tx) +
        '</div>',
    )
    .join('')
}
function detail(id: string) {
  const r = book.rows.find((r) => r.id === id)
  if (r) {
    modal(
      '<small>Invoice &nbsp; / &nbsp; ' +
        r.id +
        '</small><h2>' +
        safe(r.ref) +
        '</h2>' +
        badge(r.state) +
        '<p>Received ' +
        money(r.paid) +
        ' of ' +
        r.due +
        ' ' +
        book.code +
        '. ' +
        (r.state === 'Matched'
          ? 'The exact amount arrived on this route.'
          : 'Only an exact total is eligible for settlement.') +
        '</p><h4>Deposit address</h4>' +
        code(r.address) +
        '<p class="fine">Testnet only. Use a Stellar asset contract transfer to this W address. Never send funds to the sample till.</p><h4>Transfers</h4>' +
        (entries(r.entries) || '<p>No payments on this route.</p>'),
    )
  } else {
    const c = book.review.find((x) => x.key === id)!
    const refunded = location.hash !== '#workbench'
    modal(
      '<small>Exception</small><h2>' +
        money(c.amount) +
        (refunded ? ' ' + book.code + ' returned</h2>' : ' ' + book.code + ' in review</h2>') +
        badge(refunded ? 'Returned' : 'Review') +
        '<p>' +
        (c.id === null
          ? 'The payer sent ' + book.code + ' to the base contract address without an invoice ID.'
          : 'This payment used an unknown route, ' + c.id + '.') +
        (refunded
          ? ' The contract returned this payment to the original sender in the same transaction that paid the shop.</p>'
          : ' A matching amount is insufficient evidence. Confirm with the sender before acting.</p>') +
        entries([c]) +
        '<h4>Sender</h4>' +
        code(c.from) +
        (refunded
          ? '<p>' + link(proof.close + '/effects', 'View both payouts on Horizon') + '</p>'
          : '<p class="fine">This view is read-only. No money has moved.</p>'),
    )
  }
}
function compare(index: number, reveal = false) {
  const solutions = amountOnly(book.rows, book.transfers)
  const pick = solutions[index]
  const lines = book.rows
    .map((row, i) => {
      const items = reveal ? row.entries : pick[i]
      const parts = items.map(
        (c) => '<span>' + money(c.amount) + ' <code>' + c.tx.slice(0, 6) + '</code></span>',
      )
      return (
        '<div class="line"><b>' +
        safe(row.ref) +
        '</b><div class="chits">' +
        (parts.join(' + ') || 'Open') +
        '</div></div>'
      )
    })
    .join('')
  const body = reveal
    ? '<small>Routes restored / Actual result</small><h2>Only ' +
      money(book.release) +
      ' ' +
      book.code +
      ' matched</h2><p>INK-044 has no transfer carrying its ID. The unassigned payment, <code>' +
      short(book.review[0].tx) +
      '</code>, went back to its sender.</p>'
    : '<small>Amounts only / Hypothetical ' +
      (index + 1) +
      ' of ' +
      solutions.length +
      '</small><h2>' +
      solutions.length +
      ' ways to balance</h2><p>Five transfers from the same wallet add up to the full ' +
      money(book.total) +
      ' ' +
      book.code +
      ' due. Every arrangement below would mark all four invoices paid, including INK-044.</p>'
  modal(
    body +
      '<div class="pair"><small>Invoice</small><small>' +
      book.code +
      ' &nbsp; / &nbsp; Tx prefix</small></div>' +
      lines +
      (reveal
        ? '<button class="light wide" data-case="' + index + '">Hide route IDs again</button>'
        : '<button class="light wide" data-case="' +
          ((index + 1) % solutions.length) +
          '">Try another match</button><button class="blue wide" data-reveal="' +
          index +
          '">Reveal actual routes</button>'),
  )
}

function table() {
  const mapped = book.rows.map((r) => ({
    key: r.id,
    title: r.ref,
    route: '#' + r.id,
    expected: r.due,
    amount: r.paid,
    state: r.state,
  }))
  const unmapped = book.review.map((c) => ({
    key: c.key,
    title: 'Unassigned',
    route: c.id ? '#' + c.id : 'No ID',
    expected: '',
    amount: c.amount,
    state: location.hash === '#workbench' ? 'Review' : 'Returned',
  }))
  const rows = [...mapped, ...unmapped]
  const visible = rows.filter(
    (r) =>
      filter === 'All' ||
      (filter === 'Review' ? !['Matched', 'Open'].includes(r.state) : r.state === filter),
  )
  return (
    '<div class="paper ledger"><div class="bar"><h3>' +
    (location.hash === '#workbench' ? 'Invoice book' : 'Ink &amp; Fold') +
    '</h3><button class="light" data-action="csv">' +
    icon('download') +
    'Export CSV</button></div>' +
    '<div class="filters">' +
    ['All', 'Matched', location.hash === '#workbench' ? 'Review' : 'Returned', 'Open']
      .map(
        (f) =>
          '<button data-filter="' +
          f +
          '" aria-pressed="' +
          (filter === f) +
          '">' +
          f +
          '</button>',
      )
      .join('') +
    (location.hash === '#workbench'
      ? ''
      : '<button class="compare" data-case="0">Hide route IDs ' +
        icon('arrow-right') +
        '</button>') +
    '</div>' +
    '<div class="grid head"><span>Invoice</span><span>Route ID</span><span>Due</span><span>Received</span><span>Status</span><span></span></div>' +
    visible
      .map(
        (r) =>
          '<button class="grid row" data-detail="' +
          r.key +
          '"><strong>' +
          icon(['Review', 'Returned'].includes(r.state) ? 'inbox' : 'file-text') +
          safe(r.title) +
          '</strong><code>' +
          r.route +
          '</code><span>' +
          (r.expected ? number(stroops(r.expected)) : 'N/A') +
          '</span><span>' +
          number(r.amount) +
          '</span>' +
          badge(r.state) +
          icon('chevron-right') +
          '</button>',
      )
      .join('') +
    (visible.length ? '' : '<p class="empty">No items in this view.</p>') +
    '<div class="foot">' +
    book.rows.length +
    ' invoices &nbsp; / &nbsp; ' +
    book.transfers.length +
    ' transfers <span>Amounts in ' +
    book.code +
    '</span></div></div>'
  )
}
function slip() {
  return (
    '<aside class="paper slip"><div class="slip-inner"><div class="bar"><h3>Close receipt</h3><span class="stamp">Settled</span></div>' +
    '<small>To treasury</small><div class="total">' +
    number(book.release) +
    ' <em>' +
    book.code +
    '</em></div>' +
    '<div class="rule"></div><div class="pair">Invoice batch<b>' +
    number(book.total) +
    '</b></div>' +
    '<div class="pair">Returned to payer<b>' +
    number(book.retained) +
    '</b></div>' +
    (BigInt(proof.remaining) > 0n
      ? '<div class="pair">Reserved at close<b>' + money(BigInt(proof.remaining)) + '</b></div>'
      : '') +
    '<div class="pair">Close transaction' +
    link(proof.close) +
    '</div>' +
    '<div class="rule"></div><button class="blue wide" data-action="verify">' +
    icon('shield-check') +
    (checked ? 'Verified on Horizon' : 'Verify on Stellar') +
    '</button>' +
    '<a class="trail" href="./recover.html#' +
    (proof.late?.refund ?? proof.close) +
    '">Rebuild from one hash ' +
    icon('arrow-right') +
    '</a></div></aside>'
  )
}

function inbox() {
  return (
    `
    <section class="hero"><div>
      <small><b class="dot"></b>Protocol 30 &nbsp; / &nbsp; ${proof === sample ? 'Recorded' : 'Fresh'} testnet run</small>
      <h1>${book.code} without memos</h1>
      <p>One Soroban contract. A unique W address for every invoice.</p>
      <div class="heroLinks"><a class="blue" href="#judge">90-second tour</a><a class="light" href="#checkout">Try checkout ${icon('arrow-right')}</a>
      <a class="labLink" href="#settlement">Compare settlement</a><a class="labLink" href="#compare">Compare routing</a><a class="labLink" href="#disaster">Rebuild after data loss</a></div>
    </div><img src="${import.meta.env.BASE_URL}flight.svg" alt=""></section>
    <div class="layout"><div id="table">${table()}</div>${slip()}</div>` +
    (proof.late
      ? '<section class="after"><div class="returnIcon">' +
        icon('refresh-cw') +
        '</div><div><small>After closing</small><h3>' +
        proof.late.amount +
        ' ' +
        book.code +
        ' arrived late and went back</h3><p>The payer and reviewer signed the return. The shop stayed offline and the invoice book stayed closed.</p></div><a class="light" href="./recover.html#' +
        proof.late.refund +
        '">Check both receipts ' +
        icon('arrow-right') +
        '</a></section>'
      : '') +
    '<div class="note">' +
    icon('triangle-alert') +
    '<div><b>Why return 12 ' +
    book.code +
    '?</b><p>It matches INK-044 by amount, but arrived without a route ID. Try hiding the IDs to see how many ways the totals fit. <a href="#challenge" class="labLink">Try six challenges →</a></p></div></div>'
  )
}
function evidence() {
  const j = proof.journal
  return (
    '<section class="intro"><small>Stellar testnet / Protocol 30</small><h1>Audit trail</h1><p>Read the original orders, check the transfers and verify both payouts using Stellar Horizon.</p></section>' +
    '<div class="layout"><div class="paper pad"><h3>On-chain activity</h3><div class="line"><b>01 &nbsp; Upload Wasm</b>' +
    link(proof.upload) +
    '</div><div class="line"><b>02 &nbsp; Deploy till</b>' +
    link(proof.deploy) +
    '</div>' +
    j.receipts
      .map((r, i) => {
        const c = book.transfers.find((c) => c.tx === r.tx)!
        return (
          '<div class="line"><b>0' +
          (i + 3) +
          ' &nbsp; ' +
          (book.rows.find((row) => row.id === c.id)?.ref ?? 'No route') +
          '</b><span>' +
          money(c.amount) +
          ' ' +
          book.code +
          '</span>' +
          link(c.tx) +
          '</div>'
        )
      })
      .join('') +
    '<div class="warn"><b>Stale close rejected in RPC simulation</b><p>Expected 42 ' +
    book.code +
    '. The last payment raised the balance to 54. The simulation returned <code>' +
    safe(proof.stale) +
    '</code>. This check was never broadcast.</p></div>' +
    '<div class="line"><b>08 &nbsp; Close</b><span>42 paid + 12 returned</span>' +
    link(proof.close) +
    '</div>' +
    (proof.late
      ? '<div class="line"><b>09 &nbsp; Late deposit</b><span>' +
        proof.late.amount +
        ' ' +
        book.code +
        '</span>' +
        link(proof.late.deposit) +
        '</div><div class="line"><b>10 &nbsp; Payer refund</b><span>Shop offline</span>' +
        link(proof.late.refund) +
        '</div><div class="warn"><b>Repeat claim rejected in simulation</b><p>Each late deposit can be returned once. The second attempt failed with <code>' +
        safe(proof.late.replay) +
        '</code>.</p></div><h4>Late payer</h4>' +
        code(proof.late.payer)
      : '') +
    '<h4>' +
    book.code +
    ' asset contract</h4>' +
    code(book.asset) +
    (book.code === 'USDC' ? '<h4>Circle test issuer</h4>' + code(issuer) : '') +
    '<h4>Receiving contract</h4>' +
    code(j.vault) +
    '<h4>Fixed treasury</h4>' +
    code(j.treasury) +
    '<h4>Second signer</h4>' +
    code(proof.reviewer) +
    '</div>' +
    '<div><section class="paper pad"><h3>Journal fingerprint</h3><p>The close includes this SHA-256 digest of invoices and credits. Even a changed invoice reference produces a different digest.</p>' +
    code(book.digest) +
    '<p class="fine">The reviewer rebuilds each transfer from Horizon before signing. The CLI uses a separate reviewer process and the browser uses a worker. A ledger proves the two authorizations. It cannot prove two different people controlled the keys.</p>' +
    '<button class="blue wide" data-action="verify">' +
    icon('shield-check') +
    (checked ? 'Verified on Horizon' : 'Verify on Stellar') +
    '</button><button class="light wide" data-action="proof">' +
    icon('download') +
    'Download evidence</button></section>' +
    '<section class="paper pad"><h3>Lost the invoice file?</h3><p>Rebuild it on a separate page with just the close hash. No saved invoices or wallet required.</p>' +
    code(proof.close) +
    '<a class="light wide" href="./recover.html#' +
    proof.close +
    '">Rebuild from one hash ' +
    icon('arrow-right') +
    '</a></section>' +
    '<section class="paper pad"><h3>Can a swap fool the reviewer?</h3><p>Swap the records of two equal payments in a local copy. Every total still balances. Run the real pre-signing check against Horizon without broadcasting anything.</p><button class="light wide" data-action="tamper">' +
    icon('fingerprint') +
    'Swap two receipts</button><p id="mismatch" role="status"></p></section></div></div>'
  )
}
function workbench() {
  const j = work ?? proof.journal
  return (
    '<section class="intro"><small>Read-only tools / Stellar testnet</small><h1>Use your data</h1><p>Discover payments from a contract address or build an invoice book by hand.</p></section>' +
    '<section class="paper pad" id="watch"><div class="bar"><h3>Live payment discovery</h3><small>Read only</small></div><label>Receiving contract</label><div class="searchbox"><input aria-label="Contract to watch" value="' +
    safe(j.vault) +
    '"><button type="button" class="blue">Watch till</button></div><p class="fine" role="status">Loads the orders and asset automatically. Scans recent testnet events. Open totals include unverified payers.</p><div class="discovered"></div></section>' +
    '<form class="paper pad" id="work"><h3>Manual reconciliation</h3>' +
    chooseAsset(currency(j.asset), 'asset') +
    '<div class="fields"><label>Receiving contract<input name="vault" required value="' +
    j.vault +
    '"></label><label>Treasury account<input name="treasury" required value="' +
    j.treasury +
    '"></label>' +
    '<label>Invoice, unique numeric route, amount due<textarea name="rows" required rows="5">' +
    j.invoices.map((i) => [i.ref, i.id, i.due].join(',')).join('\n') +
    '</textarea></label>' +
    '<label>Transaction hashes, one per line (optional)<textarea rows="5" name="txs" placeholder="Leave blank to generate addresses only">' +
    j.receipts.map((r) => r.tx).join('\n') +
    '</textarea></label></div>' +
    '<p class="fine">Use a different ID for each invoice, including across batches. The prefilled example belongs to a disposable testnet account. Do not send funds there. Lookups use Stellar RPC. Older direct transfers are read from Horizon.</p>' +
    '<button class="blue">' +
    icon('refresh-cw') +
    'Build invoice book</button><span role="status" id="msg"></span></form><div id="table">' +
    (work ? table() : '') +
    '</div><section class="paper pad provenance"><h3>What happens when three buyers pay?</h3><p>Check a second testnet batch with split, short, excess and unidentified payments. It was generated from two editable CSV files with <code>npm run rehearse</code>.</p><a class="light" href="./recover.html#73c895dacdbf1368bda894e2a26f1498b6de8ea1d040eb5cdef545d5cbfbde0f">Recover the three-buyer batch ' +
    icon('arrow-right') +
    '</a></section>'
  )
}
let disconnect: (() => void) | undefined
const more = $<HTMLDetailsElement>('#more')
document.addEventListener('click', (event) => {
  const target = event.target as Element
  if (!more.contains(target) || target.closest('a')) more.open = false
})
document.addEventListener('keydown', (event) => {
  if (more.open && event.key === 'Escape') {
    more.open = false
    $('#more summary').focus()
  }
})
more.addEventListener('focusout', (event) => {
  if (event.relatedTarget instanceof Node && !more.contains(event.relatedTarget)) more.open = false
})
function render() {
  disconnect?.()
  more.open = false
  const recovery = './recover.html#' + (proof.late?.refund ?? proof.close)
  const bundle = location.hash === '#compare-bundle'
  const page = bundle ? 'workflows' : location.hash.slice(1) || 'judge'
  const mode = [
    'evidence',
    'sandbox',
    'workbench',
    'tickets',
    'challenge',
    'compare',
    'workflows',
    'disaster',
    'settlement',
    'judge',
    'resume',
    'trial',
    'checkout',
  ].includes(page)
    ? page
    : 'inbox'
  document.querySelectorAll('nav a').forEach((a) => {
    const active = a.getAttribute('href') === '#' + mode
    a.classList.toggle('current', active)
    if (active) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  $('#more summary').classList.toggle('current', !!more.querySelector('a.current'))
  book = reconcile(mode === 'workbench' && work ? work : proof.journal)
  const recoverLink = $<HTMLAnchorElement>('#recoverLink')
  recoverLink.href = mode === 'checkout' ? './recover.html#' + browserCheckout.shop.close : recovery
  recoverLink.title =
    mode === 'checkout'
      ? 'Recover the recorded 24 USDC checkout'
      : 'Recover the current inbox settlement'
  if (mode === 'judge') {
    main.innerHTML = '<div id="judge"><p class="intro">Opening recorded checkouts…</p></div>'
    const root = $('#judge')
    void Promise.all([import('./judge.ts'), wasm()])
      .then(([m, bytes]) =>
        m.showJudge(root, bytes, (hash) => {
          if (!root.isConnected) return
          recoverLink.href = './recover.html#' + hash
          recoverLink.title = 'Recover this step’s testnet receipt'
        }),
      )
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'sandbox') {
    main.innerHTML = '<div id="sandbox"></div>'
    const root = $('#sandbox')
    void import('./sandbox.ts')
      .then((m) => m.showSandbox(root, download))
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'settlement') {
    main.innerHTML = '<div id="settlement"><p class="intro">Loading paired checkouts…</p></div>'
    const root = $('#settlement')
    void Promise.all([import('./settlement.ts'), wasm()])
      .then(([m, bytes]) => m.showSettlement(root, bytes, download))
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'disaster') {
    main.innerHTML = '<div id="disaster"><p class="intro">Opening an empty ledger…</p></div>'
    const root = $('#disaster')
    void Promise.all([import('./disaster.ts'), wasm()])
      .then(([m, bytes]) => m.showDisaster(root, bytes, download))
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'resume') {
    main.innerHTML = '<div id="checkout"><p class="intro">Verifying receipts…</p></div>'
    const root = $('#checkout')
    void import('./resume.ts')
      .then((m) => m.showResume(root))
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'checkout') {
    main.innerHTML = '<div id="checkout"><p class="intro">Preparing seats…</p></div>'
    const root = $('#checkout')
    void import('./checkout.ts')
      .then((m) => m.showCheckout(root, openCheckout))
      .catch((e) => (root.textContent = 'Checkout unavailable. ' + String(e)))
    return
  }
  if (mode === 'compare') {
    main.innerHTML = '<div id="routing"><p class="intro">Preparing unsigned transfers…</p></div>'
    const root = $('#routing')
    void import('./routing.ts')
      .then((m) => m.showRouting(root))
      .catch((error) => (root.textContent = 'Comparison unavailable. ' + String(error)))
    return
  }
  if (mode === 'trial') {
    main.innerHTML = '<div id="comparison"><p class="intro">Checking the checkout trial…</p></div>'
    const root = $('#comparison')
    void import('./trial.ts')
      .then((m) => m.showTrial(root, download))
      .catch((error) => (root.textContent = 'Trial unavailable. ' + String(error)))
    return
  }
  if (mode === 'workflows') {
    main.innerHTML =
      '<div id="comparison"><p class="intro">Checking the comparison inputs…</p></div>'
    const root = $('#comparison')
    void import('./comparison.ts')
      .then((m) => m.showComparison(root, download, bundle))
      .catch((error) => (root.textContent = 'Comparison unavailable. ' + String(error)))
    return
  }
  if (mode === 'challenge') {
    main.innerHTML = '<div id="lab"><p class="intro">Loading recorded transactions…</p></div>'
    const root = $('#lab')
    void Promise.all([import('./challenge.ts'), wasm()])
      .then(([m, bytes]) => m.showChallenge(root, bytes, recovery))
      .catch((e) => (root.textContent = String(e)))
    return
  }
  if (mode === 'tickets') {
    main.innerHTML = '<div id="tickets"><p class="intro">Checking the captured receipt…</p></div>'
    const root = $('#tickets')
    void Promise.all([import('./tickets.ts'), wasm()])
      .then(([m, bytes]) => m.showTickets(root, bytes, download))
      .catch((e) => {
        root.textContent = String(e)
      })
    return
  }
  main.innerHTML =
    (mode === 'evidence' ? evidence() : mode === 'workbench' ? workbench() : inbox()) +
    '<footer><span>Pigeonhole &nbsp; / &nbsp; Stellar testnet</span><span>Test assets only &nbsp; · &nbsp; No real funds</span></footer>'
  if (mode === 'workbench') disconnect = follow($('#watch'))
  paint()
}
window.addEventListener('hashchange', () => {
  filter = 'All'
  render()
  window.scrollTo(0, 0)
})
document.addEventListener('submit', async (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== 'work') return
  event.preventDefault()
  const form = event.target as HTMLFormElement
  const data = new FormData(form)
  const field = (key: string) => String(data.get(key)).trim()
  const msg = $('#msg')
  work = undefined
  $('#table').replaceChildren()
  const submit = form.querySelector('button')!
  submit.disabled = true
  try {
    const invoices = field('rows')
      .split(/\r?\n/)
      .map((line) => {
        const fields = line.split(',').map((x) => x.trim())
        if (fields.length !== 3) throw Error('Use three comma-separated values per invoice.')
        const [ref, id, due] = fields
        return { ref, id, due }
      })
    const hashes = [...new Set(field('txs').split(/\s+/).filter(Boolean))]
    if (hashes.length > 30 || invoices.length > 500)
      throw Error('Try up to 500 invoices and 30 transfers at once.')
    const j: Journal = {
      asset: contractFor(field('asset')),
      invoices,
      batch: 0,
      treasury: field('treasury'),
      vault: field('vault'),
      receipts: [],
    }
    reconcile(j)
    msg.textContent = 'Reading testnet…'
    const { lookup } = await import('../lib/testnet.ts')
    for (let i = 0; i < hashes.length; i += 5)
      j.receipts.push(...(await Promise.all(hashes.slice(i, i + 5).map(lookup))))
    const result = reconcile(j)
    if (!form.isConnected) return
    work = j
    book = result
    filter = 'All'
    $('#table').innerHTML = table()
    paint()
    const ignored = hashes.length - new Set(book.transfers.map((c) => c.tx)).size
    msg.textContent =
      book.transfers.length + ' credits found. ' + ignored + ' unrelated transactions ignored.'
  } catch (err) {
    msg.textContent = String(err)
  } finally {
    submit.disabled = false
  }
})

async function verifyCurrent() {
  const target = proof
  modal(
    '<small data-checking>Public Horizon</small><h2>Checking the ledger…</h2><p>Checking the order list, payment routes, both authorizations and the late return.</p>',
  )
  try {
    const [{ verify }, bytes] = await Promise.all([import('../lib/verify.ts'), wasm()])
    await verify(target, bytes)
    if (target !== proof || busy || !dialog.open || !panel.querySelector('[data-checking]')) return
    checked = true
    render()
    if (dialog.open)
      modal(
        '<small>Stellar testnet</small><h2>Ledger checks passed</h2><p>The uploaded Wasm matches a pinned release. All five payment calls agree with the saved invoice book. The close contains the same journal fingerprint and both authorizations. The treasury received 42 ' +
          book.code +
          '. The payer got 12 ' +
          book.code +
          ' back at close and 2 ' +
          book.code +
          ' after closing.</p>' +
          code(target.digest) +
          '<p>' +
          link(target.close, 'Open close transaction') +
          '</p>',
      )
  } catch (err) {
    if (dialog.open && panel.querySelector('[data-checking]'))
      modal(
        '<h2>Unable to verify</h2><p>' +
          safe(String(err)) +
          '</p><p>Horizon may be unavailable or the testnet may have reset. Try again or run a fresh demo.</p>',
      )
  }
}

const run = $<HTMLButtonElement>('#run')
function openCheckout(orders: Invoice[], asset: Currency) {
  if (busy) return
  const total = money(orders.reduce((sum, s) => sum + stroops(s.due), 0n))
  modal(
    '<small>Stellar testnet / Free assets</small><h2>Open a new test till?</h2><p>Prepare ' +
      orders.length +
      ' payments totaling ' +
      total +
      ' ' +
      asset +
      '. This creates disposable accounts and a public testnet contract. No seat payment is sent until your second confirmation.</p><p>Keep this tab open. All seats confirm in one transaction. Test keys are discarded when you leave.</p><button class="blue wide" id="createTill">Create test till</button>',
  )
  $('#createTill').onclick = async () => {
    if (busy) return
    run.disabled = busy = true
    dialog.classList.add('busy')
    const { liveSlot } = await import('./resume.ts')
    let point: import('../lib/checkout.ts').Checkpoint = { confirmed: [] }
    const save = () => sessionStorage.setItem(liveSlot, JSON.stringify({ ...point, vault, close }))
    const attempts = new Set<string>()
    let vault = ''
    let canceled = false
    let close = ''
    try {
      const [bytes, { runCheckout }, { exactPayments }] = await Promise.all([
        wasm(),
        import('../lib/testnet.ts'),
        import('../lib/checkout.ts'),
      ])
      const result = await withReviewer((request) =>
        runCheckout(
          bytes,
          (step, title, tx) => {
            if (step >= 4 && step < 4 + orders.length && tx && title.startsWith('Sending '))
              attempts.add(tx)
            if (step === orders.length + 7 && tx) {
              close = tx
              save()
            }
            modal(
              '<small>Multi-seat checkout / Testnet</small><h2>' +
                safe(title) +
                '</h2><progress value="' +
                step +
                '" max="' +
                (orders.length + 7) +
                '"></progress><p>Keep this tab open. Do not send payments separately.</p>' +
                (tx ? link(tx, 'View transaction') : ''),
            )
          },
          request,
          orders,
          asset,
          {
            atomic: true,
            checkpoint: (state) => {
              point = state
              if (vault) save()
            },
            review: async (cart) => {
              vault = cart.vault
              const rows = cart.seats
                .map(
                  (s) =>
                    '<p><b>' +
                    safe(s.ref) +
                    ' · ' +
                    s.due +
                    ' ' +
                    cart.code +
                    ' · #' +
                    s.id +
                    '</b></p><div class="code"><code>' +
                    s.address +
                    '</code></div>',
                )
                .join('')
              modal(
                '<small>Verified open till / Testnet</small><h2>Review ' +
                  cart.total +
                  ' ' +
                  cart.code +
                  '</h2><p>These are the new destinations. Check each seat before paying. One signature covers all transfers.</p>' +
                  rows +
                  '<button class="blue wide" id="payCart">Send ' +
                  cart.seats.length +
                  ' payments together</button><button class="light wide" id="stopCart">Cancel before payment</button>',
              )
              const approved = await new Promise<boolean>((resolve) => {
                $('#payCart').onclick = () => resolve(true)
                $('#stopCart').onclick = () => resolve(false)
              })
              if (!approved) {
                canceled = true
                throw Error('Canceled')
              }
              modal(
                '<h2>Rechecking the till…</h2><p>Checking payment instructions before signing.</p>',
              )
              return exactPayments(cart)
            },
          },
        ),
      )
      const book = reconcile(result.journal)
      modal(
        '<small>Checkout settled / Testnet</small><h2>' +
          money(book.release) +
          ' ' +
          book.code +
          ' paid</h2><p>' +
          book.rows.length +
          ' seats matched. No tickets issued.</p>' +
          book.rows
            .map(
              (r) =>
                '<div class="pair"><b>' +
                safe(r.ref) +
                ' · ' +
                r.due +
                '</b>' +
                link(r.entries[0].tx, 'Payment') +
                '</div>',
            )
            .join('') +
          '<p><a href="./recover.html#' +
          result.close +
          '">Recover this checkout from the close ↗</a></p><button id="saveCart" class="blue wide">Download checkout evidence</button>',
      )
      $('#saveCart').onclick = () =>
        download('checkout-' + result.close.slice(0, 8) + '.json', exportProof(result))
    } catch (e) {
      if (canceled)
        modal(
          '<h2>Checkout canceled</h2><p>The test till was created. No seat payments were sent.</p>',
        )
      else
        modal(
          '<h2>Checkout stopped</h2><p>' +
            safe(String(e).slice(0, 230)) +
            '</p>' +
            (attempts.size
              ? '<p>Some transfers may have succeeded. Check each transaction before paying again. Nothing will retry automatically.</p>' +
                [...attempts].map((tx) => '<p>' + link(tx) + '</p>').join('')
              : '<p>No seat payments were submitted.</p>') +
            (vault ? code(vault) : '') +
            (close ? '<a href="./recover.html#' + close + '">Recover the close</a>' : ''),
        )
    } finally {
      run.disabled = busy = false
      dialog.classList.remove('busy')
    }
  }
}
run.onclick = () =>
  modal(
    '<small>Allow 2 to 4 minutes / Testnet</small><h2>Run a fresh batch</h2><p>Test four invoices, close the till and return a late transfer with the shop offline. A separate web worker checks the ledger and signs as reviewer.</p><p>Free test assets only. Keys are discarded when this run ends. Keep this tab open.</p>' +
      chooseAsset('USDC', 'demoAsset') +
      '<button data-action="start" class="blue wide">' +
      icon('play') +
      'Start testnet run</button>',
  )
async function start() {
  if (busy) return
  let confirmedClose: string | undefined
  let lateDeposit: string | undefined
  run.disabled = busy = true
  dialog.classList.add('busy')
  try {
    const [bytes, { runDemo }] = await Promise.all([wasm(), import('../lib/testnet.ts')])
    const selected = $<HTMLSelectElement>('[name="demoAsset"]').value as Currency
    proof = await withReviewer((request) =>
      runDemo(
        bytes,
        (step, title, tx) => {
          if (step === 12) confirmedClose = tx
          if (step === 14) lateDeposit = tx
          modal(
            '<small>Testnet &nbsp; / &nbsp; ' +
              step +
              ' of 15</small><h2>' +
              safe(title) +
              '</h2><progress value="' +
              step +
              '" max="15"></progress><p>Keep this tab open through the late refund.</p>' +
              (tx ? link(tx, 'Last transaction') : ''),
          )
        },
        request,
        undefined,
        selected,
      ),
    )
    checked = false
    filter = 'All'
    location.hash = 'inbox'
    render()
    modal(
      '<small>Settlement confirmed</small><h2>42 ' +
        book.code +
        ' released</h2><p>12 test ' +
        book.code +
        ' went back to the payer. The payer also recovered 2 ' +
        book.code +
        ' after close. Save the refund hash to recover both receipts.</p>' +
        code(proof.late!.refund) +
        '<p><a href="./recover.html#' +
        proof.late!.refund +
        '">Rebuild from one hash</a></p><button class="blue wide" data-action="proof">Download evidence</button>',
    )
  } catch (err) {
    modal(
      '<h2>Run interrupted</h2><p>' +
        safe(String(err).slice(0, 290)) +
        '</p>' +
        (confirmedClose
          ? '<p>The close succeeded. Check the original payouts before starting another run.</p>' +
            code(confirmedClose) +
            '<a class="light wide" href="./recover.html#' +
            confirmedClose +
            '">Recover this close</a>' +
            (lateDeposit
              ? '<p>Late payment sent. The return has not been verified.</p>' + link(lateDeposit)
              : '')
          : '<p>The previous invoice book is unchanged. Retry with a fresh till or run <code>npm run demo</code> locally.</p>'),
    )
  } finally {
    run.disabled = busy = false
    dialog.classList.remove('busy')
  }
}
dialog.oncancel = (e) => {
  if (busy) e.preventDefault()
}
$('#exit').onclick = () => dialog.close()
document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest('button')
  if (!b) return
  const d = b.dataset
  if (d.copy) {
    try {
      await navigator.clipboard.writeText(d.copy)
      toast('Copied')
    } catch {
      toast('Clipboard unavailable. Select the address to copy it.')
    }
  }
  if (d.filter) {
    filter = d.filter
    $('#table').innerHTML = table()
    paint()
  }
  if (d.detail) detail(d.detail)
  if (d.case !== undefined) compare(Number(d.case))
  if (d.reveal !== undefined) compare(Number(d.reveal), true)
  if (d.action === 'csv')
    download(
      'pigeonhole-' + book.digest.slice(0, 8) + '.csv',
      exportCsv(book, location.hash !== '#workbench'),
      'text/csv',
    )
  if (d.action === 'proof')
    download('pigeonhole-' + proof.close.slice(0, 8) + '.json', exportProof(proof))
  if (d.action === 'verify') await verifyCurrent()
  if (d.action === 'start') await start()
  if (d.action === 'tamper') {
    const target = proof
    const j = structuredClone(target.journal)
    const [first, second] = j.receipts
    ;[first.events, second.events] = [second.events, first.events]
    const msg = $('#mismatch')
    msg.textContent =
      'Same ' + money(reconcile(j).total) + ' ' + book.code + '. Checking the payment destinations…'
    b.disabled = true
    try {
      const [{ review }, bytes] = await Promise.all([import('../lib/verify.ts'), wasm()])
      await review(j, target, bytes, new Set([target.payer]))
      msg.textContent = 'Unexpected result. The altered batch passed review.'
    } catch (error) {
      msg.textContent =
        error instanceof Error &&
        error.message === 'Verification failed: reported transfers or invoice digest'
          ? 'Rejected before signing. The payments still total 54 ' +
            book.code +
            ', but the route IDs no longer match their transaction hashes. The original book is unchanged.'
          : 'Check incomplete. ' + String(error).slice(0, 140)
    } finally {
      b.disabled = false
    }
  }
})
paint()
render()
