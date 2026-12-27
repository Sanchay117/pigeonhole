import {
  Asset,
  Address,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  scValToNative,
  hash,
  xdr,
} from '@stellar/stellar-sdk/base'
import { reusableCode } from './code-cache.ts'
import { Api, Server, assembleTransaction } from '@stellar/stellar-sdk/rpc'
import { Buffer } from 'buffer'
import {
  network,
  money,
  reconcile,
  stroops,
  destination,
  type Journal,
  type Receipt,
  type Invoice,
} from './book.ts'

import {
  addr,
  i128,
  closeOp,
  staleCloseOp,
  constructorArgs,
  checkAuthorization,
} from './protocol.ts'
import type { RequestReview, Proposal } from './reviewer.ts'
import { recover, reviewCancellation, reviewLate, currentBuild } from './verify.ts'
import { contractFor, dollar, usdc, type Currency } from './assets.ts'
import type { Batch } from './scenario.ts'
import { signForBuyer, type TestWallet } from './wallet.ts'
import { reviewedJournal, ReviewChanged, prepareReviewedClose } from './settlement.ts'
import {
  checkout,
  fundedProgress,
  paySeats,
  checkCartPayment,
  seatBatch,
  resumePoint,
  type Checkpoint,
  type CheckoutReview,
} from './checkout.ts'
const server = new Server('https://soroban-testnet.stellar.org', { timeout: 30000 })
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export type Proof = {
  journal: Journal
  upload: string
  wasm: string
  deploy: string
  close: string
  digest: string
  remaining: string
  reserve?: string
  unexpected?: string[]
  reclaimed?: string
  timing?: { paymentsMs: number[]; settlementMs: number; discoveryMs: number }
  reviewer: string
  returned: string
  stale: string
  payer: string
  buyers?: string[]
  funding?: string
  late?: { deposit: string; refund: string; payer: string; amount: string; replay: string }
}
export type Report = (step: number, title: string, tx?: string) => void

export const defaults: Invoice[] = [
  { ref: 'INK-041', id: '4101', due: '12' },
  { ref: 'INK-042', id: '4102', due: '12' },
  { ref: 'INK-043', id: '4103', due: '18' },
  { ref: 'INK-044', id: '4104', due: '12' },
]

function receipt(r: Api.GetSuccessfulTransactionResponse): Receipt {
  return {
    tx: r.txHash,
    ledger: r.ledger,
    events: r.events.contractEventsXdr.flat().map((e) => e.toXDR('base64')),
  }
}

