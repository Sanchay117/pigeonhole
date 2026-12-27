import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import { recoverAny, currentBuild, horizon } from '../lib/verify.ts'
import { exportCsv } from '../lib/export.ts'
import { money, stroops } from '../lib/book.ts'
import atomicShop from '../proof/pretix-eef09258.json'
import { atomicClose, checkPurchase, purchase, savedCart } from '../lib/atomic-proof.ts'
import { recordings } from '../lib/recordings.ts'
import merchant from '../proof/merchant-05822e22.json'
import adjustment from '../proof/pretix-68af9ae6.json'
import guarded from '../proof/pretix-0ee32d47.json'

const field = document.querySelector<HTMLInputElement>('#close')!
const form = document.querySelector<HTMLFormElement>('#find')!
const status = document.querySelector('#status')!
const result = document.querySelector('#result')!
const button = form.querySelector('button')!
const entry = (type: string, label: string, cls = '') => {
  const el = document.createElement(type)
  el.textContent = label
  el.className = cls
  return el
}
const link = (id: string, label: string) => {
  const a = document.createElement('a')
  a.href = 'https://horizon-testnet.stellar.org/transactions/' + id
  a.target = '_blank'
  a.rel = 'noopener'
  a.textContent = label + ' ↗'
  return a
}
const shorten = (s: string) => s.slice(0, 8) + '…' + s.slice(-6)
let download: string | undefined
let operation = 0

function clear() {
  if (download) URL.revokeObjectURL(download)
  result.replaceChildren()
  status.textContent = 'This page reads public testnet data only.'
  button.disabled = false
  operation++
}

