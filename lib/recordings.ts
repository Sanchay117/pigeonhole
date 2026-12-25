// Shared checkout references for the site, offline audit and browser measurements.
// A recording contains public testnet data and sanitized local observations only.
import browserProof from '../proof/run-4dfb3bc4.json'
import browserShop from '../proof/pretix-4dfb3bc4.json'
import cliProof from '../proof/run-578a5577.json'
import cliShop from '../proof/pretix-578a5577.json'

import varialProof from '../proof/run-a8e09870.json'
import varialShop from '../proof/pretix-a8e09870.json'

export const browserCheckout = {
  proof: browserProof,
  shop: browserShop,
  archive: () => import('../tests/horizon-4dfb3bc4.json'),
}
export const cliCheckout = {
  proof: cliProof,
  shop: cliShop,
  archive: () => import('../tests/horizon-578a5577.json'),
}
export const varialCheckout = {
  proof: varialProof,
  shop: varialShop,
  archive: () => import('../tests/horizon-a8e09870.json'),
}
export const recordings = [browserCheckout, cliCheckout, varialCheckout]
export function recording(close: string) {
  const found = recordings.find((r) => r.proof.close === close)
  if (!found || found.shop.close !== found.proof.close) throw Error('Unexpected checkout receipt')
  return found
}
