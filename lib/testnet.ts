import {
  Asset,
  Address,
  authorizeEntry,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  scValToNative,
  hash,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { Api, Server, assembleTransaction } from '@stellar/stellar-sdk/rpc'
import { Buffer } from 'buffer'
import {
  network,
  money,
  xlm,
  reconcile,
  stroops,
  destination,
  type Journal,
  type Receipt,
  type Invoice,
} from './book.ts'

import { addr, i128, closeOp, constructorArgs, checkAuthorization } from './protocol.ts'
import { review } from './verify.ts'
import { contractFor, dollar, usdc, type Currency } from './assets.ts'
import type { Batch } from './scenario.ts'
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

async function build(signer: Keypair, op: xdr.Operation) {
  const src = await server.getAccount(signer.publicKey())
  return new TransactionBuilder(src, { fee: '1000', networkPassphrase: network })
    .addOperation(op)
    .setTimeout(100)
    .build()
}

async function submit(signer: Keypair, op: xdr.Operation, classic = false, reviewer?: Keypair) {
  const raw = await build(signer, op)
  const tx = classic
    ? raw
    : reviewer
      ? await cosign(raw, reviewer)
      : await server.prepareTransaction(raw)
  tx.sign(signer)
  return broadcast(tx)
}

async function broadcast(tx: ReturnType<TransactionBuilder['build']>) {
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

async function cosign(raw: Awaited<ReturnType<typeof build>>, reviewer: Keypair) {
  const sim = await server.simulateTransaction(raw)
  if (!Api.isSimulationSuccess(sim) || !sim.result)
    throw Error(Api.isSimulationError(sim) ? sim.error : 'Missing close simulation')
  const op = raw.operations[0]
  if (op.type !== 'invokeHostFunction') throw Error('Unexpected operation')
  checkAuthorization(sim.result.auth, op.func, reviewer.publicKey())
  const auth = await Promise.all(
    sim.result.auth.map((entry) =>
      authorizeEntry(entry, reviewer, sim.latestLedger + 100, network),
    ),
  )
  return assembleTransaction(raw, sim)
    .clearOperations()
    .addOperation(Operation.invokeHostFunction({ func: op.func, auth }))
    .build()
}

// Only Friendbot-funded testnet accounts. Each payer opts into the pinned
// issuer, then receives exactly the requested USDC through a direct testnet path.
async function fundDollars(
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
    tx.addOperation(Operation.changeTrust({ source: destination, asset: dollar })).addOperation(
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
  signed.sign(operator, ...accounts.values())
  return (await broadcast(signed)).txHash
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
export async function runDemo(
  wasm: Uint8Array,
  log: Report,
  plan: Batch = example,
  code: Currency = 'XLM',
): Promise<Proof> {
  const asset = contractFor(code)
  const operator = Keypair.random(),
    checker = Keypair.random()
  const treasury = operator.publicKey()
  const accounts = new Map(
    [...new Set(plan.deposits.map((d) => d.buyer))].map((alias) => [alias, Keypair.random()]),
  )
  const buyers = [...accounts.values()].map((k) => k.publicKey())
  log(1, 'Funding ' + (2 + buyers.length) + ' disposable accounts with test XLM')
  const funding = await fetch('https://friendbot.stellar.org/?addr=' + treasury, {
    signal: AbortSignal.timeout(45000),
  })
  if (!funding.ok) throw Error('Friendbot funding unavailable: ' + funding.status)
  for (let i = 0; i < 12; i++) {
    try {
      await server.getAccount(treasury)
      break
    } catch {
      await delay(1200)
    }
  }
  for (const buyer of buyers)
    await submit(
      operator,
      Operation.createAccount({ destination: buyer, startingBalance: '100' }),
      true,
    )
  const reviewer = checker.publicKey()
  await submit(
    operator,
    Operation.createAccount({ destination: reviewer, startingBalance: '5' }),
    true,
  )
  let fundingTx: string | undefined
  if (asset === usdc) {
    log(2, 'Establishing trustlines and funding test USDC')
    fundingTx = await fundDollars(operator, accounts, plan, stroops('2'))
  }
  log(2, 'Uploading the Soroban contract', fundingTx)
  const upload = await submit(operator, Operation.uploadContractWasm({ wasm }))
  const wasmHash = hash(wasm)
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
  const journal: Journal = {
    asset,
    vault,
    treasury,
    batch: 0,
    invoices: plan.invoices,
    receipts: [],
  }
  async function deposit(sender: Keypair, id: string | null, amount: string) {
    const payer = sender.publicKey()
    const to = id === null ? vault : destination(vault, id)
    const op = new Contract(asset).call('transfer', addr(payer), addr(to), i128(stroops(amount)))
    const r = await submit(sender, op)
    journal.receipts.push(receipt(r))
    const report = reconcile(journal)
    if (report.transfers.length !== journal.receipts.length)
      throw Error('Missing SAC transfer event')
    return r.txHash
  }
  const index = { upload: upload.txHash, deploy: deploy.txHash, reviewer }
  let previous = deploy.txHash
  const labels = [
    'Paying INK-042 first, 12 XLM',
    'Same payer and amount, paying INK-041',
    'Splitting INK-043 across two transfers',
    'Completing the split with 12 XLM',
    'Sending 12 XLM with no invoice ID',
  ]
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
  const staleOp = closeOp({ ...journal, receipts: journal.receipts.slice(0, -1) }, index)
  const step = plan.deposits.length + 4
  log(step, 'Simulating the outdated close against the new balance', previous)
  const sim = await server.simulateTransaction(await build(operator, staleOp))
  if (!Api.isSimulationError(sim) || !/Contract, #3\b/.test(sim.error)) {
    throw Error(Api.isSimulationError(sim) ? sim.error : 'Stale close unexpectedly simulated')
  }
  const stale = sim.error.split('\n')[0]
  log(step + 1, 'Rebuilding invoices and deposits from Horizon')
  const report = reconcile(journal)
  if (plan === example && (report.release !== stroops('42') || report.retained !== stroops('12')))
    throw Error('Check reconciliation')
  const approved = await review(journal, index, wasm, new Set(buyers))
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
  const closed = await submit(operator, approved, false, checker)
  if (String(scValToNative(closed.returnValue!)) !== String(report.release))
    throw Error('Payout mismatch')
  log(step + 3, 'Close confirmed', closed.txHash)
  return {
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
    remaining: '0',
  }
}