export async function archiveLookup(tx: string): Promise<Receipt> {
  if (!/^[a-f0-9]{64}$/.test(tx)) throw Error('Invalid transaction hash')
  const res = await fetch('https://horizon-testnet.stellar.org/transactions/' + tx, {
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw Error('No Horizon record for ' + tx.slice(0, 8))
  const doc = await res.json()
  if (doc.hash !== tx || doc.successful !== true || !doc.envelope_xdr)
    throw Error('Missing or failed historical transaction')
  return { tx, ledger: doc.ledger, events: [], envelope: doc.envelope_xdr }
}

export async function lookup(tx: string) {
  if (!/^[a-f0-9]{64}$/.test(tx)) throw Error('Invalid transaction hash')
  const r = await server.getTransaction(tx)
  if (r.status === 'NOT_FOUND') return archiveLookup(tx)
  if (r.status !== 'SUCCESS' || r.txHash !== tx)
    throw Error('Transaction failed or outside RPC history')
  return receipt(r)
}

async function build(signer: Keypair | string, op: xdr.Operation) {
  const src = await server.getAccount(typeof signer === 'string' ? signer : signer.publicKey())
  return new TransactionBuilder(src, { fee: '1000', networkPassphrase: network })
    .addOperation(op)
    .setTimeout(100)
    .build()
}

type Approval = {
  debit?: xdr.Operation
  request: RequestReview
  reviewer: string
  proposal: Proposal
}
async function submit(signer: Keypair, op: xdr.Operation, classic = false, reviewer?: Approval) {
  const raw = await build(signer, op)
  const tx = classic
    ? raw
    : reviewer
      ? await cosign(raw, reviewer)
      : await server.prepareTransaction(raw)
  tx.sign(signer)
  return broadcast(tx)
}

export async function broadcast(tx: ReturnType<TransactionBuilder['build']>) {
  const sent = await server.sendTransaction(tx)
  if (!['PENDING', 'DUPLICATE'].includes(sent.status))
    throw Error('Rejected: ' + (sent.errorResult?.toXDR('base64') ?? sent.status))
  for (let t = 0; t < 40; t++) {
    await delay(1200)
    const result = await server.getTransaction(sent.hash)
    if (result.status === 'SUCCESS') return result
    if (result.status === 'FAILED') throw Error('Testnet execution failed: ' + sent.hash)
  }
  throw Error('Check transaction before retrying: ' + sent.hash)
}

class BalanceMoved extends ReviewChanged {}
async function cosign(
  raw: Awaited<ReturnType<typeof build>>,
  { reviewer, request, proposal, debit }: Approval,
) {
  const sim = await server.simulateTransaction(raw)
  if (proposal.action === 'close' && Api.isSimulationError(sim) && /Contract, #3\b/.test(sim.error))
    throw new BalanceMoved('Balance changed before signing')
  if (!Api.isSimulationSuccess(sim) || !sim.result)
    throw Error(Api.isSimulationError(sim) ? sim.error : 'Missing contract simulation')
  const op = raw.operations[0]
  if (op.type !== 'invokeHostFunction') throw Error('Unexpected operation')
  checkAuthorization(sim.result.auth, op.func, reviewer, debit)
  const response = await request({
    ...proposal,
    auth: sim.result.auth.map((e) => e.toXDR('base64')),
  })
  if (response.reviewer !== reviewer || !response.signed) throw Error('Reviewer signature missing')
  const auth = response.signed.map((s) => xdr.SorobanAuthorizationEntry.fromXDR(s, 'base64'))
  checkAuthorization(auth, op.func, reviewer, debit)
  return assembleTransaction(raw, sim)
    .clearOperations()
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth }))
    .build()
}

// Only Friendbot-funded testnet accounts. Each payer opts into the pinned
// issuer, then receives exactly the requested USDC through a direct testnet path.
export async function fundDollars(
  operator: Keypair,
  accounts: Map<string, Keypair>,
  plan: Batch,
  extra: bigint,
) {
  const tx = new TransactionBuilder(await server.getAccount(operator.publicKey()), {
    fee: '1000',
    networkPassphrase: network,
  }).addOperation(Operation.changeTrust({ asset: dollar }))
  for (const [alias, k] of accounts) {
    const amount =
      plan.deposits.filter((d) => d.buyer === alias).reduce((n, d) => n + stroops(d.amount), 0n) +
      extra
    const destination = k.publicKey()
    if (k.canSign()) tx.addOperation(Operation.changeTrust({ source: destination, asset: dollar }))
    tx.addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: money(amount * 3n),
        destination,
        destAsset: dollar,
        destAmount: money(amount),
        path: [],
      }),
    )
  }
  const signed = tx.setTimeout(100).build()
  signed.sign(operator, ...[...accounts.values()].filter((k) => k.canSign()))
  return (await broadcast(signed)).txHash
}

export async function fundTreasury(treasury: string) {
  const funding = await fetch('https://friendbot.stellar.org/?addr=' + treasury, {
    signal: AbortSignal.timeout(45000),
  })
  if (!funding.ok) throw Error('Friendbot funding unavailable: ' + funding.status)
  for (let i = 0; i < 12; i++) {
    try {
      await server.getAccount(treasury)
      return
    } catch {
      await delay(1200)
    }
  }
  throw Error('Funded account not visible on testnet yet')
}

