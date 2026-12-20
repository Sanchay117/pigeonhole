import { Asset, Networks } from '@stellar/stellar-sdk/base'

// https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide
export const network = Networks.TESTNET
export const issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
export const dollar = new Asset('USDC', issuer)
export const xlm = Asset.native().contractId(network)
export const usdc = dollar.contractId(network)
export type Currency = 'XLM' | 'USDC'

export function currency(id: string = xlm): Currency {
  if (id === xlm) return 'XLM'
  if (id === usdc) return 'USDC'
  throw Error('Unsupported testnet asset contract')
}

export function contractFor(code: string) {
  if (code === 'XLM') return xlm
  if (code === 'USDC') return usdc
  throw Error('Use XLM or USDC')
}

export type AssetFields = { asset_type: string; asset_code?: string; asset_issuer?: string }
export function matchesAsset(id: string, effect: AssetFields) {
  return id === xlm
    ? effect.asset_type === 'native'
    : id === usdc &&
        effect.asset_type === 'credit_alphanum4' &&
        effect.asset_code === 'USDC' &&
        effect.asset_issuer === issuer
}
