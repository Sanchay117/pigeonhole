import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orderFeed } from '../scripts/feed.ts'
import run from '../proof/run-578a5577.json'

test('reviewer order feed pins one test cart, drops private fields and fails closed', async () => {
  const ids = ['7', '8']
  const { vault, treasury } = run.journal
  let down = false
  const query = orderFeed(async (rows) => {
    if (down) throw Error('Unavailable')
    return rows.map((ref) => ({ ref, address: '', amount: '12', secret: 'private' }))
  })
  await assert.rejects(query({ ids, vault, treasury }), /enrolled/)
  await assert.rejects(query({ ids: ['7', '7'] }))
  assert.ok(!JSON.stringify(await query({ ids })).includes('private'))
  await assert.rejects(query({ ids: ['7', '9'] }), /Different/)
  await assert.rejects(query({ ids, vault: 'bad', treasury }))
  assert.equal((await query({ ids, vault, treasury })).length, 2)
  down = true
  await assert.rejects(query({ ids, vault, treasury }), /Unavailable/)
})
