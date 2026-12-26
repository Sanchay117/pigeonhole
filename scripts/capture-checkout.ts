import { readFile, writeFile } from 'node:fs/promises'
import { verify, horizon, recoverAny, type Read } from '../lib/verify.ts'
import type { Proof } from '../lib/testnet.ts'

const name = process.argv[2]
if (!/^[a-f0-9]{8}$/.test(name)) throw Error('Use the first eight hex characters of the close')
const proof: Proof = JSON.parse(await readFile('proof/run-' + name + '.json', 'utf8'))
if (!proof.close.startsWith(name)) throw Error('Wrong proof')
const wasm = await readFile('public/pigeonhole.wasm')
const docs: Record<string, unknown> = {}
const read: Read = async (id, suffix = '') => {
  const key = id + suffix
  if (docs[key]) return docs[key]
  const doc = await horizon(id, suffix)
  if (suffix) {
    const records = doc._embedded.records.map(
      ({ _links, ...data }: Record<string, unknown>) => data,
    )
    return (docs[key] = { _embedded: { records } })
  }
  const { hash, successful, ledger, paging_token, envelope_xdr } = doc
  return (docs[key] = { hash, successful, ledger, paging_token, envelope_xdr })
}
await verify(proof, wasm, read)
const replay = await verify(proof, wasm, async (id, suffix = '') => docs[id + suffix])
if (process.argv.includes('--merchant')) {
  const { refund, route } = JSON.parse(await readFile('proof/merchant-' + name + '.json', 'utf8'))
  for (const source of [read, async (id: string, suffix = '') => docs[id + suffix]]) {
    const record = await recoverAny(refund, wasm, source as Read)
    if (record.close !== proof.close || record.cancellation?.route !== route)
      throw Error('Wrong refund receipt')
  }
}
await writeFile(
  'tests/horizon-' + name + '.json',
  JSON.stringify(Object.fromEntries(Object.entries(docs).sort()), null, 2) + '\n',
  { flag: 'wx' },
)
console.log(
  'Verified and replayed',
  replay.digest,
  'from',
  Object.keys(docs).length,
  'Horizon responses',
)
