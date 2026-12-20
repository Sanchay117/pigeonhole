// Capture only public fields needed for the deterministic offline integration tests.
import { readFile, writeFile } from 'node:fs/promises'
import { recoverAny, horizon } from '../lib/verify.ts'
const records: Record<string, unknown> = {}
const wasm = await readFile('public/pigeonhole.wasm')
const close = process.argv[2]
if (!/^[0-9a-f]{64}$/.test(close)) throw Error('Provide a testnet close hash')
for (const hash of process.argv.slice(2))
  await recoverAny(hash, wasm, async (id, suffix = '') => {
    if (records[id + suffix]) return records[id + suffix]
    const doc = await horizon(id, suffix)
    const { hash, successful, ledger, paging_token, envelope_xdr } = doc
    records[id + suffix] = suffix
      ? {
          _embedded: {
            records: doc._embedded.records.map(
              ({
                account,
                type,
                asset_type,
                asset_code,
                asset_issuer,
                amount,
                contract,
              }: Record<string, string>) => ({
                account,
                type,
                asset_type,
                asset_code,
                asset_issuer,
                amount,
                contract,
              }),
            ),
          },
        }
      : { hash, successful, ledger, paging_token, envelope_xdr }
    return doc
  })
const sorted = Object.fromEntries(Object.entries(records).sort(([a], [b]) => a.localeCompare(b)))
await writeFile(
  'tests/horizon-' + close.slice(0, 8) + '.json',
  JSON.stringify(sorted, null, 2) + '\n',
)
