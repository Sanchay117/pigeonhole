import { restoreProfile } from './profile.ts'
import { StrKey } from '@stellar/stellar-sdk/base'
const [role, name, path, expected] = process.argv.slice(2)
if (
  !['shop', 'reviewer'].includes(role) ||
  !name ||
  !path ||
  !expected ||
  !StrKey.isValidEd25519PublicKey(expected)
)
  throw Error(
    'Use shop or reviewer, profile name, encrypted backup path and original public address.',
  )
await restoreProfile(
  name,
  path,
  expected,
  undefined,
  role === 'shop' ? '.local/merchant-keys' : '.local/reviewers',
)
console.log('Restored encrypted test profile for', expected)
