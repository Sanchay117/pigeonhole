import { TransactionBuilder } from '@stellar/stellar-sdk/base'
import { Api, Server } from '@stellar/stellar-sdk/rpc'
import { network, stroops, money } from './book.ts'
import { review, reviewLate, recoverAny, verify, type Read } from './verify.ts'
import { compareTickets } from './tickets.ts'
import proof from '../proof/run-d625e4ba.json'
import records from '../tests/horizon-7409d561.json'
import tickets from '../proof/run-98647abf.json'
import ticketRecords from '../tests/horizon-32f88080.json'
import original from '../examples/pretix/orders.json'
import event from '../examples/pretix/event.json'

export type Case = 'amount' | 'swap' | 'reserve' | 'redirect' | 'mapping' | 'repeat'
export type Decision = { blocked: boolean; detail: string }
const read: Read = async (id, s = '') =>
  structuredClone((records as Record<string, unknown>)[id + s])
const ticketRead: Read = async (id, s = '') => (ticketRecords as Record<string, unknown>)[id + s]
const blocked = (detail: string): Decision => ({ blocked: true, detail })
const clean = (detail: string): Decision => ({ blocked: false, detail })
const buyers = new Set(proof.buyers)
export const txs = {
  close: proof.close,
  refund: proof.reclaimed,
  late: proof.late.refund,
  tickets: tickets.close,
}

export async function challenge(kind: Case, input: string, wasm: Uint8Array): Promise<Decision> {
  // A broken fixture or a missing contract is an error, never a successful challenge.
  if (kind === 'mapping') {
    const { book } = await recoverAny(tickets.close, wasm, ticketRead)
    compareTickets(event, original, original, book)
    if (!/^[a-z0-9-]{1,48}$/.test(input)) throw Error('Use lowercase letters, numbers or hyphens.')
    const changed = { ...event, slug: input }
    const orders = { ...original, results: original.results.map((o) => ({ ...o, event: input })) }
    try {
      compareTickets(changed, orders, orders, book)
    } catch (e) {
      if (e instanceof Error && e.message === 'Order plan differs from on-chain invoices')
        return blocked(
          'Same prices, different event. Its order digests do not match the four references committed at deployment.',
        )
      throw e
    }
    return clean('The original event and all four private commitments match.')
  }
  await verify(proof, wasm, read)
  if (kind === 'repeat') {
    const r = await recoverAny(proof.late.refund, wasm, read)
    const claim = await reviewLate(proof.close, proof.late.deposit, wasm, read)
    if (r.late?.deposit !== claim.credit.tx) throw Error('Missing original return')
    return blocked(
      'This deposit already has a verified 2 USDC refund. The offline check found the original credit. Use live simulation to ask the contract to evaluate the same call again.',
    )
  }
  if (kind === 'redirect') {
    const destination =
      input === 'shop'
        ? proof.journal.treasury
        : input === 'reviewer'
          ? proof.reviewer
          : proof.late.payer
    try {
      await recoverAny(proof.late.refund, wasm, async (id, s) => {
        const doc = await read(id, s)
        if (s && id === proof.late.refund)
          doc._embedded.records.find(
            (r: { type: string }) => r.type === 'account_credited',
          ).account = destination
        return doc
      })
    } catch (e) {
      if (e instanceof Error && e.message === 'Verification failed: late payout or issuer')
        return blocked(
          'The credited account differs from the original payer. The 2 USDC total alone cannot establish a valid return.',
        )
      throw e
    }
    return clean('The original recipient, asset and amount match the transfer.')
  }
  const j = structuredClone(proof.journal)
  const index = { ...proof }
  if (kind === 'amount') j.invoices[0].due = money(stroops(input))
  if (kind === 'swap' && input === 'swap') {
    const [a, b] = j.receipts
    ;[a.events, b.events] = [b.events, a.events]
  }
  if (kind === 'reserve') {
    if (input === 'count') {
      const id = proof.unexpected[0],
        p = await read(id)
      const altered: import('./book.ts').Journal = j
      altered.receipts.push({ tx: id, ledger: p.ledger, envelope: p.envelope_xdr, events: [] })
      index.reserve = '0'
      index.unexpected = []
    } else if (input === 'hide') {
      index.reserve = '0'
    }
  }
  try {
    await review(j, index, wasm, buyers, read, true)
  } catch (e) {
    if (!(e instanceof Error)) throw e
    if (e.message === 'Verification failed: unapproved payment source')
      return blocked(
        'The extra 1 USDC came from outside the approved payer list. It went into a separate reserve and the sender recovered it.',
      )
    if (e.message === 'Verification failed: unsubstantiated reserve')
      return blocked(
        'The reserve must equal the independently checked deposits. A zero balance adjustment omits 1 USDC.',
      )
    if (e.message === 'Verification failed: reported transfers or invoice digest')
      return blocked(
        kind === 'swap'
          ? 'Both transfers still total 24 USDC, but their route IDs disagree with the original transaction hashes.'
          : 'The payment proposal disagrees with the amount fixed before the first deposit. The reviewer refused it.',
      )
    throw e
  }
  return clean('The unmodified payout and reserve both match the saved ledger records.')
}

// No key generation, signature, or broadcast. Check the contract itself instead of replaying a log.
export async function simulateRepeat(wasm: Uint8Array) {
  const { credit, op } = await reviewLate(proof.close, proof.late.deposit, wasm)
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 30000 })
  const account = await server.getAccount(credit.from)
  const tx = new TransactionBuilder(account, { fee: '1000', networkPassphrase: network })
    .addOperation(op)
    .setTimeout(60)
    .build()
  const sim = await server.simulateTransaction(tx)
  if (Api.isSimulationError(sim) && /Contract, #5\b/.test(sim.error))
    return blocked(
      'Live simulation rejected the repeat with contract error 5 (duplicate deposit). No transaction was signed or submitted.',
    )
  if (Api.isSimulationSuccess(sim))
    return clean('Unexpected result. The duplicate simulated successfully. Nothing was submitted.')
  throw Error('Could not confirm contract error 5. No result counted.')
}
