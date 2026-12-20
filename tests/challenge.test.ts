import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { challenge } from '../lib/challenge.ts'
const wasm = readFileSync('public/pigeonhole.wasm')
for (const [kind, original, change] of [
  ['amount', '12', '13'],
  ['swap', 'original', 'swap'],
  ['reserve', 'hold', 'count'],
  ['reserve', 'hold', 'hide'],
  ['redirect', 'payer', 'shop'],
  ['mapping', 'print-night', 'print-day'],
] as const) {
  test('judge challenge ' + kind + ' allows the original and detects ' + change, async () => {
    assert.equal((await challenge(kind, original, wasm)).blocked, false)
    assert.equal((await challenge(kind, change, wasm)).blocked, true)
  })
}
test('a recorded repeat is distinct from RPC confirmation and an input error scores nothing', async () => {
  assert.equal((await challenge('repeat', '', wasm)).blocked, true)
  await assert.rejects(challenge('amount', '-1', wasm))
  await assert.rejects(challenge('swap', 'swap', Uint8Array.of(8)))
})
