import {
  Address,
  Contract,
  StrKey,
  Transaction,
  hash,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk/base'
import {
  network,
  xlm,
  reconcile,
  credits,
  destination,
  stroops,
  money,
  type Receipt,
  type Journal,
} from './book.ts'
import {
  addr,
  hex,
  i128,
  invocation,
  constructorArgs,
  closeOp,
  checkAuthorization,
  type Index,
} from './protocol.ts'
import { currency, matchesAsset, type AssetFields } from './assets.ts'
import type { Proof } from './testnet.ts'

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw Error('Verification failed: ' + what)
}
export type Read = (id: string, suffix?: string) => Promise<any>
export const horizon: Read = async (id, suffix = '') => {
  check(/^[a-f0-9]{64}$/.test(id), 'transaction ID')
  const r = await fetch('https://horizon-testnet.stellar.org/transactions/' + id + suffix, {
    signal: AbortSignal.timeout(20000),
  })
  if (!r.ok) throw Error('Horizon ' + r.status + ' for ' + id.slice(0, 8))
  return r.json()
}

async function record(id: string, read: Read) {
  const doc = await read(id)
  check(doc.successful === true && doc.hash === id && Number.isSafeInteger(doc.ledger), 'inclusion')
  const tx = new Transaction(doc.envelope_xdr, network)
  check(hex(tx.hash()) === id && tx.operations.length === 1, 'transaction hash')
  const op = tx.operations[0]
  check(op.type === 'invokeHostFunction' && !op.source, 'single invocation')
  const receipt: Receipt = { tx: id, ledger: doc.ledger, events: [], envelope: doc.envelope_xdr }
  return {
    source: tx.source,
    fn: op.func,
    auth: op.auth ?? [],
    at: BigInt(doc.paging_token),
    receipt,
  }
}

function same(a: xdr.HostFunction, b: xdr.Operation) {
  check(a.toXDR('base64') === invocation(b).toXDR('base64'), 'reported transfers or invoice digest')
}

// Rebuild from transaction identifiers. Never accept the proposer’s event data
// as evidence that a deposit happened or an invoice existed before payment.
async function reconstruct(
  vault: string,
  upload: string,
  deploy: string,
  ids: string[],
  wasm: Uint8Array,
  read: Read,
  before?: bigint,
) {
  check(
    ids.length > 0 && ids.length <= 20 && new Set(ids).size === ids.length,
    'deposit count or duplicates',
  )
  const [up, de] = await Promise.all([record(upload, read), record(deploy, read)])
  const wasmId = hex(hash(wasm))
  check(
    up.fn.type === 'hostFunctionTypeUploadContractWasm' && hex(hash(up.fn.wasm)) === wasmId,
    'uploaded Wasm',
  )
  check(de.fn.type === 'hostFunctionTypeCreateContractV2' && up.at < de.at, 'deployment order')
  const { contractIdPreimage, executable, constructorArgs: args } = de.fn.value
  const key = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({ networkId: hash(network), contractIdPreimage }),
  )
  check(StrKey.encodeContract(hash(key.toXDR())) === vault, 'derived till')
  check(
    executable.type === 'contractExecutableWasm' && executable.wasmHash.toString() === wasmId,
    'contract code',
  )
  const asset = Address.fromScVal(args[0]).toString()
  currency(asset)
  const treasury = de.source
  const reviewer = Address.fromScVal(args[2]).toString()
  check(
    up.source === treasury && StrKey.isValidEd25519PublicKey(reviewer) && reviewer !== treasury,
    'signer roles',
  )
  const orders = scValToNative(args[3]) as [bigint, bigint, string][]
  const invoices = orders.map(([id, due, ref]) => ({ id: String(id), due: money(due), ref }))
  check(
    JSON.stringify(args.map((a) => a.toXDR('base64'))) ===
      JSON.stringify(
        constructorArgs(treasury, reviewer, invoices, asset).map((a) => a.toXDR('base64')),
      ),
    'invoice manifest',
  )
  const receipts: Receipt[] = []
  for (let i = 0; i < ids.length; i += 5) {
    const records = await Promise.all(ids.slice(i, i + 5).map((id) => record(id, read)))
    for (const p of records) {
      check(p.at > de.at && (before === undefined || p.at < before), 'deposit outside window')
      const cs = credits(vault, p.receipt, asset)
      check(
        cs.length === 1 && cs[0].from === p.source && StrKey.isValidEd25519PublicKey(p.source),
        'direct payment',
      )
      const c = cs[0]
      const to = c.id === null ? vault : destination(vault, c.id)
      same(p.fn, new Contract(asset).call('transfer', addr(c.from), addr(to), i128(c.amount)))
      receipts.push(p.receipt)
    }
  }
  const journal: Journal = { asset, vault, treasury, batch: 0, invoices, receipts }
  const index = { deploy, upload, reviewer }
  return { journal, index, book: reconcile(journal), wasmId }
}

