import { Account, Operation, Transaction } from '@stellar/stellar-sdk/base'
import { network, dollar } from './assets.ts'
import { builder, checkRelease, classicIndex, requireSigners, type Manifest } from './classic.ts'
import { money, unit } from './book.ts'
import { hex } from './protocol.ts'

export type Entry = {
  hash: string
  successful: boolean
  ledger: number
  created_at: string
  fee_charged: string
  envelope_xdr: string
}
export function thresholds(m: Manifest, account: Account) {
  return builder(account)
    .addOperation(Operation.changeTrust({ asset: dollar }))
    .addOperation(
      Operation.setOptions({
        masterWeight: 1,
        lowThreshold: 2,
        medThreshold: 2,
        highThreshold: 2,
        signer: { ed25519PublicKey: m.reviewer, weight: 1 },
      }),
    )
    .setTimeout(100)
    .build()
}

export function verifyClassic(m: Manifest, events: Entry[]) {
  if (events.length !== 6 || new Set(events.map((e) => e.hash)).size !== 6)
    throw Error('Incomplete classic history')
  const dates = events.map((e) => Date.parse(e.created_at))
  let fees = 0n
  const [faucet, create, lock, fund, buy, release] = events.map((e, i) => {
    const tx = new Transaction(e.envelope_xdr, network)
    if (
      e.successful !== true ||
      hex(tx.hash()) !== e.hash ||
      !Number.isFinite(dates[i]) ||
      !Number.isSafeInteger(e.ledger) ||
      !/^\d+$/.test(e.fee_charged) ||
      (i > 0 && (e.ledger <= events[i - 1].ledger || dates[i] < dates[i - 1]))
    )
      throw Error('Invalid classic history')
    fees += BigInt(e.fee_charged)
    return tx
  })
  const to = (tx: Transaction, i: number, address: string) => {
    const op = tx.operations[i]
    return (
      op?.type === 'createAccount' && (tx === faucet || !op.source) && op.destination === address
    )
  }
  if (
    faucet.operations.length !== 1 ||
    !to(faucet, 0, m.treasury) ||
    create.source !== m.treasury ||
    create.operations.length !== 2 ||
    !to(create, 0, m.escrow) ||
    !to(create, 1, m.payer)
  )
    throw Error('Wrong classic accounts')
  requireSigners(create, [m.treasury])
  requireSigners(lock, [m.escrow])
  const expected = thresholds(m, new Account(m.escrow, '0'))
  const operations = (t: Transaction) => {
    const envelope = t.toEnvelope()
    if (envelope.type !== 'envelopeTypeTx') throw Error('Expected v1')
    return envelope.value.tx.operations.map((op) => op.toXDR('base64')).join('.')
  }
  if (lock.source !== m.escrow || operations(lock) !== operations(expected))
    throw Error('Missing 2 of 2 threshold')
  requireSigners(fund, [m.treasury, m.payer])
  const [a, b, c] = fund.operations
  if (
    fund.source !== m.treasury ||
    fund.operations.length !== 3 ||
    a.source ||
    b.source !== m.payer ||
    ![a, b].every(
      (o) =>
        o.type === 'changeTrust' && 'equals' in o.line && dollar.equals(o.line as typeof dollar),
    ) ||
    c.type !== 'pathPaymentStrictReceive' ||
    c.source ||
    c.destination !== m.payer ||
    !c.destAsset.equals(dollar) ||
    c.destAmount !== '24.0000000'
  )
    throw Error('Wrong classic funding')
  classicIndex(m, [buy.toXDR()])
  checkRelease(m, release.toXDR(), events[4].hash, 24n * unit, 0n)
  return {
    setup: (dates[3] - dates[0]) / 1000,
    payment: (dates[4] - dates[3]) / 1000,
    close: (dates[5] - dates[4]) / 1000,
    total: (dates[5] - dates[0]) / 1000,
    fees: money(fees),
  }
}
