// Dedicated loopback test wallet. Only the public key and signed XDR leave this page.
import { StrKey, Transaction } from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import { network } from '../lib/assets.ts'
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
async function act(view: View, end = false) {
  let value = end ? 'finish' : 'pay'
  if (view.action === 'start') value = (await identity(true)).address
  if (view.action === 'sign') {
    const { address, privateKey } = await identity()
    if (address !== view.address) throw Error('Buyer changed')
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
      {
        address,
        sign: async (raw) => {
          const body = new Transaction(raw, network)
          const sig = await crypto.subtle.sign('Ed25519', privateKey, new Uint8Array(body.hash()))
          body.addSignature(address, Buffer.from(sig).toString('base64'))
          return body.toXDR()
        },
      },
      tx,
      cart ? { cart, index: view.index! } : undefined,
    )
    value = signed.toXDR()
  }
  const response = await fetch(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: view.version, value }),
  })
  if (!response.ok)
    throw Error('Expired or refused action. Reload to check the receipt before continuing.')
}
function render(view: View) {
  const n = view.index ?? 0
  get('h1').textContent = view.title
  get('#note').textContent = view.note ?? 'Free test USDC · Two separate orders in local pretix'
  get('#wallet').textContent = view.address
    ? 'Wallet · ' + view.address
    : 'A new test-only wallet will be created in this browser.'
  const rows = get('#rows')
  rows.replaceChildren()
  for (let i = 0; i < 2; i++) {
    const row = document.createElement('div')
    const seat = view.cart?.seats[i]
    const line = document.createElement('b')
    const hash = view.confirmed[i]
    line.textContent =
      'Seat ' +
      'AB'[i] +
      '   /   12 USDC   ·   ' +
      (hash
        ? 'Confirmed'
        : view.pending && i === view.confirmed.length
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
  button.hidden = !view.action
  button.disabled = false
  finish.disabled = false
  finish.hidden = !(view.action === 'prepare' && n > 0)
  button.textContent =
    view.action === 'start'
      ? 'Reserve two seats · Start testnet checkout'
      : view.action === 'prepare'
        ? 'Review seat ' + 'AB'[n]
        : view.cart
          ? 'Sign 12 USDC for seat ' + 'AB'[n]
          : 'Approve test USDC trustline'
  if (view.pending && !view.action)
    get('#receipt').textContent = 'Awaiting confirmation · ' + view.pending
  else get('#receipt').textContent = ''
  if (view.close) {
    get('#receipt').textContent = 'Close · ' + view.close
    indexedDB.deleteDatabase('pigeonhole-test-wallet')
  }
  const submit = async (end: boolean) => {
    working = true
    button.disabled = finish.disabled = true
    try {
      await act(view, end)
      working = false
      version = ''
    } catch (e) {
      fail(e)
    }
  }
  button.onclick = () => submit(false)
  finish.onclick = () => submit(true)
}
let working = false,
  version = ''
function fail(e: unknown) {
  working = true
  button.disabled = finish.disabled = true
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