// A separate payer process can join after the shop has exited. Authenticate
// the previous close and reviewer before sending any disposable test asset.
export async function freshLate(
  close: string,
  wasm: Uint8Array,
  request: RequestReview,
  onDeposit: (id: string) => void,
) {
  const [prior, desk] = await Promise.all([recover(close, wasm), request({ action: 'identify' })])
  if (prior.wasmId !== currentBuild || prior.index.reviewer !== desk.reviewer)
    throw Error('Wrong reviewer or contract for this close')
  const faucet = Keypair.random(),
    sender = Keypair.random()
  await fundTreasury(faucet.publicKey())
  await submit(
    faucet,
    Operation.createAccount({ destination: sender.publicKey(), startingBalance: '100' }),
    true,
  )
  if (prior.book.asset === usdc)
    await fundDollars(
      faucet,
      new Map([['late', sender]]),
      { invoices: [], deposits: [] },
      stroops('2'),
    )
  return sendLate(
    sender,
    prior.book.asset,
    prior.journal.vault,
    prior.book.rows[0].id,
    close,
    wasm,
    request,
    onDeposit,
  )
}
const example: Batch = {
  invoices: defaults,
  deposits: [
    { buyer: 'demo', id: '4102', amount: '12' },
    { buyer: 'demo', id: '4101', amount: '12' },
    { buyer: 'demo', id: '4103', amount: '6' },
    { buyer: 'demo', id: '4103', amount: '12' },
    { buyer: 'demo', id: null, amount: '12' },
  ],
}
export type OpenSession = {
  vault: string
  upload: string
  deploy: string
  funding?: string
  reviewer: string
  treasury: string
  payer: string
}
export type DurableCheckout = {
  operator: Keypair
  open?: OpenSession
  checkpoint: Checkpoint
  ready: (open: OpenSession) => void
  closing: (tx: string) => void
}

export function runCheckout(
  wasm: Uint8Array,
  log: Report,
  request: RequestReview,
  orders: Invoice[],
  code: Currency,
  review: CheckoutReview,
  wallet?: TestWallet,
  session?: DurableCheckout,
) {
  if (!review?.review) throw Error('Checkout review required')
  return runDemo(
    wasm,
    log,
    request,
    seatBatch(orders),
    code,
    false,
    true,
    review,
    wallet,
    undefined,
    session,
  )
}

