import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StrKey } from '@stellar/stellar-sdk/base'
import type { TestWallet } from '../lib/wallet.ts'

// Use only a freshly generated test identity. No secrets on argv, in stdout,
// in the project directory or in the shop's JS heap.
export async function withWallet<T>(use: (wallet: TestWallet) => Promise<T>) {
  const dir = await mkdtemp(join(tmpdir(), 'pigeonhole-cli-'))
  const cli = async (...args: string[]) => {
    const { stdout } = await promisify(execFile)(
      process.env.STELLAR_CLI || 'stellar',
      ['--config-dir', dir, '--quiet', ...args],
      { env: { PATH: process.env.PATH, HOME: dir }, timeout: 30000 },
    )
    return stdout.trim()
  }
  try {
    await cli('keys', 'generate', 'buyer')
    const address = await cli('keys', 'public-key', 'buyer')
    if (!StrKey.isValidEd25519PublicKey(address)) throw Error('Wallet did not return a public key')
    return await use({
      address,
      sign: async (xdr) =>
        cli('tx', 'sign', '--network', 'testnet', '--sign-with-key', 'buyer', xdr),
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
