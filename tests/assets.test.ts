import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Asset } from '@stellar/stellar-sdk/base'
import { currency, issuer, matchesAsset, network, usdc, xlm } from '../lib/assets.ts'
import { reconcile } from '../lib/book.ts'
import sample from '../proof/run-358ed8bd.json'

test('testnet USDC pins its issuer, SAC and asset type', () => {
  assert.equal(usdc, 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA')
  assert.equal(currency(usdc), 'USDC')
  const fake = new Asset('USDC', sample.payer).contractId(network)
  assert.throws(() => currency(fake), /Unsupported/)
  const good = { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer }
  assert.ok(matchesAsset(usdc, good))
  assert.ok(!matchesAsset(usdc, { ...good, asset_issuer: sample.payer }))
  assert.ok(!matchesAsset(xlm, good))
  assert.ok(!matchesAsset(usdc, { asset_type: 'native' }))
})
test('native deposits cannot pay a dollar invoice or preserve its digest', () => {
  const dollars = reconcile({ ...sample.journal, asset: usdc })
  assert.equal(dollars.total, 0n)
  assert.notEqual(dollars.digest, reconcile({ ...sample.journal, receipts: [] }).digest)
})