export async function runDemo(
  wasm: Uint8Array,
  log: Report,
  request: RequestReview,
  plan: Batch = example,
  code: Currency = 'XLM',
  isolate = false,
  discover = true,
  opened?: ((vault: string, treasury: string) => Promise<void>) | CheckoutReview,
  wallet?: TestWallet,
  resolveDeposits?: CheckoutReview['settle'],
  session?: DurableCheckout,
): Promise<Proof> {
  const guard = typeof opened === 'object' ? opened : undefined
  if (guard) {
    plan = seatBatch(plan.invoices)
    if (isolate || !discover) throw Error('Use a dedicated checkout till with discovery')
  }
  const settle = guard?.settle ?? resolveDeposits
  if (
    settle &&
    (!discover ||
      isolate ||
      !(await request({ action: 'identify' })).strict ||
      new Set(plan.deposits.map((d) => d.buyer)).size !== 1)
  )
    throw Error('One independently reviewed checkout required')
  const asset = contractFor(code)
  if (Buffer.from(hash(wasm)).toString('hex') !== currentBuild) throw Error('Unexpected Wasm')
  if (session && (!wallet || !guard || !settle || asset !== usdc))
    throw Error('Recovery needs a reviewed test USDC cart')
  const prior = session?.open
  const operator = session?.operator ?? Keypair.random()
  const treasury = operator.publicKey()
  const accounts = new Map(
    [...new Set(plan.deposits.map((d) => d.buyer))].map((alias) => [alias, Keypair.random()]),
  )
  if (wallet) {
    if (!guard) throw Error('External wallet requires a guarded checkout')
    accounts.set('workshop', Keypair.fromPublicKey(wallet.address))
  }
  const buyers = [...accounts.values()].map((k) => k.publicKey())
  const outsider = isolate ? Keypair.random() : undefined
  if (outsider) accounts.set('unexpected-test-sender', outsider)
  if (prior && (prior.treasury !== treasury || prior.payer !== buyers[0]))
    throw Error('Restored identities changed')
  const { reviewer } = await request({
    action: 'enroll',
    ...(prior
      ? {
          resume: {
            vault: prior.vault,
            index: { reviewer: prior.reviewer, upload: prior.upload, deploy: prior.deploy },
          },
        }
      : {}),
    policy: { treasury, asset, invoices: plan.invoices, buyers },
  })
  log(0, 'Reviewer enrolled ' + reviewer.slice(0, 6) + '…' + reviewer.slice(-5))
  const wasmHash = hash(wasm)
  async function provision() {
    log(1, 'Funding ' + (2 + accounts.size) + ' disposable accounts with test XLM')
    await fundTreasury(treasury)
    for (const buyer of [...accounts.values()].map((a) => a.publicKey()))
      await submit(
        operator,
        Operation.createAccount({ destination: buyer, startingBalance: '100' }),
        true,
      )
    // An opt-in reviewer profile may already have a funded account.
    const reviewerAccount = await server.getLedgerEntries(
      xdr.LedgerKey.account(
        new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(reviewer).xdrAccountId() }),
      ),
    )
    if (!reviewerAccount.entries.length)
      await submit(
        operator,
        Operation.createAccount({ destination: reviewer, startingBalance: '5' }),
        true,
      )
    let fundingTx: string | undefined
    if (asset === usdc) {
      log(2, 'Establishing trustlines and funding test USDC')
      if (wallet) {
        const trust = await build(wallet.address, Operation.changeTrust({ asset: dollar }))
        const signed = await signForBuyer(wallet, trust)
        log(2, 'Wallet signed test USDC trustline', Buffer.from(signed.hash()).toString('hex'))
        await broadcast(signed)
      }
      fundingTx = await fundDollars(operator, accounts, plan, guard || settle ? 0n : stroops('2'))
    }
    const reuse = await reusableCode(wasm, server)
    log(2, reuse ? 'Reusing verified contract code' : 'Uploading the Soroban contract', fundingTx)
    const upload = reuse
      ? { txHash: reuse }
      : await submit(operator, Operation.uploadContractWasm({ wasm }))
    log(3, 'Committing invoices before payment', upload.txHash)
    const deploy = await submit(
      operator,
      Operation.createCustomContract({
        address: new Address(treasury),
        wasmHash,
        constructorArgs: constructorArgs(treasury, reviewer, plan.invoices, asset),
      }),
    )
    const vault = String(scValToNative(deploy.returnValue!))
    return {
      vault,
      upload: upload.txHash,
      deploy: deploy.txHash,
      funding: fundingTx,
      treasury,
      reviewer,
      payer: buyers[0],
    }
  }
  const open = prior ?? (await provision())
  if (reviewer !== open.reviewer) throw Error('Restored reviewer changed')
  const { vault, funding: fundingTx } = open
  const upload = { txHash: open.upload },
    deploy = { txHash: open.deploy }
  session?.ready(open)
  if (typeof opened === 'function') await opened(vault, treasury)
  const journal: Journal = {
    asset,
    vault,
    treasury,
    batch: 0,
    invoices: plan.invoices,
    receipts: [],
  }
  const paymentsMs: number[] = []
  async function deposit(sender: Keypair, id: string | null, amount: string) {
    const payer = sender.publicKey()
    const to = id === null ? vault : destination(vault, id)
    const op = new Contract(asset).call('transfer', addr(payer), addr(to), i128(stroops(amount)))
    const start = performance.now()
    const r = await submit(sender, op)
    paymentsMs.push(Math.round(performance.now() - start))
    journal.receipts.push(receipt(r))
    const report = reconcile(journal)
    if (report.transfers.length !== journal.receipts.length)
      throw Error('Missing SAC transfer event')
    return r.txHash
  }
  const index: {
    upload: string
    deploy: string
    reviewer: string
    reserve?: string
    unexpected?: string[]
  } = { upload: upload.txHash, deploy: deploy.txHash, reviewer }
  let previous = deploy.txHash
  const labels = [
    'Paying INK-042 first, 12 XLM',
    'Same payer and amount, paying INK-041',
    'Splitting INK-043 across two transfers',
    'Completing the split with 12 XLM',
    'Sending 12 XLM with no invoice ID',
  ]
  let partialDigest: string | undefined
  if (guard) {
    const buyer = accounts.get('workshop')!
    const cart = checkout(plan.invoices, vault, treasury, asset, buyer.publicKey())
    const { watcher } = await import('./discovery.ts')
    const read = watcher(vault)
    log(4, 'Checking the deployed seat list', deploy.txHash)
    if (prior && session) {
      const till = await read()
      const confirmed = guard.atomic
        ? [
            ...session.checkpoint.confirmed,
            ...(session.checkpoint.pending ? [session.checkpoint.pending] : []),
          ]
        : resumePoint(cart, till, session.checkpoint)
      if (guard.atomic && confirmed.length) checkCartPayment(cart, till, confirmed[0])
      journal.receipts = confirmed.map((id) => till.journal.receipts.find((r) => r.tx === id)!)
      previous = confirmed.at(-1) ?? previous
      log(4, 'Restored ' + confirmed.length + ' payments from the original till', previous)
    }
    const paid = await paySeats(
      cart,
      {
        ...guard,
        read: async (sent) => {
          let state = await read()
          // Wait only for event indexing. Never repeat a payment.
          for (
            let attempt = 0;
            attempt < 4 && !state.closed && state.journal.receipts.length < sent.length;
            attempt++
          ) {
            await delay(1200)
            state = await read()
          }
          return state
        },
        prepare: async (op) => server.prepareTransaction(await build(buyer, op)),
        sign: wallet
          ? async (tx, i) => {
              const seat = cart.seats[i]
              tx = await signForBuyer(wallet, tx, { cart, index: guard.atomic ? 'cart' : i })
              log(
                4 + i,
                guard.atomic
                  ? 'Buyer signature verified for all seats'
                  : 'Buyer signature verified for route #' + seat.id,
                Buffer.from(tx.hash()).toString('hex'),
              )
              return tx
            }
          : undefined,
        send: async (tx, i) => {
          const seat = cart.seats[i]
          if (!wallet) tx.sign(buyer)
          const start = performance.now()
          log(
            4 + i,
            guard.atomic
              ? 'Sending cart for ' + cart.total + ' ' + code
              : 'Sending ' + seat.due + ' ' + code + ' to route #' + seat.id,
            Buffer.from(tx.hash()).toString('hex'),
          )
          const result = await broadcast(tx)
          paymentsMs.push(Math.round(performance.now() - start))
          journal.receipts.push(receipt(result))
          previous = result.txHash
          log(
            4 + i,
            guard.atomic
              ? 'All seat transfers confirmed in one transaction'
              : 'Payment confirmed for route #' + seat.id,
            previous,
          )
          return previous
        },
      },
      session?.checkpoint,
    )
    if (!guard.atomic && paid.length < cart.seats.length) {
      if (!(await request({ action: 'identify' })).strict)
        throw Error('Independent exception review required')
      partialDigest = reconcile(journal).digest
    }
  } else
    for (const [i, d] of plan.deposits.entries()) {
      log(
        4 + i,
        plan === example
          ? labels[i].replace('XLM', code)
          : d.buyer + ' sends ' + d.amount + ' ' + code + ' to ' + (d.id ?? 'the bare address'),
        previous,
      )
      previous = await deposit(accounts.get(d.buyer)!, d.id, d.amount)
    }
  let strayHash: string | undefined
  if (outsider) {
    const amount = stroops('1')
    const stray = await submit(
      outsider,
      new Contract(asset).call(
        'transfer',
        addr(outsider.publicKey()),
        addr(destination(vault, plan.invoices[0].id)),
        i128(amount),
      ),
    )
    strayHash = stray.txHash
    discover = true
    log(
      4 + plan.deposits.length,
      'Isolating 1 ' + code + ' from an unenrolled account',
      stray.txHash,
    )
  }
  const scanStart = performance.now()
  const sent = journal.receipts.map((r) => r.tx)
  async function refresh() {
    const { watcher, partition } = await import('./discovery.ts')
    const detected = await watcher(vault)()
    const split = partition(detected.journal, new Set(buyers))
    if (settle) {
      if (split.unexpected.length) throw Error('Reserved transfers require separate investigation')
      const cart = checkout(plan.invoices, vault, treasury, asset, buyers[0])
      if (guard?.atomic) checkCartPayment(cart, detected, sent[0])
      else if (guard) fundedProgress(cart, detected, sent)
      else if (
        reconcile(split.journal).digest !== reconcile({ ...journal, canceled: undefined }).digest
      )
        throw Error('Unexpected payment activity during deposit exercise')
      const next = reviewedJournal(cart, detected, await settle(cart))
      journal.receipts = next.receipts
      journal.canceled = next.canceled
    } else {
      if (reconcile(split.journal).digest !== reconcile(journal).digest)
        throw Error('Discovered transfers differ from sent payments')
      journal.receipts = split.journal.receipts
    }
    index.unexpected = split.unexpected
    index.reserve = split.reserve
    log(
      4 + plan.deposits.length,
      'Discovered ' +
        journal.receipts.length +
        ' payments and ' +
        split.unexpected.length +
        ' separate transfers',
    )
  }
  if (discover) await refresh()
  const discoveryMs = discover ? Math.round(performance.now() - scanStart) : 0
  const staleOp = staleCloseOp(journal, index)
  const step = plan.deposits.length + 4
  let stale = 'Skipped for a single confirmed deposit'
  if (staleOp) {
    log(step, 'Simulating the outdated close against the new balance', previous)
    const sim = await server.simulateTransaction(await build(operator, staleOp))
    if (!Api.isSimulationError(sim) || !/Contract, #3\b/.test(sim.error)) {
      throw Error(Api.isSimulationError(sim) ? sim.error : 'Stale close unexpectedly simulated')
    }
    stale = sim.error.split('\n')[0]
  }
  log(step + 1, 'Rebuilding invoices and deposits from Horizon')
  let report = reconcile(journal)
  if (
    guard &&
    !settle &&
    (partialDigest
      ? partialDigest !== report.digest
      : report.rows.some((r) => r.state !== 'Matched'))
  )
    throw Error('Incomplete checkout. Inspect the till before closing.')
  if (plan === example && (report.release !== stroops('42') || report.retained !== stroops('12')))
    throw Error('Check reconciliation')
  log(
    step + 2,
    'Co-signing ' +
      money(report.release) +
      ' ' +
      code +
      ' to the shop and ' +
      money(report.retained) +
      ' ' +
      code +
      ' in returns',
  )
  const closing = performance.now()
  const prepared = await prepareReviewedClose(
    async () =>
      cosign(await build(operator, closeOp(journal, index)), {
        request,
        reviewer,
        proposal: { action: 'close', journal, index },
      }),
    async () => {
      log(step + 2, 'Checking for changed payments or orders before signing.')
      await refresh()
      const revised = reconcile(journal)
      if (guard && !settle && revised.digest !== report.digest)
        throw Error('Checkout changed. Start a fresh review.')
      if (settle && revised.digest === report.digest)
        throw Error('Reviewer mismatch. Inspect the order and payment records.')
      report = revised
      log(
        step + 2,
        'New review required. Release ' +
          money(report.release) +
          ' and return ' +
          money(report.retained) +
          ' ' +
          code +
          '.',
      )
    },
  )
  prepared.sign(operator)
  session?.closing(Buffer.from(prepared.hash()).toString('hex'))
  const closed = await broadcast(prepared)
  if (String(scValToNative(closed.returnValue!)) !== String(report.release))
    throw Error('Payout mismatch')
  const settlementMs = Math.round(performance.now() - closing)
  log(step + 3, 'Close confirmed', closed.txHash)
  let reclaimed: string | undefined
  if (outsider) {
    const claim = await claimLate(outsider, closed.txHash, strayHash!, wasm, request)
    reclaimed = claim.refund
    log(step + 3, 'Unenrolled payer recovered the reserve', reclaimed)
  }
  let late: Proof['late']
  if (!guard && !settle) {
    const sender = accounts.values().next().value!
    const target = plan.invoices.at(-1)!.id
    log(step + 4, 'Shop offline. Sending 2 ' + code + ' to closed route ' + target)
    late = await sendLate(sender, asset, vault, target, closed.txHash, wasm, request, (tx) =>
      log(step + 5, 'Payer and reviewer request the return', tx),
    )
    log(step + 6, 'Late return confirmed. Duplicate claim rejected in simulation', late.refund)
  }
  return {
    late,
    timing: { paymentsMs, settlementMs, discoveryMs },
    journal,
    reviewer,
    returned: String(report.retained),
    funding: fundingTx,
    payer: buyers[0],
    buyers,
    upload: upload.txHash,
    wasm: Buffer.from(wasmHash).toString('hex'),
    deploy: deploy.txHash,
    stale,
    close: closed.txHash,
    digest: report.digest,
    remaining: index.reserve ?? '0',
    reserve: index.reserve,
    unexpected: index.unexpected,
    reclaimed,
  }
}

