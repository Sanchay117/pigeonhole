import { Address, Contract, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk/base'
import { Server, type Api } from '@stellar/stellar-sdk/rpc'
import { credits, money, reconcile, type Journal, type Receipt } from './book.ts'
import { hex } from './protocol.ts'
import { currentBuild, v6, v5, v4, v3 } from './verify.ts'
import { lookup } from './testnet.ts'

const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 20000 })
const limit = 64
type ReadEvents = (q: Api.GetEventsRequest) => Promise<Api.GetEventsResponse>
export async function scan(
  vault: string,
  asset: string,
  from: number,
  read: ReadEvents = (q) => rpc.getEvents(q),
) {
  const filters: Api.EventFilter[] = [
    {
      type: 'contract',
      contractIds: [asset],
      topics: [
        [
          xdr.ScVal.scvSymbol('transfer').toXDR('base64'),
          '*',
          new Address(vault).toScVal().toXDR('base64'),
          '*',
        ],
      ],
    },
  ]
  const ids = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 50; page++) {
    const r: Api.GetEventsResponse = await read(
      cursor ? { filters, cursor, limit } : { filters, startLedger: from, limit },
    )
    for (const e of r.events) {
      if (
        e.type !== 'contract' ||
        e.inSuccessfulContractCall === false ||
        e.contractId?.contractId() !== asset ||
        e.topic.length < 3 ||
        scValToNative(e.topic[0]) !== 'transfer' ||
        scValToNative(e.topic[2]) !== vault
      )
        continue
      ids.add(e.txHash)
    }
    if (r.events.length < limit) return [...ids]
    if (!r.cursor || r.cursor === cursor)
      throw Error('Event cursor stalled. No partial results shown.')
    cursor = r.cursor
  }
  throw Error('Event limit exceeded. Narrow the scan window.')
}

export function partition(j: Journal, buyers: Set<string>) {
  const unexpected: string[] = [],
    receipts: Receipt[] = []
  let reserve = 0n
  const seen = new Set<string>()
  for (const r of j.receipts) {
    const cs = credits(j.vault, r, j.asset)
    if (!cs.length || cs.some((c) => c.from !== cs[0].from) || seen.has(r.tx))
      throw Error('Expected distinct single transfers')
    seen.add(r.tx)
    if (buyers.has(cs[0].from)) receipts.push(r)
    else {
      unexpected.push(r.tx)
      if (cs.length !== 1) throw Error('Unexpected cart requires separate investigation')
      reserve += cs[0].amount
    }
  }
  return { journal: { ...j, receipts }, unexpected, reserve: String(reserve) }
}

export function watcher(vault: string) {
  if (!StrKey.isValidContract(vault)) throw Error('Use a Stellar contract address starting with C')
  const cache = new Map<string, Receipt>()
  let previous = 0,
    first = 0
  return async () => {
    const resp = await rpc.getLedgerEntries(new Contract(vault).getFootprint())
    const entry = resp.entries[0]
    if (!entry || entry.val.type !== 'contractData')
      throw Error('No active testnet till for this address')
    const value = entry.val.contractData.val
    if (value.type !== 'scvContractInstance') throw Error('Not a contract instance')
    const instance = value.instance
    if (instance.executable.type !== 'contractExecutableWasm')
      throw Error('Expected a Soroban contract')
    if (![currentBuild, v6, v5, v4, v3].includes(instance.executable.wasmHash.toString()))
      throw Error('Unsupported contract build')
    const state = new Map<string, ReturnType<typeof scValToNative>>(
      (instance.storage ?? []).map((pair) => [
        String(scValToNative(pair.key)),
        scValToNative(pair.val),
      ]),
    )
    const till = state.get('Till')
    if (!till) throw Error('Missing till data')
    const invoices = till.orders.map(([id, amount, ref]: [bigint, bigint, string]) => ({
      id: String(id),
      ref,
      due: money(amount),
    }))
    const base: Journal = {
      vault,
      asset: till.asset,
      treasury: till.treasury,
      batch: 0,
      invoices,
      receipts: [],
    }
    reconcile(base)
    const closed = Boolean(till.digest)
    const original = new Set<string>((state.get('Original') ?? []).map(hex))
    const latest = resp.latestLedger
    if (previous > latest) throw Error('Network history changed. Restart discovery.')
    if (!first) {
      const health = await rpc.getHealth()
      first = Math.max(health.oldestLedger, latest - 9999, 1)
    }
    const ids = await scan(vault, till.asset, Math.max(first, previous - 1))
    const missing = [...new Set([...ids, ...original])].filter((id) => !cache.has(id))
    for (let i = 0; i < missing.length; i += 5) {
      const page = await Promise.all(missing.slice(i, i + 5).map(lookup))
      for (const receipt of page) {
        if (!credits(vault, receipt, till.asset).length)
          throw Error('Credit could not be independently confirmed')
        cache.set(receipt.tx, receipt)
      }
    }
    const receipts = [...cache.values()].sort((a, b) => a.ledger - b.ledger)
    const journal = { ...base, receipts: receipts.filter((r) => !closed || original.has(r.tx)) }
    if (closed && state.has('Canceled')) journal.canceled = state.get('Canceled').map(String)
    const book = reconcile(journal)
    if (closed && book.digest !== hex(till.digest))
      throw Error('Discovered payments differ from closed book')
    const outside = receipts
      .filter((r) => closed && !original.has(r.tx))
      .flatMap((r) => credits(vault, r, till.asset))
    previous = latest
    return {
      journal,
      book,
      outside,
      closed,
      first,
      latest,
      reserved: BigInt(state.get('Reserve') ?? 0),
    }
  }
}
