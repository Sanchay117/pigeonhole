import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { profileKey } from '../scripts/profile.ts'
test('a manual reviewer can restart with the same encrypted testnet identity', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ph-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const pass = randomUUID()
  const first = await profileKey('test', async () => pass, dir)
  const file = join(dir, 'test.pem')
  const pem = await readFile(file, 'utf8')
  assert.match(pem, /^-----BEGIN ENCRYPTED PRIVATE KEY-----/)
  assert.ok(!pem.includes(first.secret()))
  assert.equal((await stat(file)).mode & 0o077, 0)
  await assert.rejects(profileKey('test', async () => randomUUID(), dir))
  await assert.rejects(profileKey('../any', async () => pass, dir))
  assert.equal((await profileKey('test', async () => pass, dir)).publicKey(), first.publicKey())
})
