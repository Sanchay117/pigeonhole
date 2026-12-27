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

import { copyFile, unlink } from 'node:fs/promises'
import { restoreProfile } from '../scripts/profile.ts'
test('loss drill requires an intact encrypted backup, correct passphrase and original public identity', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ph-recovery-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const password = randomUUID()
  const ask = async () => password
  const a = await profileKey('station', ask, dir)
  const b = await profileKey('other', ask, dir)
  const expected = a.publicKey()
  const file = join(dir, 'station.pem'),
    backup = join(dir, 'copy.pem')
  await copyFile(file, backup)
  await unlink(file)
  await assert.rejects(profileKey('station', ask, dir, expected), /Missing original signer/)
  await assert.rejects(profileKey('other', ask, dir, expected), /pinned/)
  await assert.rejects(restoreProfile('station', backup, expected, async () => randomUUID(), dir))
  await assert.rejects(restoreProfile('station', backup, b.publicKey(), ask, dir), /pinned/)
  await assert.rejects(stat(file), /ENOENT/)
  await restoreProfile('station', backup, expected, ask, dir)
  await assert.rejects(restoreProfile('station', backup, expected, ask, dir), /EEXIST/)
  const restored = await profileKey('station', ask, dir, expected)
  assert.equal(restored.publicKey(), expected)
  assert.equal((await stat(file)).mode & 0o077, 0)
  const message = Buffer.from(randomUUID())
  assert.ok(a.verify(message, restored.sign(message)))
})
