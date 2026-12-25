import { Buffer } from 'buffer'
import { hash, nativeToScVal, xdr } from '@stellar/stellar-sdk/base'
import { reconcile, stroops, unit } from './book.ts'
import { addr, hex, i128 } from './protocol.ts'
import { partition } from './discovery.ts'
import sample from '../proof/run-7515ed0f.json'
import other from '../proof/run-d625e4ba.json'
import fixture from '../examples/comparison.json'

type Transfer = (typeof fixture.cases)[number]['payments'][number]
const seed = xdr.ContractEvent.fromXDR(sample.journal.receipts[0].events[0], 'base64')
const guest = other.payer

// Create synthetic events locally. Never pass them to a signer or live verifier.
export function deposit({ sender, route, amount }: Transfer, index: number) {
  if (!['buyer', 'guest'].includes(sender) || !Number.isSafeInteger(amount))
    throw Error('Invalid comparison payment')
  const topics = [...seed.body.v0.topics]
  topics[1] = addr(sender === 'buyer' ? sample.payer : guest)
  const value = i128(stroops(String(amount)))
  const data =
    route === null
      ? value
      : xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('amount'), val: value }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('to_muxed_id'),
            val: nativeToScVal(BigInt(route), { type: 'u64' }),
          }),
        ])
  const body = xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data }))
  const event = new xdr.ContractEvent({ ...seed, body })
  return {
    tx: String(index + 1).padStart(64, '0'),
    ledger: index + 1,
    events: [event.toXDR('base64')],
  }
}

export function simulate(payments: Transfer[]) {
  const invoices = fixture.orders.map((o) => ({ ref: o.code, id: o.route, due: String(o.due) }))
  const split = partition(
    { ...sample.journal, invoices, receipts: payments.map(deposit) },
    new Set([sample.payer]),
  )
  const book = reconcile(split.journal)
  const reserve = BigInt(split.reserve)
  if (
    !book.transfers.length ||
    book.total + reserve !== payments.reduce((n, p) => n + stroops(String(p.amount)), 0n)
  )
    throw Error('Incomplete transfer set')
  return {
    states: invoices.map((o) => book.rows.find((r) => r.id === o.id)!.state),
    returned: Number(book.retained) / Number(unit),
    reserve: Number(reserve) / Number(unit),
    released: Number(book.release) / Number(unit),
  }
}

export function inputs() {
  const batches = fixture.cases.map(({ id, payments, canceled }) => ({
    id,
    payments,
    canceled,
    settlement: simulate(payments),
  }))
  const data = { orders: fixture.orders, batches }
  return { ...data, digest: hex(hash(Buffer.from(JSON.stringify(data)))) }
}
