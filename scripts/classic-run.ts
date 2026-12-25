// Testnet only. Requires an explicit opt-in from the isolated lab checkout.
import { Keypair, Operation } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { readFileSync, writeFileSync } from 'node:fs'
import { fundDollars, fundTreasury, broadcast } from '../lib/testnet.ts'
import { seatBatch } from '../lib/checkout.ts'
import {
  mux,
  builder,
  classicPurchase,
  classicRelease,
  classicIndex,
  checkRelease,
  commitment,
} from '../lib/classic.ts'
import { thresholds, verifyClassic } from '../lib/classic-evidence.ts'
import { unit } from '../lib/book.ts'
import { hex } from '../lib/protocol.ts'
import { horizon } from '../lib/verify.ts'

if (process.argv[2] === '--resume') {
  const { m, events: saved } = JSON.parse(readFileSync('.local/classic-history.json', 'utf8'))
  const events = await Promise.all(
    saved.map(async ({ hash: id }: { hash: string }) => {
      const { hash, successful, ledger, created_at, fee_charged, envelope_xdr } = await horizon(id)
      return { hash, successful, ledger, created_at, fee_charged, envelope_xdr }
    }),
  )
  console.log(
    JSON.stringify({
      m,
      events,
      addresses: m.invoices.map((r: { id: string }) => mux(m.escrow, r.id)),
      timing: verifyClassic(m, events),
    }),
  )
  process.exit(0)
}
if (process.argv[2] !== '--one-public-testnet-checkout')
  throw Error('Public testnet opt-in required')
const plan = seatBatch(JSON.parse(readFileSync(0, 'utf8')))
const [shop, review, buyer, pot] = Array.from({ length: 4 }, () => Keypair.random())
const [treasury, reviewer, payer, escrow] = [shop, review, buyer, pot].map((k) => k.publicKey())
const m = { treasury, reviewer, payer, escrow, invoices: plan.invoices }
commitment(m)
const checkpoint = (stage: string, hash: string) => console.error(stage, hash)
const rpc = new Server('https://soroban-testnet.stellar.org', { timeout: 30000 })
await fundTreasury(treasury)
const create = builder(await rpc.getAccount(treasury))
for (const destination of [escrow, payer])
  create.addOperation(Operation.createAccount({ destination, startingBalance: '100' }))
const first = create.setTimeout(100).build()
first.sign(shop)
checkpoint('Created', (await broadcast(first)).txHash)
const lock = thresholds(m, await rpc.getAccount(escrow))
lock.sign(pot)
checkpoint('Joint account', (await broadcast(lock)).txHash)
const funding = await fundDollars(shop, new Map([['workshop', buyer]]), plan, 0n)
checkpoint('Funded', funding)
const buy = classicPurchase(m, await rpc.getAccount(payer))
buy.sign(buyer)
classicIndex(m, [buy.toXDR()])
const purchase = (await broadcast(buy)).txHash
checkpoint('Paid', purchase)
const payout = classicRelease(m, await rpc.getAccount(escrow), purchase, 24n * unit, 0n)
payout.sign(pot, review)
checkRelease(m, payout.toXDR(), purchase, 24n * unit, 0n)
const close = (await broadcast(payout)).txHash
checkpoint('Released', close)
writeFileSync('.local/classic-observation.json', JSON.stringify({ m, purchase, close, funding }), {
  flag: 'wx',
})
const page = await fetch(
  'https://horizon-testnet.stellar.org/accounts/' + treasury + '/transactions?order=asc&limit=1',
  { signal: AbortSignal.timeout(20000) },
)
const origin = (await page.json())._embedded.records[0].hash
const events = await Promise.all(
  [origin, hex(first.hash()), hex(lock.hash()), funding, purchase, close].map(async (id) => {
    const { hash, successful, ledger, created_at, fee_charged, envelope_xdr } = await horizon(id)
    return { hash, successful, ledger, created_at, fee_charged, envelope_xdr }
  }),
)
writeFileSync('.local/classic-history.json', JSON.stringify({ m, events }), { flag: 'wx' })
console.log(
  JSON.stringify({
    m,
    events,
    addresses: m.invoices.map((r) => mux(m.escrow, r.id)),
    timing: verifyClassic(m, events),
  }),
)
