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
  cancelOp,
  lateOp,
  checkAuthorization,
  type Index,
} from './protocol.ts'
import { currency, matchesAsset, type AssetFields } from './assets.ts'
import type { Proof } from './testnet.ts'

import { checkout, checkEnvelope } from './checkout.ts'
import { signedBy } from './wallet.ts'
export const sharedUpload = '6ed2921b5394e81cf21ccc6c68f3e32d403f1fe58e1324441ea20999f3a6f066'
export async function verifySharedUpload(read: Read) {
  const up = await record(sharedUpload, read)
  check(
    up.fn.type === 'hostFunctionTypeUploadContractWasm' && hex(hash(up.fn.wasm)) === currentBuild,
    'shared contract upload',
  )
}
export const currentBuild = '7227996822269e305483f5a6db0a6fc7adb862f84306ff63e78a5ca1787ae2c5'
export const v6 = '5fe19be53eb9501b4342be4096b330f82a1ce7a924c5f54994fcdb0d6ffe7a6f'
export const v5 = 'dc06fd96c4e203915ef97b9a8486e29ccf96207eec4a5aa1418aa0ae56ad5120'
export const v4 = '8eb977cfb7994137b2af5eb810457137940db96ea1666193fdcb33758496a0d8'
export const v3 = '58ac8231f45798f5dda3a28b5970c1453e529e7ee7d14acd63b2e28cf10ffed0'
const priorBuild = 'd7133ce693143002a060972d23421b59f1624ac252d7d142eeee35e284b81ade'

// Only historical settlement inspection can use the earlier close-only release.
function knownBuild(wasm: Uint8Array, id: string, history: boolean) {
  const local = hex(hash(wasm))
  return (
    (local === currentBuild && id === currentBuild) ||
    (id === v6 && (local === currentBuild || local === v6)) ||
    (id === v5 && (local === currentBuild || local === v5)) ||
    (id === v4 && (local === currentBuild || local === v4)) ||
    (id === v3 && (local === currentBuild || local === v3)) ||
    (history && id === priorBuild && (local === currentBuild || local === priorBuild))
  )
}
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
  canceled?: string[],
) {
  check(
    ids.length > 0 && ids.length <= 20 && new Set(ids).size === ids.length,
    'deposit count or duplicates',
  )
  const [up, de] = await Promise.all([record(upload, read), record(deploy, read)])
  check(up.fn.type === 'hostFunctionTypeUploadContractWasm', 'uploaded Wasm')
  const wasmId = hex(hash(up.fn.wasm))
  check(knownBuild(wasm, wasmId, before !== undefined), 'uploaded Wasm')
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
    (up.source === treasury || (wasmId === currentBuild && upload === sharedUpload)) &&
      StrKey.isValidEd25519PublicKey(reviewer) &&
      reviewer !== treasury,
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
      if (cs.length > 1) {
        check(wasmId === currentBuild && cs.length === invoices.length, 'atomic checkout build')
        const cart = checkout(invoices, vault, treasury, asset, p.source)
        const raw = p.receipt.envelope!
        const unsigned = new Transaction(raw, network)
        unsigned.signatures.length = 0
        checkEnvelope(cart, 'cart', signedBy(unsigned, raw, p.source))
        receipts.push(p.receipt)
        continue
      }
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
  if (canceled !== undefined) {
    check([currentBuild, v6, v5].includes(wasmId), 'adjusted settlement on old contract')
    journal.canceled = canceled
  }
  const index = { deploy, upload, reviewer }
  return { journal, index, book: reconcile(journal), wasmId, deployedAt: de.at }
}

