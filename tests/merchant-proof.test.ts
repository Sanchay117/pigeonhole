import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { checkMerchant, checkImports } from '../lib/merchant-proof.ts'
import receipt from '../proof/merchant-05822e22.json'
import archive from './horizon-05822e22.json'

test('a paid seat returns to the buyer after the two-role restart, and a substituted credit fails', async () => {
  const wasm = await readFile('public/pigeonhole.wasm')
  assert.equal((await checkMerchant(wasm)).amount, '12')
  const docs: Record<string, any> = structuredClone(archive)
  const effects = docs[receipt.refund + '/effects?limit=100']._embedded.records
  effects.find((r: { type: string }) => r.type === 'account_credited').amount = '12.0000001'
  await assert.rejects(
    checkMerchant(wasm, async (id, suffix = '') => docs[id + suffix]),
    /merchant debit/,
  )
})
test('duplicated refunds, changed routes and a revived ticket fail the local history check', () => {
  assert.throws(() => checkImports({ ...receipt, second: 'refunded' }))
  assert.throws(() => checkImports({ ...receipt, route: receipt.final[0].route }))
  assert.throws(() => checkImports({ ...receipt, final: receipt.canceled }))
})
