import {
  Address,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  hash,
  type xdr,
} from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import { Buffer } from 'buffer'
import {
  network,
  xlm,
  reconcile,
  stroops,
  destination,
  type Journal,
  type Receipt,
  type Invoice,
} from './book.ts'

const server = new Server('https://soroban-testnet.stellar.org', { timeout: 30000 })
const addr = (s: string) => new Address(s).toScVal()
const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' })
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export type Proof = {
  journal: Journal
  upload: string
  wasm: string
  deploy: string
  close: string
  digest: string
  remaining: string
  stale: string
  payer: string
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

async function submit(signer: Keypair, op: xdr.Operation, classic = false) {
  const raw = await build(signer, op)
  const tx = classic ? raw : await server.prepareTransaction(raw)
  tx.sign(signer)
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

export function closeOp(j: Journal) {
  const r = reconcile(j)
  return new Contract(j.vault).call(
    'close',
    nativeToScVal(j.batch, { type: 'u32' }),
    i128(r.total),
    i128(r.release),
    nativeToScVal(Buffer.from(r.digest, 'hex'), { type: 'bytes' }),
  )
}

export async function runDemo(wasm: Uint8Array, log: Report): Promise<Proof> {
  const operator = Keypair.random(),
    sender = Keypair.random()
  const treasury = operator.publicKey(),
    payer = sender.publicKey()
  log(1, 'Funding two disposable accounts with test XLM')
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
  await submit(
    operator,
    Operation.createAccount({ destination: payer, startingBalance: '100' }),
    true,
  )
  log(2, 'Uploading the Soroban contract')
  const upload = await submit(operator, Operation.uploadContractWasm({ wasm }))
  const wasmHash = hash(wasm)
  log(3, 'Opening a fresh till', upload.txHash)
  const deploy = await submit(
    operator,
    Operation.createCustomContract({
      address: new Address(treasury),
      wasmHash,
      constructorArgs: [addr(xlm), addr(treasury)],
    }),
  )
  const vault = String(scValToNative(deploy.returnValue!))
  const journal: Journal = { vault, treasury, batch: 0, invoices: defaults, receipts: [] }
  async function deposit(id: string | null, amount: string) {
    const to = id === null ? vault : destination(vault, id)
    const op = new Contract(xlm).call('transfer', addr(payer), addr(to), i128(stroops(amount)))
    const r = await submit(sender, op)
    journal.receipts.push(receipt(r))
    const report = reconcile(journal)
    if (report.transfers.length !== journal.receipts.length)
      throw Error('Missing SAC transfer event')
    return r.txHash
  }
  log(4, 'Paying INK-042 first, 12 XLM', deploy.txHash)
  const a = await deposit('4102', '12')
  log(5, 'Same payer and amount, paying INK-041', a)
  const b = await deposit('4101', '12')
  log(6, 'Splitting INK-043 across two transfers', b)
  const c = await deposit('4103', '6')
  log(7, 'Completing the split with 12 XLM', c)
  const d = await deposit('4103', '12')
  const staleOp = closeOp(journal)
  log(8, 'Sending 12 XLM with no invoice ID', d)
  const e = await deposit(null, '12')
  log(9, 'Simulating the outdated close against the new balance', e)
  const sim = await server.simulateTransaction(await build(operator, staleOp))
  if (!Api.isSimulationError(sim) || !/Contract, #3\b/.test(sim.error)) {
    throw Error(Api.isSimulationError(sim) ? sim.error : 'Stale close unexpectedly simulated')
  }
  const stale = sim.error.split('\n')[0]
  log(10, 'Closing 42 XLM and leaving 12 in review')
  const report = reconcile(journal)
  if (report.release !== stroops('42') || report.retained !== stroops('12'))
    throw Error('Check reconciliation')
  const closed = await submit(operator, closeOp(journal))
  const remaining = String(scValToNative(closed.returnValue!))
  if (remaining !== String(report.retained)) throw Error('Close balance mismatch')
  log(11, 'Settlement confirmed', closed.txHash)
  return {
    journal,
    payer,
    upload: upload.txHash,
    wasm: Buffer.from(wasmHash).toString('hex'),
    deploy: deploy.txHash,
    stale,
    close: closed.txHash,
    digest: report.digest,
    remaining,
  }
}