const restart = () => import('../tests/horizon-8f0f3e08.json')
const replay: Record<string, () => Promise<{ default: Record<string, unknown> }>> = {
  ...Object.fromEntries(recordings.map((r) => [r.proof.close, r.archive])),
  [atomicClose]: savedCart,
  [merchant.close]: () => import('../tests/horizon-05822e22.json'),
  [merchant.refund]: () => import('../tests/horizon-05822e22.json'),
  [adjustment.close]: () => import('../tests/horizon-68af9ae6.json'),
  [guarded.close]: () => import('../tests/horizon-0ee32d47.json'),
  '7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248': () =>
    import('../tests/horizon-db7764f7.json'),
  '689a94094d32b98ba7b49d0658d56d45f3c04f0e3b75983989886aa161022d71': () =>
    import('../tests/horizon-689a9409.json'),
  '8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799': () =>
    import('../tests/horizon-689a9409.json'),
  db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407: () =>
    import('../tests/horizon-db7764f7.json'),
  d625e4baf89729710764753dfb9bb11e3b0b0444d17afd8bf3cb890d4bc64960: () =>
    import('../tests/horizon-7409d561.json'),
  '7409d561e5bec45f351280aa169fe055b3dd8139f7218c312d831a84af526f50': () =>
    import('../tests/horizon-7409d561.json'),
  '98647abf1b520571ac2fe7978b3264afcc4312498868820b06e0fd2dcc026a9f': () =>
    import('../tests/horizon-32f88080.json'),
  '32f88080cbf324c5d79c3134b902e997796c7f24c0f0c3dd54820ae01bfe8e85': () =>
    import('../tests/horizon-32f88080.json'),
  d12f95f31aa087f6d69a9ac4174f03507835c2c6d9ed8dee5c06a3fe554f9990: () =>
    import('../tests/horizon-fdb78ba4.json'),
  fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25: () =>
    import('../tests/horizon-fdb78ba4.json'),
  f17d5b36dfdff38cc2335d3e2ec9c3f25a0249eeed1953ca1160840bb9beb989: () =>
    import('../tests/horizon-7409d561.json'),
  '8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e': restart,
  f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244: restart,
}
async function run(offline = false) {
  clear()
  const start = performance.now()
  const current = operation
  const id = field.value.trim().toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(id)) {
    status.textContent = 'Expected a 64-character transaction hash.'
    return
  }
  const wallet =
    id === atomicClose ? atomicShop : recordings.find((r) => r.proof.close === id)?.shop
  history.replaceState(null, '', '#' + id)
  button.disabled = true
  status.textContent = 'Reading the settlement receipt…'
  try {
    const wasm = await fetch(import.meta.env.BASE_URL + 'pigeonhole.wasm')
    if (!wasm.ok) throw Error('Could not load reference contract')
    const captured = offline ? (await replay[id]()).default : undefined
    let count = 0
    const envelopes: Record<string, unknown> = {}
    const { book, index, journal, late, close, wasmId, reserve, cancellation } = await recoverAny(
      id,
      new Uint8Array(await wasm.arrayBuffer()),
      async (hash, suffix) => {
        const doc = captured ? captured[hash + (suffix ?? '')] : await horizon(hash, suffix)
        if (current !== operation) throw Error('Superseded')
        if ((wallet || id === adjustment.close) && !suffix) envelopes[hash] = doc
        count++
        status.textContent =
          count +
          ' Horizon responses received. Checking the order list, payments and authorizations…'
        return doc
      },
    )
    if (current !== operation) return
    let checkoutDetail: HTMLElement | undefined
    if (wallet) {
      const { checkSignatures } = await import('../lib/checkout-evidence.ts')
      if (current !== operation) return
      const verified =
        id === atomicClose ? checkPurchase(book, envelopes) : checkSignatures(envelopes, wallet)
      if (
        book.digest !== wallet.record.digest ||
        index.reviewer !== wallet.record.reviewer ||
        journal.vault !== wallet.record.vault
      )
        throw Error('Signed review and recovered settlement disagree')
      checkoutDetail = entry('section', '', 'paper pad provenance')
      checkoutDetail.id = 'walletReceipt'
      checkoutDetail.append(
        entry('small', 'Recorded checkout / ' + wallet.wallet),
        entry(
          'h3',
          id === atomicClose
            ? 'One buyer signature verified for both seats'
            : verified.signatures + ' buyer signatures verified',
        ),
        entry(
          'p',
          'The reviewer’s signed record matches this book and reports ' +
            verified.rejections +
            ' rejected proposal. A single operator ran the shop and reviewer terminals.',
        ),
      )
      if (id === atomicClose)
        checkoutDetail.append(
          link(purchase, 'View both 12 USDC transfers'),
          entry(
            'p',
            'The two routes share a transaction hash. The shop and reviewer both authorized the 24 USDC payout.',
          ),
        )
      for (const [i, row] of wallet.before.entries()) {
        const line = entry('div', '', 'line')
        line.append(
          entry('b', 'Route #' + row.route),
          entry('span', row.status + ' → ' + wallet.after[i].status),
          entry('span', wallet.again[i].confirmations + ' confirmation', 'badge green'),
        )
        checkoutDetail.append(line)
      }
      checkoutDetail.append(
        entry(
          'p',
          'The order states above come from two recorded local pretix imports. The CSV contains only the recovered financial records.',
          'fine',
        ),
      )
    }
    if (id === adjustment.close) {
      const { checkAdjustment } = await import('../lib/settlement-proof.ts')
      if (current !== operation) return
      const { after } = checkAdjustment(book, envelopes)
      checkoutDetail = entry('section', '', 'paper pad provenance')
      checkoutDetail.id = 'adjustedReceipt'
      checkoutDetail.append(
        entry('small', 'Direct deposits / Stellar testnet'),
        entry('h3', 'Seat A kept. Seat B canceled.'),
        entry(
          'p',
          'Both buyer signatures and the joint payout verified. The signed reviewer record reports one refusal. The buyer received 2 USDC above the price of A plus 12 for B.',
        ),
      )
      for (const [i, row] of after.entries()) {
        const line = entry('div', '', 'line')
        line.append(
          entry('b', 'Seat ' + (i ? 'B' : 'A') + ' · #' + row.route),
          entry('span', row.status),
          entry(
            'span',
            row.confirmations === 1 ? '1 confirmation' : '0 confirmations',
            i ? 'badge gray' : 'badge green',
          ),
        )
        checkoutDetail.append(line)
      }
      checkoutDetail.append(
        entry(
          'p',
          'These are local pretix test orders after two imports. The ledger proves the payments and return. One operator ran both signing roles.',
          'fine',
        ),
      )
    }
    if (id === merchant.close && !cancellation) {
      const note = entry('section', '', 'paper pad')
      const follow = entry('a', 'View the separate refund →', 'labLink') as HTMLAnchorElement
      follow.href = '#' + merchant.refund
      note.append(entry('h3', 'A later cancellation was recorded for B'), follow)
      result.append(note)
    }
    status.textContent = offline
      ? 'Offline replay of saved testnet responses. No live ledger check.'
      : 'Verified against Horizon using ' +
        count +
        ' public responses. Share this URL to repeat the check.'
    const ledger = entry('section', '', 'paper pad')
    const heading = entry('div', '', 'bar')
    heading.append(entry('h3', 'Recovered invoices'))
    download = URL.createObjectURL(
      new Blob([exportCsv(book, { close, reserve, late, cancellation })], { type: 'text/csv' }),
    )
    const save = document.createElement('a')
    save.textContent = 'Save CSV'
    save.href = download
    save.className = 'light'
    save.download = 'pigeonhole-' + id.slice(0, 8) + '.csv'
    heading.append(save)
    ledger.append(
      heading,
      entry(
        'p',
        id === atomicClose
          ? 'One buyer signature paid for two seats. Each 12 test USDC transfer has its own route in the same transaction.'
          : 'Amounts in test ' +
              book.code +
              '. Open a transaction to inspect the original payment.',
        'fine',
      ),
    )
    for (const row of book.rows) {
      const line = entry('div', '', 'line')
      const detail = entry('div', '', 'sources')
      for (const c of row.entries) detail.append(link(c.tx, money(c.amount) + ' ' + book.code + ''))
      let reference = entry('b', row.ref)
      if (id === atomicClose) {
        reference = entry('details', '', 'seatInvoice')
        const seat = 'Seat ' + (row.id === '19' ? 'A' : 'B') + ' · Route #' + row.id
        reference.append(entry('summary', seat), entry('code', row.ref))
      }
      line.append(
        reference,
        detail,
        entry(
          'span',
          row.id === cancellation?.route
            ? 'Canceled · ' + cancellation.amount + ' refunded'
            : row.state === 'Canceled'
              ? 'Canceled' + (row.returned ? ' · ' + money(row.returned) + ' returned' : '')
              : row.state === 'Matched'
                ? row.returned
                  ? money(row.applied) + ' paid · ' + money(row.returned) + ' returned'
                  : 'Paid'
                : row.state === 'Open'
                  ? 'Open'
                  : 'Returned',
          row.state === 'Matched' && row.id !== cancellation?.route ? 'badge green' : 'badge gray',
        ),
      )
      ledger.append(line)
    }
    for (const c of book.review) {
      const line = entry('div', '', 'line')
      line.append(
        entry('b', c.id === null ? 'Missing ID' : 'Unknown ID'),
        link(c.tx, money(c.amount) + ' ' + book.code + ''),
        entry('span', 'Returned', 'badge amber'),
      )
      ledger.append(line)
    }
    const summary = entry('section', '', 'paper pad')
    summary.append(
      entry('small', offline ? 'Offline replay' : 'Verified close'),
      entry('h2', money(book.release) + ' ' + book.code + ' paid'),
    )
    for (const [label, value] of [
      ['Total received', book.total + reserve],
      ['Returned to payers', book.retained],
      [reserve ? 'Reserved at close' : 'Left at close', reserve],
    ] as const) {
      const pair = entry('div', '', 'pair')
      pair.append(entry('span', label), entry('b', money(value) + ' ' + book.code + ''))
      summary.append(pair)
    }
    summary.append(entry('div', '', 'rule'), link(close + '/effects', 'Inspect payouts'))
    if (cancellation) {
      const panel = entry('section', '', 'paper pad')
      panel.append(
        entry('small', 'After settlement / Merchant return'),
        entry(
          'h3',
          cancellation.amount + ' ' + book.code + ' returned to ' + shorten(cancellation.payer),
        ),
        entry(
          'p',
          'The shop and reviewer authorized a separate refund for route #' +
            cancellation.route +
            '. The original close below remains unchanged.',
        ),
        entry(
          'p',
          money(book.release) +
            ' USDC at close · ' +
            money(book.release - stroops(cancellation.amount)) +
            ' USDC net to organizer',
        ),
        link(id + '/effects', 'Check refund'),
      )
      result.append(panel)
    }
    if (late) {
      const extra = entry('section', '', 'after')
      const body = entry('div', '')
      body.append(
        entry(
          'small',
          offline ? 'After closing · Recorded return' : 'After closing · Verified separately',
        ),
        entry('h3', late.amount + ' ' + book.code + ' returned to ' + shorten(late.payer)),
        entry(
          'p',
          'The original payer and reviewer authorized this return. It leaves the closed invoice totals unchanged.',
        ),
      )
      extra.append(
        body,
        link(
          late.refund + '/effects',
          late.held ? 'Inspect reserve return' : 'Inspect late refund',
        ),
      )
      result.append(extra)
    }
    const layout = entry('div', '', 'layout')
    layout.append(ledger, summary)
    const trail = entry('section', '', 'paper pad provenance')
    trail.append(entry('h3', offline ? 'Checks against saved records' : 'How this was verified'))
    const steps = [
      [
        wasmId === currentBuild
          ? 'Contract code matches this build'
          : 'Verified earlier contract build',
        index.upload,
      ],
      ['Invoice amounts and routes set before payment', index.deploy],
      ['Shop and reviewer authorized the close', close],
      ...(late
        ? [
            [
              late.held ? 'Unenrolled deposit isolated at close' : 'Payment arrived after close',
              late.deposit,
            ],
            ['Payer and reviewer authorized the refund', late.refund],
          ]
        : []),
    ]
    for (const [text, hash] of steps) {
      const row = entry('div', '', 'line')
      row.append(entry('b', text), link(hash, shorten(hash)))
      trail.append(row)
    }
    for (const [label, value] of [
      [book.code + ' asset contract', book.asset],
      ...(late ? [[late.held ? 'Reserve claimant' : 'Late payer', late.payer]] : []),
      ['Receiving contract', journal.vault],
      ['Treasury', journal.treasury],
      ['Reviewer', index.reviewer],
      ['Recomputed journal SHA-256', book.digest],
    ]) {
      trail.append(entry('h4', label), entry('code', value, 'code'))
    }
    trail.append(
      entry(
        'p',
        'Horizon supplies transaction inclusion and success. Evidence covers the closed batch and cannot establish who controls the signing keys or what the buyer intended.',
        'fine',
      ),
    )
    if (offline)
      result.prepend(entry('p', 'Recorded example only. Live ledger verification failed.', 'warn'))
    result.append(layout)
    if (checkoutDetail) result.append(checkoutDetail)
    result.append(trail)
    const ms = Math.round(performance.now() - start)
    const elapsed = ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'
    const ready = entry('span', ' CSV ready in ' + elapsed + '.')
    ready.id = 'receiptTime'
    ready.dataset.ms = String(ms)
    ready.dataset.reads = String(count)
    status.append(ready)
  } catch (error) {
    if (current === operation) {
      status.textContent = 'Could not verify this receipt. ' + String(error).slice(0, 180)
      if (!offline && Object.hasOwn(replay, id)) {
        const fallback = document.createElement('button')
        fallback.type = 'button'
        fallback.className = 'light'
        fallback.textContent = 'Replay saved responses offline'
        fallback.onclick = () => void run(true)
        result.append(
          entry('p', 'The live check failed. This replay only checks recorded data.'),
          fallback,
        )
      }
    }
  } finally {
    if (current === operation) button.disabled = false
  }
}

field.oninput = clear
form.onsubmit = (event) => {
  event.preventDefault()
  void run()
}
function openLink() {
  field.value = location.hash.slice(1)
  if (field.value) void run()
  else clear()
}
window.addEventListener('hashchange', openLink)
openLink()
