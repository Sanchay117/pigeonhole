import {
  Address,
  StrKey,
  Transaction,
  encodeMuxedContractAddress,
  extractBaseAddress,
  hash,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'

import { currency, network, xlm } from './assets.ts'
export { network, xlm }
export const unit = 10_000_000n
const maxId = (1n << 64n) - 1n
export type Invoice = { ref: string; id: string; due: string }
export type Receipt = { tx: string; ledger: number; events: string[]; envelope?: string }
export type Credit = {
  key: string
  tx: string
  ledger: number
  from: string
  id: string | null
  amount: bigint
}
export type Journal = {
  asset?: string
  vault: string
  treasury: string
  batch: number
  invoices: Invoice[]
  receipts: Receipt[]
  // Present only for the single-payer adjust operation. Even [] distinguishes
  // capped release from the historical exact-only close.
  canceled?: string[]
}

export function money(n: bigint) {
  const fraction = (n % unit).toString().padStart(7, '0').replace(/0+$/, '')
  return (n / unit).toString() + (fraction ? '.' + fraction : '')
}

export function stroops(s: string) {
  if (!/^\d{1,20}(?:\.\d{1,7})?$/.test(s))
    throw Error('Use a positive amount with up to 7 decimal places.')
  const [whole, fraction = ''] = s.split('.')
  const n = BigInt(whole) * unit + BigInt(fraction.padEnd(7, '0'))
  if (n <= 0n || n > 9223372036854775807n) throw Error('Amount out of range')
  return n
}

export function destination(vault: string, id: string) {
  if (!StrKey.isValidContract(vault) || !/^(0|[1-9]\d{0,19})$/.test(id) || BigInt(id) > maxId)
    throw Error('Invalid routing address')
  return encodeMuxedContractAddress(vault, id)
}

// After the RPC window expires, a successful, direct, single-operation
// asset transfer is recoverable from the envelope on Horizon. No synthetic XDR.
function historical(
  vault: string,
  tx: string,
  ledger: number,
  envelope: string,
  asset: string,
): Credit[] {
  const transaction = new Transaction(envelope, network)
  if (Buffer.from(transaction.hash()).toString('hex') !== tx) throw Error('Incorrect envelope hash')
  const op = transaction.operations[0]
  if (
    transaction.operations.length !== 1 ||
    op.type !== 'invokeHostFunction' ||
    op.func.type !== 'hostFunctionTypeInvokeContract'
  )
    throw Error('History requires a direct asset transfer')
  const call = op.func.value
  // A successful buy on the pinned till executes every line or none.
  // The verifier also checks the deployment, complete auth tree and manifest.
  if (
    Address.fromScAddress(call.contractAddress).toString() === vault &&
    call.functionName.toString() === 'buy'
  ) {
    const [payer, token, lines] = call.args.map((v) => scValToNative(v))
    if (
      op.source ||
      call.args.length !== 3 ||
      payer !== transaction.source ||
      token !== asset ||
      !Array.isArray(lines) ||
      lines.length < 2 ||
      lines.length > 20
    )
      throw Error('Invalid cart payment')
    const seen = new Set<string>()
    return lines.map(([to, amount], index) => {
      if (
        !StrKey.isValidMuxedContract(to) ||
        extractBaseAddress(to) !== vault ||
        typeof amount !== 'bigint' ||
        amount <= 0n ||
        seen.has(to)
      )
        throw Error('Invalid cart credit')
      seen.add(to)
      const id = Buffer.from(StrKey.decodeMuxedContract(to)).readBigUInt64BE(32).toString()
      return { key: tx + ':' + index, tx, ledger, from: payer, id, amount }
    })
  }
  if (
    Address.fromScAddress(call.contractAddress).toString() !== asset ||
    call.functionName.toString() !== 'transfer' ||
    call.args.length !== 3
  )
    throw Error('History requires a direct transfer of the selected asset')
  const [from, to, amount] = call.args.map((value) => scValToNative(value))
  if (
    typeof to !== 'string' ||
    ![StrKey.isValidContract(to), StrKey.isValidMuxedContract(to)].some(Boolean) ||
    extractBaseAddress(to) !== vault ||
    from === vault ||
    typeof amount !== 'bigint' ||
    amount <= 0n
  )
    return []
  const id =
    to === vault ? null : Buffer.from(StrKey.decodeMuxedContract(to)).readBigUInt64BE(32).toString()
  return [{ key: tx + ':0', tx, ledger, from, id, amount }]
}

// Accept only successful transaction events from a trusted RPC, never diagnostic events.
// The same transfer symbol can be emitted by any contract. Pin the issuer through the SAC ID.
export function credits(
  vault: string,
  { tx, ledger, events, envelope }: Receipt,
  asset = xlm,
): Credit[] {
  currency(asset)
  if (!/^[a-f0-9]{64}$/.test(tx) || !Number.isSafeInteger(ledger) || ledger <= 0)
    throw Error('Invalid transaction reference')
  if (envelope !== undefined) {
    if (events.length) throw Error('Ambiguous receipt')
    return historical(vault, tx, ledger, envelope, asset)
  }
  return events.flatMap((raw, index) => {
    const event = xdr.ContractEvent.fromXDR(raw, 'base64')
    const emitter = event.contractId
    if (
      !emitter ||
      event.type.name !== 'contract' ||
      StrKey.encodeContract(emitter.toXdrObject()) !== asset
    )
      return []
    const body = event.body.v0
    const topics = body.topics.map((value) => scValToNative(value))
    if (topics[0] !== 'transfer' || topics[2] !== vault || topics[1] === vault) return []
    const data = scValToNative(body.data)
    const amount = typeof data === 'bigint' ? data : data.amount
    const id = typeof data === 'bigint' ? null : (data.to_muxed_id?.toString() ?? null)
    if (typeof amount !== 'bigint' || amount < 0n) throw Error('Invalid credit')
    if (amount === 0n) return []
    return [{ key: tx + ':' + index, tx, ledger, from: String(topics[1]), amount, id }]
  })
}

export function reconcile(j: Journal) {
  const asset = j.asset ?? xlm
  const code = currency(asset)
  if (
    !StrKey.isValidContract(j.vault) ||
    !StrKey.isValidEd25519PublicKey(j.treasury) ||
    !Number.isSafeInteger(j.batch) ||
    j.batch < 0 ||
    j.batch > 0xffffffff
  )
    throw Error('Invalid till')
  const invoices = new Map<string, Invoice>()
  const refs = new Set<string>()
  for (const row of j.invoices) {
    destination(j.vault, row.id)
    stroops(row.due)
    if (
      !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,47}$/.test(row.ref) ||
      refs.has(row.ref) ||
      invoices.has(row.id)
    )
      throw Error('Invalid or duplicate invoice')
    invoices.set(row.id, row)
    refs.add(row.ref)
  }
  const seen = new Map<string, string>()
  const transfers: Credit[] = []
  for (const receipt of j.receipts) {
    const fingerprint = JSON.stringify([receipt.ledger, receipt.events, receipt.envelope])
    if (seen.has(receipt.tx)) {
      if (seen.get(receipt.tx) !== fingerprint) throw Error('Conflicting receipts')
      continue
    }
    seen.set(receipt.tx, fingerprint)
    transfers.push(...credits(j.vault, receipt, asset))
  }
  transfers.sort((a, b) => (a.key < b.key ? -1 : 1))
  const adjusted = j.canceled !== undefined
  if (
    adjusted &&
    (!Array.isArray(j.canceled) ||
      j.canceled.some(
        (id, i, ids) => !invoices.has(id) || (i > 0 && BigInt(id) <= BigInt(ids[i - 1])),
      ) ||
      new Set(transfers.map((c) => c.from)).size > 1)
  )
    throw Error('Expected one payer and sorted, distinct canceled routes from this till')
  const groups = new Map<string, Credit[]>()
  for (const c of transfers) {
    if (c.id === null) continue
    if (!groups.has(c.id)) groups.set(c.id, [])
    groups.get(c.id)!.push(c)
  }
  const rows = [...invoices.values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((invoice) => {
      const entries = groups.get(invoice.id) ?? []
      const paid = entries.reduce((sum, c) => sum + c.amount, 0n)
      const due = stroops(invoice.due)
      const state = j.canceled?.includes(invoice.id)
        ? 'Canceled'
        : paid === 0n
          ? 'Open'
          : paid === due || (adjusted && paid > due)
            ? 'Matched'
            : paid < due
              ? 'Partial'
              : 'Excess'
      const applied = state === 'Matched' ? due : 0n
      return {
        ...invoice,
        entries,
        paid,
        state,
        applied,
        returned: paid - applied,
        address: destination(j.vault, invoice.id),
      }
    })
  const review = transfers.filter((c) => c.id === null || !invoices.has(c.id))
  const total = transfers.reduce((sum, c) => sum + c.amount, 0n)
  const release = rows.reduce((sum, r) => sum + r.applied, 0n)
  // Explicit field order and decimal integers make this invariant to input order.
  const canonical = JSON.stringify([
    adjusted ? 'pigeonhole:adjust:v1' : 'pigeonhole:v1',
    network,
    asset,
    j.vault,
    j.treasury,
    j.batch,
    rows.map((r) => [r.id, r.ref, String(stroops(r.due))]),
    transfers.map((c) => [c.key, c.ledger, c.from, c.id, String(c.amount)]),
    String(total),
    String(release),
    ...(adjusted ? [j.canceled] : []),
  ])
  const digest = Buffer.from(hash(Buffer.from(canonical))).toString('hex')
  return { asset, code, rows, review, transfers, total, release, retained: total - release, digest }
}
