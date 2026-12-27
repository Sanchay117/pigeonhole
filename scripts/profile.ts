import { generateKeyPairSync, createPrivateKey } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Keypair } from '@stellar/stellar-sdk/base'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

async function hidden(prompt: string) {
  if (!process.stdin.isTTY) throw Error('A terminal is required for a reviewer profile')
  const muted = new Writable({
    write(_chunk, _enc, done) {
      done()
    },
  })
  const input = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
    historySize: 0,
  })
  process.stdout.write(prompt + ' ')
  try {
    return await input.question('')
  } finally {
    input.close()
    process.stdout.write('\n')
  }
}

// Optional encrypted persistence for a testnet reviewer. No private key or
// passphrase crosses the IPC boundary. Never import a real wallet here.
export async function profileKey(
  name: string,
  ask = hidden,
  dir = '.local/reviewers',
  expected?: string,
) {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name)) throw Error('Invalid testnet profile name')
  const file = join(dir, name + '.pem')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  let pem: string | undefined
  try {
    pem = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
  if (!pem && expected)
    throw Error('Missing original signer. Restore the encrypted backup before resuming.')
  const passphrase = await ask(
    pem ? 'Unlock testnet reviewer' : 'New testnet reviewer passphrase (at least 16 characters)',
  )
  if (!pem) {
    if (passphrase.length < 16 || passphrase !== (await ask('Repeat passphrase')))
      throw Error('Use matching passphrases of at least 16 characters')
    pem = generateKeyPairSync('ed25519')
      .privateKey.export({ type: 'pkcs8', format: 'pem', passphrase, cipher: 'aes-256-cbc' })
      .toString()
    await writeFile(file, pem, { mode: 0o600, flag: 'wx' })
  }
  if (!pem.startsWith('-----BEGIN ENCRYPTED PRIVATE KEY-----'))
    throw Error('Expected encrypted reviewer identity')
  const key = createPrivateKey({ key: pem, format: 'pem', passphrase })
  if (key.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519')
  const identity = Keypair.fromRawEd25519Seed(
    Buffer.from(key.export({ format: 'jwk' }).d!, 'base64url'),
  )
  if (expected && identity.publicKey() !== expected)
    throw Error('Restored signer differs from the pinned identity.')
  return identity
}

// Test identities only. Never write decrypted bytes. Refuse to overwrite
// any existing profile, even when its key happens to match.
export async function restoreProfile(
  name: string,
  backup: string,
  expected: string,
  ask = hidden,
  dir = '.local/reviewers',
) {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name)) throw Error('Invalid testnet profile name')
  const encrypted = await readFile(backup, 'utf8')
  if (
    !/^-----BEGIN ENCRYPTED PRIVATE KEY-----[A-Za-z0-9+=/\r\n]+-----END ENCRYPTED PRIVATE KEY-----\s*$/.test(
      encrypted,
    )
  )
    throw Error('Expected an encrypted profile only')
  const passphrase = await ask('Unlock the backup')
  const key = createPrivateKey({ key: encrypted, format: 'pem', passphrase })
  if (
    key.asymmetricKeyType !== 'ed25519' ||
    Keypair.fromRawEd25519Seed(
      Buffer.from(key.export({ format: 'jwk' }).d!, 'base64url'),
    ).publicKey() !== expected
  )
    throw Error('Backup differs from the pinned identity.')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(join(dir, name + '.pem'), encrypted, { mode: 0o600, flag: 'wx', flush: true })
}
