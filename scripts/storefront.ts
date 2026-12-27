import { build } from 'vite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { Account, Operation, StrKey, TransactionBuilder, hash } from '@stellar/stellar-sdk/base'
import {
  checkout,
  exactPayments,
  paySeats,
  type Cart,
  type Checkpoint,
  type Choice,
  type Draft,
} from '../lib/checkout.ts'
import { previewCart, previewPayment, workshopSeats } from '../lib/checkout-preview.ts'
import { network, dollar } from '../lib/assets.ts'
import { money, type Invoice, type Journal } from '../lib/book.ts'
import { profileKey } from './profile.ts'
import { checkoutFile } from './checkpoint.ts'
import { cancelSale, runCheckout } from '../lib/testnet.ts'
import { signForBuyer } from '../lib/wallet.ts'
import { verifyRecord, type ReviewRecord } from '../lib/strict-reviewer.ts'
import { bridge, checkImports } from './shop.ts'
import { deskPath, withReviewer } from './desk.ts'

const atomic = process.argv.includes('--atomic')
const offline = process.argv.includes('--offline')
const name = process.argv.find((a) => a.startsWith('--session='))?.slice(10)
const restoring = process.argv.includes('--resume')
const cancelB = process.argv.includes('--cancel-b')
if ((restoring || cancelB) && !name) throw Error('Specify an isolated checkout session')
const file = name ? checkoutFile(name, offline, restoring) : undefined
const saved = file?.state
if (saved && restoring && !!saved.atomic !== atomic) throw Error('Resume the original payment mode')
if (saved) saved.atomic = atomic
const operator =
  name && !offline
    ? await profileKey(name, undefined, '.local/merchant-keys', saved?.open?.treasury)
    : undefined
if (!offline && !deskPath) throw Error('Start npm run reviewer:isolated or choose --offline')
const buildResult = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: {
      entry: 'integration/wallet.ts',
      name: 'Buyer',
      formats: ['iife'],
      fileName: () => 'wallet.js',
    },
  },
})
const html = await readFile('integration/storefront.html', 'utf8')
const output = Array.isArray(buildResult) ? buildResult[0] : buildResult
if (!('output' in output)) throw Error('Missing wallet bundle')
const bundle = output.output.find((file) => file.type === 'chunk' && file.isEntry)
if (bundle?.type !== 'chunk') throw Error('Missing browser wallet')
const js = bundle.code
const reviewerPin = process.argv.find((v) => v.startsWith('--reviewer='))?.slice(11)
const group = process.argv.find((v) => v.startsWith('--pair='))?.slice(7)
if (group && (!/^\d+,\d+$/.test(group) || (!offline && !reviewerPin) || !atomic))
  throw Error('Expected two assigned seats and a pinned reviewer')
