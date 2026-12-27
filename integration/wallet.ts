// Dedicated loopback test wallet. Only the public key and signed XDR leave this page.
import { StrKey, Transaction } from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import * as apiVarial from '@stellar/varial-sdk'
import { connectVarial, varialWallet } from '../lib/varial.ts'
import { network, issuer } from '../lib/assets.ts'
import { checkout, type Cart } from '../lib/checkout.ts'
import { signForBuyer } from '../lib/wallet.ts'

function request<T>(q: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
}

async function identity(create = false) {
  const open = indexedDB.open('pigeonhole-test-wallet', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('identity')
  const db = await request(open)
  try {
    const id = location.pathname
    const existing: CryptoKeyPair | undefined = await request(
      db.transaction('identity').objectStore('identity').get(id),
    )
    let keys = existing
    if (!keys && create) {
      keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, [
        'sign',
        'verify',
      ])) as CryptoKeyPair
      await request(db.transaction('identity', 'readwrite').objectStore('identity').add(keys, id))
    }
    if (!keys || keys.privateKey.extractable)
      throw Error('Missing disposable wallet. Do not pay again.')
    const address = StrKey.encodeEd25519PublicKey(
      new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)),
    )
    return { address, privateKey: keys.privateKey }
  } finally {
    db.close()
  }
}
type View = {
  title: string
  version: string
  action?: 'start' | 'sign' | 'prepare'
  cart?: Cart
  index?: number
  atomic?: boolean
  offline?: boolean
  address?: string
  unsigned?: string
  confirmed: string[]
  pending?: string
  close?: string
  note?: string
}
const get = (selector: string) => document.querySelector<HTMLElement>(selector)!
const button = get('#next') as HTMLButtonElement
const finish = get('#finish') as HTMLButtonElement
const api = location.pathname + 'action'
const varial = get('#varial') as HTMLButtonElement
const session = 'ph-wallet:' + location.pathname
const intent = 'ph-intent:' + location.pathname
const mode = () => sessionStorage.getItem(session)
async function localSigner() {
  const { address, privateKey } = await identity()
  return {
    address,
    sign: async (raw: string) => {
      const body = new Transaction(raw, network)
      const sig = await crypto.subtle.sign('Ed25519', privateKey, new Uint8Array(body.hash()))
      body.addSignature(address, Buffer.from(sig).toString('base64'))
      return body.toXDR()
    },
  }
}
async function act(view: View, end = false, external = false) {
  let value = end ? 'finish' : 'pay'
  if (view.action === 'start') {
    value = external ? await connectVarial(apiVarial) : (await identity(true)).address
    sessionStorage.setItem(session, (external ? 'Varial:' : 'Browser:') + value)
  } else if (
    !view.address ||
    !(mode() === 'Varial:' + view.address || mode() === 'Browser:' + view.address)
  ) {
    throw Error('Return to the original wallet tab. No payment sent.')
  }
  if (view.action === 'prepare' && !end) {
    const pinned = sessionStorage.getItem(intent)
    if (
      !view.cart ||
      view.cart.payer !== view.address ||
      view.index !== view.confirmed.length ||
      (view.index !== 0 && !pinned) ||
      (pinned && pinned !== JSON.stringify([!!view.atomic, view.cart]))
    )
      throw Error('Checkout changed. Inspect the original seats.')
    sessionStorage.setItem(intent, JSON.stringify([!!view.atomic, view.cart]))
  }
  if (view.action === 'sign') {
    const wallet =
      mode() === 'Varial:' + view.address
        ? varialWallet(apiVarial, view.address!)
        : await localSigner()
    const { address } = wallet
    if (address !== view.address) throw Error('Buyer changed')
    const pinned = sessionStorage.getItem(intent)
    if (
      view.cart
        ? pinned !== JSON.stringify([!!view.atomic, view.cart]) || view.cart.payer !== address
        : !!pinned
    )
      throw Error('Wallet request differs from the reviewed order.')
    const c = view.cart
    const cart =
      c &&
      checkout(
        c.seats.map(({ ref, due, id }) => ({ ref, due, id })),
        c.vault,
        c.treasury,
        c.asset,
        address,
      )
    if (
      cart &&
      (cart.code !== 'USDC' ||
        cart.total !== '24' ||
        cart.seats.length !== 2 ||
        cart.seats.some((s, i) => s.due !== '12' || s.address !== c!.seats[i].address) ||
        view.index !== view.confirmed.length)
    )
      throw Error('Expected the selected two seats')
    const tx = new Transaction(view.unsigned!, network)
    const signed = await signForBuyer(
      wallet,
      tx,
      cart ? { cart, index: view.atomic ? 'cart' : view.index! } : undefined,
    )
    value = signed.toXDR()
  }
  const response = await fetch(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: view.version, value, wallet: external ? 'varial' : 'browser' }),
  })
  if (!response.ok)
    throw Error('Expired or refused action. Reload to check the receipt before continuing.')
}
function render(view: View) {
  const n = view.index ?? 0
  get('h1').textContent = view.title
  get('#note').textContent = view.note ?? 'Free test USDC · Two separate orders in local pretix'
  get('#wallet').textContent = view.address
    ? (mode()?.startsWith('Varial:') ? 'Varial' : 'Browser') + ' · Test Net · ' + view.address
    : view.offline
      ? 'Built-in test wallet only. No extension or testnet required.'
      : 'Use an unfunded disposable Varial account on Test Net, or create a browser wallet.'
  if (view.action === 'sign' && mode()?.startsWith('Varial:') && view.cart)
    get('#note').textContent = view.atomic
      ? 'Check the testnet buy call and both W destinations in Varial. Each transfer must be 120000000 base units.'
      : 'In Varial open Transaction details. Check Test Net, the full W address below and 120000000 base units (12 USDC). Cancel if anything differs.'
  const rows = get('#rows')
  rows.replaceChildren()
  for (let i = 0; i < 2; i++) {
    const row = document.createElement('div')
    const seat = view.cart?.seats[i]
    const line = document.createElement('b')
    const hash = view.confirmed[view.atomic ? 0 : i]
    line.textContent =
      'Seat ' +
      'AB'[i] +
      '   /   12 USDC   ·   ' +
      (hash
        ? 'Confirmed'
        : view.action === 'sign' && view.cart && (view.atomic || i === view.index)
          ? 'Awaiting signature'
          : view.pending && (view.atomic || i === view.confirmed.length)
            ? 'Checking hash'
            : view.close
              ? 'Unpaid'
              : 'Remaining')
    row.append(line)
    if (seat) {
      const detail = document.createElement('small')
      detail.textContent = 'Route #' + seat.id + ' · ' + seat.address
      row.append(detail)
    }
    if (hash) {
      const tx = document.createElement('small')
      tx.textContent = hash
      row.append(tx)
    }
    rows.append(row)
  }
  varial.hidden = !!view.offline || view.action !== 'start'
  varial.disabled = false
  get('#asset').textContent =
    view.action === 'sign'
      ? view.cart
        ? view.atomic
          ? 'Both seats · 24 USDC · One signature'
          : 'Seat ' + 'AB'[n] + ' · 12 USDC · ' + view.cart.seats[n].address
        : 'Test USDC issuer · ' + issuer
      : ''
  button.hidden = !view.action
  button.disabled = false
  finish.disabled = false
  finish.hidden = !(view.action === 'prepare' && n > 0)
  button.textContent =
    view.action === 'start'
      ? 'Reserve two seats · Start testnet checkout'
      : view.action === 'prepare'
        ? view.atomic
          ? 'Review both seats'
          : 'Review seat ' + 'AB'[n]
        : view.cart
          ? view.atomic
            ? 'Sign 24 USDC for both seats'
            : 'Sign 12 USDC for seat ' + 'AB'[n]
          : 'Approve test USDC trustline'
  if (view.pending && !view.action)
    get('#receipt').textContent = 'Awaiting confirmation · ' + view.pending
  else get('#receipt').textContent = ''
  if (view.close) {
    get('#receipt').textContent = 'Close · ' + view.close
    if (mode()?.startsWith('Browser:')) indexedDB.deleteDatabase('pigeonhole-test-wallet')
    sessionStorage.removeItem(intent)
  }
  const submit = async (end: boolean, external = false) => {
    working = true
    varial.disabled = button.disabled = finish.disabled = true
    try {
      await act(view, end, external)
      working = false
      version = ''
    } catch (e) {
      fail(e)
    }
  }
  varial.onclick = () => submit(false, true)
  button.onclick = () => submit(false)
  finish.onclick = () => submit(true)
}
let working = false,
  version = ''
function fail(e: unknown) {
  working = true
  varial.disabled = button.disabled = finish.disabled = true
  get('#note').textContent = String(e) + ' No automatic retry.'
}
async function poll() {
  if (!working)
    try {
      const response = await fetch(api)
      const view: View = await response.json()
      if (!working && version !== view.version) {
        render(view)
        version = view.version
      }
    } catch {
      fail('Checkout service disconnected. Inspect the till.')
    }
  setTimeout(poll, 400)
}
void poll()