// The demo has explicitly opted-in, disposable payer addresses. A G account
// by itself does not imply that sending to it would credit the right person.
export async function review(
  j: Journal,
  index: Index,
  wasm: Uint8Array,
  buyers: Set<string>,
  read = horizon,
  signing = false,
) {
  const rebuilt = await reconstruct(
    j.vault,
    index.upload,
    index.deploy,
    j.receipts.map((r) => r.tx),
    wasm,
    read,
    undefined,
    j.canceled,
  )
  check(
    index.reviewer === rebuilt.index.reviewer && j.treasury === rebuilt.journal.treasury,
    'reviewer or treasury',
  )
  check(
    rebuilt.book.transfers.every((c) => buyers.has(c.from)),
    'unapproved payment source',
  )
  if (signing) check(rebuilt.wasmId === currentBuild, 'outdated signing contract')
  const reserve = await checkReserve(rebuilt, index.unexpected ?? [], buyers, read)
  check(reserve === BigInt(index.reserve ?? 0), 'unsubstantiated reserve')
  const op = closeOp(rebuilt.journal, { ...rebuilt.index, reserve: String(reserve) })
  same(invocation(op), closeOp(j, index))
  return op
}

// Check every excluded credit independently and never park an enrolled payment.
async function checkReserve(
  result: Awaited<ReturnType<typeof reconstruct>>,
  ids: string[],
  buyers: Set<string>,
  read: Read,
  before?: bigint,
) {
  const { journal, book, index, deployedAt } = result
  if (!ids.length) return 0n
  check(
    [v4, v5, v6, currentBuild].includes(result.wasmId) && new Set(ids).size === ids.length,
    'duplicate reserve or wrong build',
  )
  const used = new Set(journal.receipts.map((r) => r.tx))
  let amount = 0n
  for (let i = 0; i < ids.length; i += 5) {
    const rows = await Promise.all(ids.slice(i, i + 5).map((id) => record(id, read)))
    for (const p of rows) {
      const cs = credits(journal.vault, p.receipt, book.asset)
      check(
        !used.has(p.receipt.tx) &&
          p.at > deployedAt &&
          (!before || p.at < before) &&
          cs.length === 1 &&
          cs[0].from === p.source &&
          !buyers.has(p.source) &&
          p.source !== journal.treasury &&
          p.source !== index.reviewer &&
          StrKey.isValidEd25519PublicKey(p.source),
        'ineligible reserve deposit',
      )
      const c = cs[0]
      same(
        p.fn,
        new Contract(book.asset).call(
          'transfer',
          addr(c.from),
          addr(c.id === null ? journal.vault : destination(journal.vault, c.id)),
          i128(c.amount),
        ),
      )
      amount += c.amount
    }
  }
  return amount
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
  if (j.canceled !== undefined && r.retained) {
    const payer = r.transfers[0].from
    check(payer !== j.treasury, 'invalid refund payer')
    due.set(payer, r.retained)
  } else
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
      ['close', 'segregate', 'adjust'].includes(closed.fn.value.functionName.toString()),
    'close invocation',
  )
  const { contractAddress, args } = closed.fn.value
  const vault = Address.fromScAddress(contractAddress).toString()
  const [up, de, rows, , extra] = args.map((v) => scValToNative(v))
  const adjusted = closed.fn.value.functionName.toString() === 'adjust'
  if (adjusted) check(Array.isArray(extra) && extra.length <= 20, 'canceled routes')
  check(Array.isArray(rows) && rows.length <= 20, 'close rows')
  const result = await reconstruct(
    vault,
    hex(up),
    hex(de),
    [...new Set(rows.map((row) => hex(row[0])))],
    wasm,
    read,
    closed.at,
    adjusted ? extra.map(String) : undefined,
  )
  const { journal, index } = result
  check(closed.source === journal.treasury, 'treasury source')
  const reserve = !adjusted && args.length === 5 ? BigInt(scValToNative(args[4])) : 0n
  if (reserve) check([v4, v5, v6, currentBuild].includes(result.wasmId) && reserve > 0n, 'reserve')
  same(closed.fn, closeOp(journal, { ...index, reserve: String(reserve) }))
  checkAuthorization(closed.auth, closed.fn, index.reviewer)
  const effects = await read(id, '/effects?limit=100')
  checkPayouts(journal, effects._embedded.records)
  return { ...result, reserve, close: id, closedAt: closed.at }
}