// The original treasury funds this return. A failed simulation is never a receipt.
export async function cancelSale(
  shop: Keypair,
  close: string,
  route: string,
  wasm: Uint8Array,
  request: RequestReview,
  prepared?: (hash: string) => Promise<void>,
) {
  const { op, debit, original } = await reviewCancellation(close, route, wasm)
  const desk = await request({ action: 'identify' })
  if (
    !desk.strict ||
    desk.reviewer !== original.index.reviewer ||
    shop.publicKey() !== original.journal.treasury
  )
    throw Error('Wrong merchant or reviewer')
  const tx = await cosign(await build(shop, op), {
    request,
    reviewer: desk.reviewer,
    debit,
    proposal: { action: 'cancel', close, route },
  })
  tx.sign(shop)
  await prepared?.(Buffer.from(tx.hash()).toString('hex'))
  return (await broadcast(tx)).txHash
}

export async function sendLate(
  sender: Keypair,
  asset: string,
  vault: string,
  route: string,
  close: string,
  wasm: Uint8Array,
  request: RequestReview,
  onDeposit: (tx: string) => void,
) {
  const payer = sender.publicKey()
  const payment = new Contract(asset).call(
    'transfer',
    addr(payer),
    addr(destination(vault, route)),
    i128(stroops('2')),
  )
  const deposit = (await submit(sender, payment)).txHash
  onDeposit(deposit)
  return claimLate(sender, close, deposit, wasm, request)
}
// The reviewer signs the exact invocation. The envelope still needs the
// original payer's transaction signature, which can be added in another wallet.
export async function prepareClaim(
  close: string,
  deposit: string,
  wasm: Uint8Array,
  request: RequestReview,
  payer?: string,
) {
  const { op, credit, result } = await reviewLate(close, deposit, wasm)
  const { reviewer } = await request({ action: 'identify' })
  if ((payer && payer !== credit.from) || reviewer !== result.index.reviewer)
    throw Error('Wrong payer or reviewer')
  const envelope = await cosign(await build(credit.from, op), {
    reviewer,
    request,
    proposal: { action: 'late', close, deposit },
  })
  return { envelope, op, credit, book: result.book }
}

export async function claimLate(
  sender: Keypair,
  close: string,
  deposit: string,
  wasm: Uint8Array,
  request: RequestReview,
) {
  const { envelope, op, credit } = await prepareClaim(
    close,
    deposit,
    wasm,
    request,
    sender.publicKey(),
  )
  envelope.sign(sender)
  const refund = await broadcast(envelope)
  if (scValToNative(refund.returnValue!) !== credit.amount) throw Error('Late refund mismatch')
  const sim = await server.simulateTransaction(await build(sender, op))
  if (!Api.isSimulationError(sim) || !/Contract, #5\b/.test(sim.error))
    throw Error('Duplicate protection not confirmed')
  return {
    deposit,
    refund: refund.txHash,
    payer: credit.from,
    amount: money(credit.amount),
    replay: sim.error.split('\n')[0],
  }
}