const path = saved?.path ?? '/' + randomUUID() + '/'
const root = 'http://127.0.0.1:'
let origin = ''
let view: {
  title: string
  version: string
  action?: 'start' | 'prepare' | 'sign'
  cart?: Cart
  index?: number
  atomic?: boolean
  offline?: boolean
  address?: string
  unsigned?: string
  close?: string
  note?: string
} & Checkpoint = { title: 'Print night', version: randomUUID(), confirmed: [], offline, atomic }
let accept: ((value: string) => void) | undefined
let reloads = 0
let provider = saved?.provider ?? 'browser'
const elapsed = () => Math.round(performance.now())
const show = (title: string, extra: Partial<typeof view> = {}) => {
  view = { ...view, action: undefined, unsigned: undefined, title, version: randomUUID(), ...extra }
  console.log(title)
}
function ask(
  action: NonNullable<typeof view.action>,
  title: string,
  extra: Partial<typeof view> = {},
) {
  if (accept) throw Error('Another decision pending')
  show(title, { ...extra, action })
  return new Promise<string>((resolve) => {
    accept = resolve
  })
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  )
  const fail = () => res.writeHead(409).end()
  if ('http://' + req.headers.host !== origin) return fail()
  if (req.method === 'GET') {
    if (req.url === path) {
      if (view.confirmed.length === 1 && view.action === 'prepare') reloads++
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
    }
    if (req.url === path + 'wallet.js')
      return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(js)
    if (req.url === path + 'action')
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(view))
    return res.writeHead(404).end()
  }
  if (
    req.method !== 'POST' ||
    req.url !== path + 'action' ||
    req.headers.origin !== origin ||
    req.headers['content-type'] !== 'application/json'
  )
    return fail()
  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 64000) return fail()
    }
    const { version, value, wallet } = JSON.parse(body)
    if (!accept || version !== view.version || typeof value !== 'string' || !value) return fail()
    if (view.action === 'prepare' && value !== 'pay' && !(view.index && value === 'finish'))
      return fail()
    if (view.action === 'start') {
      if (
        (offline && wallet === 'varial') ||
        !['browser', 'varial'].includes(wallet) ||
        !StrKey.isValidEd25519PublicKey(value)
      )
        return fail()
      provider = wallet
    }
    const resolve = accept
    accept = undefined
    show('Checking your selection…')
    res.writeHead(204).end()
    resolve(value)
  } catch {
    return fail()
  }
})
server.listen(saved?.port ?? 0, '127.0.0.1')
await once(server, 'listening')
const endpoint = server.address()
if (!endpoint || typeof endpoint === 'string') throw Error('No loopback port')
origin = root + endpoint.port
if (saved) {
  saved.port = endpoint.port
  file!.save()
}
console.log(origin + path)
async function run() {
  const address =
    saved?.address ??
    (await ask('start', offline ? 'Offline wallet rehearsal' : 'Two seats for print night', {
      note: offline
        ? 'Offline only. No Stellar or pretix writes.'
        : 'This creates public Stellar testnet transactions and two local test orders.',
    }))
  assert.ok(StrKey.isValidEd25519PublicKey(address))
  if (saved) {
    saved.address = address
    saved.provider = provider
    file!.save()
  }
  show(restoring ? 'Restoring the original checkout' : 'Preparing your wallet', { address })
  const wallet = {
    address,
    sign: (unsigned: string) =>
      ask(
        'sign',
        view.cart
          ? atomic
            ? 'Check both seats'
            : 'Check seat ' + 'AB'[view.index!]
          : 'Approve test USDC',
        {
          unsigned,
        },
      ),
  }
  const authorize = async (cart: Cart, index: number, confirmed: string[]): Promise<Choice> => {
    const decision = await ask(
      'prepare',
      index ? 'Seat A confirmed. Continue?' : 'Check your two orders',
      { cart, index, confirmed },
    )
    if (decision !== 'pay' && decision !== 'finish') throw Error('No authorization')
    return decision
  }
  const checkpoint = ({ confirmed, pending }: Checkpoint) => {
    if (saved) {
      saved.checkpoint = { confirmed, pending }
      file!.save()
    }
    show(pending ? 'Preparing payment…' : 'Checking receipts…', { confirmed, pending })
  }
  if (offline) {
    if (deskPath)
      await withReviewer(async (request) =>
        assert.ok((await request({ action: 'identify' })).strict),
      )
    const payer = new Account(address, String(saved?.checkpoint.confirmed.length ?? 0))
    if (!restoring)
      await signForBuyer(
        wallet,
        new TransactionBuilder(payer, { networkPassphrase: network, fee: '1000' })
          .addOperation(Operation.changeTrust({ asset: dollar }))
          .setTimeout(100)
          .build(),
      )
    const invoices = workshopSeats
      .slice(0, 2)
      .map((row, i) => ({ ...row, id: group?.split(',')[i] ?? row.id }))
    const { treasury, asset } = previewCart(invoices)
    const vault = group ? StrKey.encodeContract(hash(address)) : previewCart(invoices).vault
    const cart = checkout(invoices, vault, treasury, asset, address)
    const journal: Journal = {
      vault,
      treasury,
      asset,
      batch: 0,
      invoices,
      receipts: saved?.receipts ?? [],
    }
    await paySeats(
      cart,
      {
        atomic,
        authorize,
        checkpoint,
        review: async () => exactPayments(cart),
        read: async () => ({ closed: false, journal }),
        prepare: async (op) => previewPayment(payer, op, 100, atomic ? cart : undefined),
        send: async (tx, index) => {
          const signed = await signForBuyer(wallet, tx, { cart, index: atomic ? 'cart' : index })
          const id = Buffer.from(signed.hash()).toString('hex')
          journal.receipts.push({ ledger: index + 1, events: [], tx: id, envelope: signed.toXDR() })
          if (saved) {
            saved.receipts = journal.receipts
            file!.save()
          }
          return id
        },
      },
      saved?.checkpoint,
    )
    show('Wallet rehearsal complete', {
      note: atomic
        ? '1 signed cart · 2 transfers · No broadcast'
        : view.confirmed.length +
          (view.confirmed.length === 1 ? ' signed transfer · ' : ' signed transfers · ') +
          reloads +
          (reloads === 1 ? ' reload after A · No broadcast' : ' reloads after A · No broadcast'),
    })
    return
  }
  await withReviewer(async (request) => {
    const desk = await request({ action: 'identify' })
    if (!desk.strict) throw Error('Strict reviewer required')
    if (reviewerPin && desk.reviewer !== reviewerPin) throw Error('Unexpected reviewer identity')
    const checkDesk = async () => {
      const current = await request({ action: 'identify' })
      if (!current.strict || current.reviewer !== desk.reviewer)
        throw Error('Reviewer changed. Payment paused.')
    }
    const start = elapsed()
    const orders: Invoice[] =
      saved?.orders ??
      (group
        ? (await bridge('enroll', ...group.split(','))).map((d: Draft, i: number) => ({
            ref: d.ref,
            due: d.amount,
            id: group.split(',')[i],
          }))
        : await bridge('checkout'))
    if (saved) {
      saved.orders = orders
      file!.save()
    }
    const ordersMs = elapsed() - start
    const ids = orders.map((o) => o.id)
    const states = () => bridge('states', ...ids)
    const before = await states()
    const drafts = (cart: Cart): Promise<Draft[]> =>
      bridge('drafts', cart.vault, cart.treasury, ...ids)
    show('Waiting for reviewer enrollment')
    let record: ReviewRecord | undefined
    const proof = await runCheckout(
      await readFile('public/pigeonhole.wasm'),
      (_n, title) => show(title),
      async (msg) => {
        if (msg.action === 'close' && msg.journal.receipts.length === 2) {
          const bad = structuredClone(msg)
          const [a, b] = bad.journal.receipts
          ;[a.tx, b.tx] = [b.tx, a.tx]
          await assert.rejects(request(bad), /disagree with independent discovery/)
          show('Swapped receipts refused. Awaiting approval.')
        }
        const response = await request(msg)
        if (msg.action === 'close') record = response.record
        return response
      },
      orders,
      'USDC',
      {
        atomic,
        authorize,
        checkpoint,
        review: async (cart) => {
          if (!restoring)
            assert.deepEqual(await bridge('attach', cart.vault, cart.treasury), [
              'address shown',
              'address shown',
            ])
          return drafts(cart)
        },
        settle: (cart) => bridge('settlement', cart.vault, cart.treasury, ...ids),
        recheck: async (cart) => {
          await checkDesk()
          return drafts(cart)
        },
      },
      wallet,
      operator && saved
        ? {
            operator,
            open: saved.open,
            checkpoint: saved.checkpoint,
            ready: (open) => {
              saved.open = open
              file!.save()
            },
            closing: (hash) => {
              saved.closing = hash
              file!.save()
            },
          }
        : undefined,
    )
    const id = proof.close.slice(0, 8)
    const save = async (name: string, data: unknown) =>
      writeFile('proof/' + name + '-' + id + '.json', JSON.stringify(data, null, 2) + '\n', {
        flag: 'wx',
      })
    await save('run', proof)
    assert.ok(
      record &&
        verifyRecord(record) &&
        record.digest === proof.digest &&
        record.vault === proof.journal.vault &&
        record.reviewer === proof.reviewer,
    )
    show('Importing the verified close', { close: proof.close })
    const importing = elapsed()
    const sync = await bridge('sync', proof.close)
    const importMs = elapsed() - importing
    const throughImportMs = elapsed() - start
    const after = await states()
    const repeat = await bridge('sync', proof.close)
    const again = await states()
    const { decisions, book } = checkImports(proof.journal, after, again, sync, repeat)
    await save('pretix', {
      mode: 'Local pretix storefront with synthetic orders',
      wallet: provider === 'varial' ? 'Varial (browser reported)' : 'Browser WebCrypto Ed25519',
      atomic,
      ordersMs,
      restoredAfterA: restoring,
      importMs,
      throughImportMs,
      reloadsAfterSeatA: reloads,
      confirmed: view.confirmed,
      close: proof.close,
      record,
      before,
      after,
      again,
      sync,
      repeat,
    })
    show(
      decisions.every((v) => v === 'confirmed')
        ? 'Both seats paid once'
        : decisions.map((v, i) => 'Seat ' + (i ? 'B' : 'A') + ' ' + v).join(' · '),
      {
        note:
          'Two imports · ' +
          money(book.release) +
          ' USDC released · ' +
          money(book.retained) +
          ' returned',
      },
    )
    console.log('Evidence', id)
    if (cancelB && operator && saved && decisions.every((v) => v === 'confirmed')) {
      show('Canceling paid seat B in the test shop')
      assert.equal(await bridge('cancel-test', ids[1], proof.journal.vault), 'canceled')
      const canceled = await states()
      const held = await bridge('sync', proof.close)
      assert.equal(held[1], 'canceled, hold for review')
      await bridge('refund-ready', ids[1], proof.journal.vault, proof.journal.treasury, proof.close)
      show('Reviewing a 12 USDC merchant refund')
      const refund = await cancelSale(
        operator,
        proof.close,
        ids[1],
        await readFile('public/pigeonhole.wasm'),
        request,
        async (hash) => {
          saved.refund = hash
          file!.save()
        },
      )
      console.log('Merchant refund confirmed', refund)
      const first = await bridge('refund-sync', refund),
        second = await bridge('refund-sync', refund)
      assert.deepEqual([first, second], ['refunded', 'already refunded'])
      const final = await states()
      assert.deepEqual(
        final.map((r: { payment: string }) => r.payment),
        ['confirmed', 'refunded'],
      )
      await save('merchant', {
        close: proof.close,
        refund,
        route: ids[1],
        canceled,
        held,
        first,
        second,
        final,
      })
      show('Seat A kept. Seat B refunded.', {
        note: '12 USDC returned by the shop · Repeat import ignored',
      })
    }
  })
}
run().catch((e) => {
  console.error(e)
  show('Checkout paused', {
    note: 'Inspect the current hash and orders. Never resubmit an uncertain payment.',
  })
})