export async function reviewLate(close: string, deposit: string, wasm: Uint8Array, read = horizon) {
  const [result, p] = await Promise.all([recover(close, wasm, read), record(deposit, read)])
  const { journal, index, book, wasmId, closedAt } = result
  check([currentBuild, v6, v5, v4, v3].includes(wasmId), 'this till predates late recovery')
  const held = p.at < closedAt
  if (held)
    check(
      result.reserve > 0n &&
        p.at > result.deployedAt &&
        !journal.receipts.some((r) => r.tx === deposit),
      'deposit must follow close or be reserved',
    )
  else check(p.at > closedAt, 'deposit must follow close')
  const cs = credits(journal.vault, p.receipt, book.asset)
  const c = cs[0]
  check(
    cs.length === 1 &&
      c.from === p.source &&
      StrKey.isValidEd25519PublicKey(p.source) &&
      p.source !== journal.treasury &&
      p.source !== index.reviewer,
    'late payer or till',
  )
  const to = c.id === null ? journal.vault : destination(journal.vault, c.id)
  same(p.fn, new Contract(book.asset).call('transfer', addr(c.from), addr(to), i128(c.amount)))
  if (held) check(c.amount <= result.reserve, 'reserve exceeded')
  const op = lateOp(journal.vault, close, deposit, c.from, c.amount, book.digest, held)
  return { result, credit: c, op, at: p.at, held }
}

export type LateReceipt = {
  held?: boolean
  deposit: string
  refund: string
  payer: string
  amount: string
  route: string | null
}
export type Cancellation = { route: string; refund: string; payer: string; amount: string }
type Recovery = Awaited<ReturnType<typeof recover>> & {
  late?: LateReceipt
  cancellation?: Cancellation
}

export function cancellationPlan(journal: Journal, close: string, route: string) {
  const book = reconcile(journal)
  const row = book.rows.find((r) => r.id === route)
  check(
    row && row.state === 'Matched' && new Set(row.entries.map((c) => c.from)).size === 1,
    'expected a settled route with one payer',
  )
  const payer = row.entries[0].from
  const op = cancelOp(journal.vault, close, route, book.digest)
  const debit = new Contract(book.asset).call(
    'transfer',
    addr(journal.treasury),
    addr(payer),
    i128(row.applied),
  )
  return { op, debit, payer, row, amount: money(row.applied) }
}

export async function reviewCancellation(
  close: string,
  route: string,
  wasm: Uint8Array,
  read: Read = horizon,
) {
  const original = await recover(close, wasm, read)
  check([currentBuild, v6].includes(original.wasmId), 'this till predates merchant refunds')
  return { ...cancellationPlan(original.journal, close, route), original }
}
export function checkCancellationEffects(
  j: Journal,
  close: string,
  route: string,
  effects: Effect[],
) {
  const { payer, row } = cancellationPlan(j, close, route)
  check(
    effects.length === 2 &&
      effects.every((e) => matchesAsset(j.asset ?? xlm, e) && stroops(e.amount) === row.applied) &&
      effects.some((e) => e.type === 'account_debited' && e.account === j.treasury) &&
      effects.some((e) => e.type === 'account_credited' && e.account === payer),
    'merchant debit or original payer',
  )
}

