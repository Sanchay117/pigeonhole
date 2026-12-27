import { hash, xdr } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { hex } from './protocol.ts'
import { currentBuild, horizon, sharedUpload, verifySharedUpload, type Read } from './verify.ts'

// Reuse code, never an instance, signing identity, order or receipt. A reset
// or unavailable archive falls back to the original fresh-upload path.
export async function reusableCode(
  wasm: Uint8Array,
  server: Pick<Server, 'getLedgerEntries'>,
  read: Read = horizon,
) {
  const digest = hash(wasm)
  if (hex(digest) !== currentBuild) throw Error('Unexpected contract code')
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: digest }))
  try {
    const { entries, latestLedger } = await server.getLedgerEntries(key)
    const entry = entries[0]
    if (
      !entry ||
      entry.val.type !== 'contractCode' ||
      (entry.liveUntilLedgerSeq ?? 0) < latestLedger + 1000 ||
      hex(hash(entry.val.contractCode.code)) !== currentBuild
    )
      return
    await verifySharedUpload(read)
    return sharedUpload
  } catch {
    return
  }
}
