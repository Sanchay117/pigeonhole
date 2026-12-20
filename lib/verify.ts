import {
  Address,
  Contract,
  StrKey,
  Transaction,
  hash,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import { network, xlm, reconcile, destination, stroops } from './book.ts'
import { closeOp, type Proof } from './testnet.ts'

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw Error('Verification failed: ' + what)
}

const hex = (v: Uint8Array) => Buffer.from(v).toString('hex')
const base = 'https://horizon-testnet.stellar.org/transactions/'
async function horizon(id: string, suffix = '') {
  check(/^[a-f0-9]{64}$/.test(id), 'transaction ID')
  const response = await fetch(base + id + suffix, { signal: AbortSignal.timeout(25000) })
  if (!response.ok) throw Error('Horizon ' + response.status + ' for ' + id.slice(0, 8))
  return response.json()
}

async function invocation(id: string, source: string, ledger?: number) {
  const doc = await horizon(id)
  check(
    doc.successful && doc.hash === id && (ledger === undefined || ledger === doc.ledger),
    'inclusion',
  )
  const tx = new Transaction(doc.envelope_xdr, network)
  check(hex(tx.hash()) === id && tx.source === source && tx.operations.length === 1, 'envelope')
  const op = tx.operations[0]
  check(op.type === 'invokeHostFunction' && !op.source, 'single invocation')
  return op.func
}

function sameCall(actual: xdr.HostFunction, expected: xdr.Operation) {
  check(
    expected.body.type === 'invokeHostFunction' &&
      expected.body.value.hostFunction.toXDR('base64') === actual.toXDR('base64'),
    'contract call arguments',
  )
}

type Effect = {
  account: string
  type: string
  amount: string
  asset_type: string
  contract?: string
}

// Verify the direct SAC payment path in the demo against Horizon. This stays
// useful when the public RPC no longer returns historical event metadata.
export async function verify(p: Proof, wasm: Uint8Array) {
  const j = p.journal
  const book = reconcile(j)
  check(
    p.digest === book.digest && p.remaining === String(book.retained),
    'journal digest or balance',
  )
  check(hex(hash(wasm)) === p.wasm, 'local Wasm')
  check(
    j.receipts.length === book.transfers.length &&
      j.receipts.length > 0 &&
      j.receipts.length <= 100,
    'one credit per transfer',
  )
  const [upload, deploy, close, effects] = await Promise.all([
    invocation(p.upload, j.treasury),
    invocation(p.deploy, j.treasury),
    invocation(p.close, j.treasury),
    horizon(p.close, '/effects'),
  ])
  check(
    upload.type === 'hostFunctionTypeUploadContractWasm' && hex(hash(upload.wasm)) === p.wasm,
    'uploaded Wasm',
  )
  check(deploy.type === 'hostFunctionTypeCreateContractV2', 'deployment')
  const { contractIdPreimage, executable, constructorArgs } = deploy.value
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(network),
      contractIdPreimage,
    }),
  )
  check(StrKey.encodeContract(hash(preimage.toXDR())) === j.vault, 'derived contract address')
  check(
    executable.type === 'contractExecutableWasm' && executable.wasmHash.toString() === p.wasm,
    'contract code',
  )
  check(
    constructorArgs.length === 2 &&
      Address.fromScVal(constructorArgs[0]).toString() === xlm &&
      Address.fromScVal(constructorArgs[1]).toString() === j.treasury,
    'asset and treasury',
  )
  sameCall(close, closeOp(j))
  const matches = (e: Effect) =>
    e.asset_type === 'native' && e.account === j.treasury && stroops(e.amount) === book.release
  const records: Effect[] = effects._embedded.records
  check(
    records.some((e) => e.type === 'contract_debited' && e.contract === j.vault && matches(e)) &&
      records.some((e) => e.type === 'account_credited' && matches(e)),
    'treasury credit',
  )
  const ids = new Set(book.transfers.map((c) => c.tx))
  check(ids.size === j.receipts.length && j.receipts.every((r) => ids.has(r.tx)), 'unique deposits')
  for (let i = 0; i < book.transfers.length; i += 5) {
    await Promise.all(
      book.transfers.slice(i, i + 5).map(async (c) => {
        check(c.from === p.payer, 'payment source')
        const fn = await invocation(c.tx, c.from, c.ledger)
        const to = c.id === null ? j.vault : destination(j.vault, c.id)
        sameCall(
          fn,
          new Contract(xlm).call(
            'transfer',
            new Address(c.from).toScVal(),
            new Address(to).toScVal(),
            nativeToScVal(c.amount, { type: 'i128' }),
          ),
        )
      }),
    )
  }
  return book
}