// A late receipt links to the original close. A close alone makes no claims
// about subsequent activity at the same address.
export async function recoverAny(id: string, wasm: Uint8Array, read = horizon): Promise<Recovery> {
  const doc = await read(id)
  const cached: Read = async (h, s) => (h === id && !s ? doc : read(h, s))
  const r = await record(id, cached)
  if (
    r.fn.type === 'hostFunctionTypeInvokeContract' &&
    r.fn.value.functionName.toString() === 'cancel'
  ) {
    const args = r.fn.value.args.map((v) => scValToNative(v))
    const close = hex(args[0]),
      route = String(args[1])
    const { op, debit, payer, amount, original } = await reviewCancellation(
      close,
      route,
      wasm,
      read,
    )
    check(
      r.at > original.closedAt && r.source === original.journal.treasury,
      'refund order or treasury',
    )
    same(r.fn, op)
    checkAuthorization(r.auth, r.fn, original.index.reviewer, debit)
    checkCancellationEffects(
      original.journal,
      close,
      route,
      (await read(id, '/effects?limit=100'))._embedded.records,
    )
    return { ...original, cancellation: { route, refund: id, payer, amount } }
  }
  if (
    r.fn.type !== 'hostFunctionTypeInvokeContract' ||
    !['late', 'reclaim'].includes(r.fn.value.functionName.toString())
  )
    return recover(id, wasm, cached)
  const [close, deposit] = r.fn.value.args.slice(0, 2).map((v) => hex(scValToNative(v)))
  const { result, op, credit: c, at, held } = await reviewLate(close, deposit, wasm, read)
  check(r.at > at && r.source === c.from, 'refund order or payer')
  same(r.fn, op)
  checkAuthorization(r.auth, r.fn, result.index.reviewer)
  const effects: Effect[] = (await read(id, '/effects?limit=100'))._embedded.records
  check(
    effects.length === 2 &&
      effects.every((e) => matchesAsset(result.book.asset, e) && stroops(e.amount) === c.amount) &&
      effects.some((e) => e.type === 'contract_debited' && e.contract === result.journal.vault) &&
      effects.some((e) => e.type === 'account_credited' && e.account === c.from),
    'late payout or issuer',
  )
  return {
    ...result,
    late: { held, deposit, refund: id, payer: c.from, amount: money(c.amount), route: c.id },
  }
}

export async function verify(p: Proof, wasm: Uint8Array, read = horizon) {
  const r = reconcile(p.journal)
  check(
    p.digest === r.digest &&
      p.remaining === (p.reserve ?? '0') &&
      p.returned === String(r.retained),
    'journal digest or balance',
  )
  check(knownBuild(wasm, p.wasm, true), 'local Wasm')
  const recovered = await recoverAny(p.late?.refund ?? p.close, wasm, read)
  check(recovered.close === p.close && recovered.wasmId === p.wasm, 'close or build')
  if (p.late)
    check(
      recovered.late?.held === false &&
        recovered.late.deposit === p.late.deposit &&
        recovered.late.payer === p.late.payer &&
        recovered.late.amount === p.late.amount,
      'late receipt',
    )
  check(String(recovered.reserve) === p.remaining, 'reserve balance')
  // A run exports the distinct senders in the closed book. Earlier single-buyer
  // exports stored only payer. A later claimant can be an entirely new sender.
  const buyers = p.buyers ?? [p.payer]
  const senders = new Set(recovered.book.transfers.map((c) => c.from))
  check(
    Array.isArray(buyers) &&
      buyers[0] === p.payer &&
      buyers.length === senders.size &&
      new Set(buyers).size === buyers.length &&
      buyers.every((buyer) => senders.has(buyer)),
    'buyer list differs from the closed book',
  )
  const reserved = await checkReserve(
    recovered,
    p.unexpected ?? [],
    senders,
    read,
    recovered.closedAt,
  )
  check(reserved === recovered.reserve, 'reserve records')
  if (p.reclaimed) {
    const claim = await recoverAny(p.reclaimed, wasm, read)
    check(
      claim.close === p.close && claim.late?.held && p.unexpected?.includes(claim.late.deposit),
      'reserve return',
    )
  }
  const { index, book } = recovered
  check(
    p.journal.vault === recovered.journal.vault &&
      p.journal.treasury === recovered.journal.treasury &&
      index.reviewer === p.reviewer &&
      index.deploy === p.deploy &&
      index.upload === p.upload &&
      p.journal.receipts.length === recovered.journal.receipts.length &&
      book.digest === r.digest,
    'saved journal differs from the ledger',
  )
  return book
}
