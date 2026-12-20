import { test } from 'node:test'
import assert from 'node:assert/strict'
import { withReviewer } from '../scripts/desk.ts'
import { StrKey } from '@stellar/stellar-sdk/base'

test('two Node reviewer processes expose distinct public identities and reject arbitrary signing', async () => {
  const keys = await Promise.all(
    [1, 2].map(() =>
      withReviewer(async (request) => {
        const result = await request({ action: 'identify' })
        assert.deepEqual(Object.keys(result), ['reviewer'])
        assert.ok(StrKey.isValidEd25519PublicKey(result.reviewer))
        await assert.rejects(request({ action: 'sign' } as never), /Unsupported request/)
        return result.reviewer
      }),
    ),
  )
  assert.notEqual(keys[0], keys[1])
})