// The demo has explicitly opted-in, disposable payer addresses. A G account
// by itself does not imply that sending to it would credit the right person.
export async function review(
  j: Journal,
  index: Index,
  wasm: Uint8Array,
  buyers: Set<string>,
  read = horizon,
) {
  const rebuilt = await reconstruct(
    j.vault,
    index.upload,
    index.deploy,
    j.receipts.map((r) => r.tx),
    wasm,
    read,
  )
  check(
    index.reviewer === rebuilt.index.reviewer && j.treasury === rebuilt.journal.treasury,
    'reviewer or treasury',
  )
  check(
    rebuilt.book.transfers.every((c) => buyers.has(c.from)),
    'unapproved payment source',
  )
  const op = closeOp(rebuilt.journal, rebuilt.index)
  same(invocation(op), closeOp(j, index))
  return op
}

type Effect = AssetFields & {
  account: string
  type: string
  amount: string
  contract?: string
}
export function checkPayouts(j: Journal, records: Effect[]) {
  const r = reconcile(j)
  const keep = new Set(r.rows.filter((row) => row.state === 'Matched').map((row) => row.id))
  const due = new Map<string, bigint>()
  if (r.release > 0n) due.set(j.treasury, r.release)
  for (const c of r.transfers) {
    if (c.id === null || !keep.has(c.id)) due.set(c.from, (due.get(c.from) ?? 0n) + c.amount)
  }
  let debited = 0n
  for (const e of records) {
    check(matchesAsset(r.asset, e), 'asset or issuer')
    const n = stroops(e.amount)
    if (e.type === 'contract_debited' && e.contract === j.vault) debited += n
    else if (e.type === 'account_credited' && due.has(e.account))
      due.set(e.account, due.get(e.account)! - n)
    else throw Error('Unexpected payout effect')
  }
  check(
    debited === r.total && [...due.values()].every((v) => v === 0n),
    'treasury credit or customer returns',
  )
}

// The only user input needed to recover a close is its transaction hash.
// The application supplies its own known Wasm and the fixed testnet network.
export async function recover(id: string, wasm: Uint8Array, read = horizon) {
  check(/^[a-f0-9]{64}$/.test(id), 'close hash')
  const closed = await record(id, read)
  check(
    closed.fn.type === 'hostFunctionTypeInvokeContract' &&
      closed.fn.value.functionName.toString() === 'close',
    'close invocation',
  )
  const { contractAddress, args } = closed.fn.value
  const vault = Address.fromScAddress(contractAddress).toString()
  const [up, de, rows] = args.map((v) => scValToNative(v))
  check(Array.isArray(rows) && rows.length <= 20, 'close rows')
  const result = await reconstruct(
    vault,
    hex(up),
    hex(de),
    rows.map((row) => hex(row[0])),
    wasm,
    read,
    closed.at,
  )
  const { journal, index } = result
  check(closed.source === journal.treasury, 'treasury source')
  same(closed.fn, closeOp(journal, index))
  checkAuthorization(closed.auth, closed.fn, index.reviewer)
  const effects = await read(id, '/effects?limit=100')
  checkPayouts(journal, effects._embedded.records)
  return result
}

export async function verify(p: Proof, wasm: Uint8Array, read = horizon) {
  const r = reconcile(p.journal)
  check(
    p.digest === r.digest && p.remaining === '0' && p.returned === String(r.retained),
    'journal digest or balance',
  )
  check(hex(hash(wasm)) === p.wasm, 'local Wasm')
  const recovered = await recover(p.close, wasm, read)
  const { index, book } = recovered
  check(
    index.reviewer === p.reviewer &&
      index.deploy === p.deploy &&
      index.upload === p.upload &&
      p.journal.receipts.length === book.transfers.length &&
      book.digest === r.digest &&
      book.transfers.every((c) => (p.buyers ?? [p.payer]).includes(c.from)),
    'saved journal differs from the ledger',
  )
  return book
}
