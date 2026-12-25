import { StrKey } from '@stellar/stellar-sdk/base'
import { network } from './assets.ts'
import type { TestWallet } from './wallet.ts'

type Api = Pick<
  typeof import('@stellar/varial-sdk'),
  'isConnected' | 'requestAccess' | 'getNetwork' | 'getAddress' | 'signTransaction'
>

async function active(api: Api, address: string) {
  const current = await api.getAddress()
  if (
    current.error ||
    !address ||
    current.address !== address ||
    !StrKey.isValidEd25519PublicKey(address)
  )
    throw Error('Select the same disposable Varial account and reload.')
  const chain = await api.getNetwork()
  if (chain.error || chain.networkPassphrase !== network)
    throw Error('Switch Varial to Test Net and reload.')
}

export async function connectVarial(api: Api) {
  const status = await api.isConnected()
  if (status.error || !status.isConnected)
    throw Error('Varial is unavailable. Enable the extension and reload.')
  const access = await api.requestAccess()
  if (access.error || !access.address)
    throw Error('Varial connection declined. Reload to choose again.')
  await active(api, access.address)
  return access.address
}

// Call through signForBuyer so the entire returned envelope is checked locally.
export function varialWallet(api: Api, address: string): TestWallet {
  return {
    address,
    sign: async (raw) => {
      await active(api, address)
      const result = await api.signTransaction(raw, { networkPassphrase: network, address })
      if (result.error || !result.signedTxXdr)
        throw Error('Varial did not sign. Reload to check the current step.')
      if (result.signerAddress !== address) throw Error('Varial signed with a different account.')
      await active(api, address)
      return result.signedTxXdr
    },
  }
}
