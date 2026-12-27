// Read-only. The server simulates rent and restoration. No signing key or send path.
import { Address, Contract, TransactionBuilder, xdr } from '@stellar/stellar-sdk/base'
import { Server, Api } from '@stellar/stellar-sdk/rpc'
import { readFile } from 'node:fs/promises'
import { currentBuild, recover, recoverAny } from '../lib/verify.ts'
import { network } from '../lib/assets.ts'
import current from '../proof/run-eef09258.json'
const [close = current.close, ...returns] = process.argv.slice(2)
if (returns.length > 20 || new Set(returns).size !== returns.length)
  throw Error('Choose at most 20 distinct return hashes.')
const wasm = await readFile('public/pigeonhole.wasm')
const sale = await recover(close, wasm)
if (sale.wasmId !== currentBuild) throw Error('This historical till does not support upkeep.')
const { vault, treasury } = sale.journal
const contract = new Contract(vault)
const server = new Server('https://soroban-testnet.stellar.org', { timeout: 25000 })
const checks = [
  contract.getFootprint(),
  xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: Buffer.from(currentBuild, 'hex') }),
  ),
]
const deposits: xdr.ScVal[] = []
for (const id of returns) {
  const proof = await recoverAny(id, wasm)
  if (proof.close !== close || !proof.late)
    throw Error('Expected a late or reserved return for this close.')
  const deposit = xdr.ScVal.scvBytes(Buffer.from(proof.late.deposit, 'hex'))
  deposits.push(deposit)
  checks.push(
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(vault).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Refunded'), deposit]),
        durability: xdr.ContractDataDurability.persistent,
      }),
    ),
  )
}
const report = await server.getLedgerEntries(...checks)
console.log('Testnet ledger', report.latestLedger, 'till', vault)
for (const [i, key] of checks.entries()) {
  const label = ['Instance', 'Code', ...returns][i]
  const until = report.entries.find(
    (e) => e.key.toXDR('base64') === key.toXDR('base64'),
  )?.liveUntilLedgerSeq
  console.log(
    label,
    until === undefined ? 'Missing or archived' : until - report.latestLedger + ' ledgers left',
  )
}
const raw = new TransactionBuilder(await server.getAccount(treasury), {
  fee: '1000',
  networkPassphrase: network,
})
  .addOperation(contract.call('maintain', xdr.ScVal.scvVec(deposits)))
  .setTimeout(90)
  .build()
const sim = await server.simulateTransaction(raw)
if (Api.isSimulationError(sim)) throw Error(sim.error)
console.log('Simulation only. No rent paid or state changed.')
console.log('Minimum resource fee in stroops', sim.minResourceFee)
console.log('Separate restore preamble', Api.isSimulationRestore(sim) ? 'required' : 'absent')
