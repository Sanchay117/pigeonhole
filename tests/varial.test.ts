import test from 'node:test'
import assert from 'node:assert/strict'
import { Account, Keypair, Transaction, Networks } from '@stellar/stellar-sdk/base'
import { network } from '../lib/assets.ts'
import { checkout, seatTransfer } from '../lib/checkout.ts'
import { previewPayment } from '../lib/checkout-preview.ts'
import { connectVarial, varialWallet } from '../lib/varial.ts'
import { signForBuyer } from '../lib/wallet.ts'
import { varialCheckout } from '../lib/recordings.ts'
import { checkSignatures } from '../lib/checkout-evidence.ts'

function scenario() {
  const key = Keypair.random()
  const address = key.publicKey()
  const j = varialCheckout.proof.journal
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, address)
  const tx = (index: number) =>
    previewPayment(new Account(address, '0'), seatTransfer(cart, index), 100)
  const state = {
    network: String(network),
    address,
    signed: 0,
    cancel: false,
    changed: false,
    switch: false,
    wrongSigner: false,
  }
  const api = {
    isConnected: async () => ({ isConnected: true }),
    requestAccess: async () => ({ address }),
    getNetwork: async () => ({ network: 'TESTNET', networkPassphrase: state.network }),
    getAddress: async () => ({ address: state.address }),
    signTransaction: async (raw: string, opts?: unknown) => {
      state.signed++
      assert.deepEqual(opts, { networkPassphrase: network, address })
      const body = state.changed ? tx(1) : new Transaction(raw, network)
      body.sign(key)
      if (state.switch) state.network = Networks.PUBLIC
      return {
        signerAddress: state.wrongSigner ? j.treasury : address,
        signedTxXdr: state.cancel ? '' : body.toXDR(),
      }
    },
  }
  const sign = (index = 0) =>
    signForBuyer(varialWallet(api, address), tx(index), { cart, index: 0 })
  return { state, api, sign, address }
}

test('Varial sees only the selected W transfer and signs the pinned testnet body', async () => {
  const { api, state, sign, address } = scenario()
  assert.equal(await connectVarial(api), address)
  await assert.rejects(sign(1), /differs/)
  assert.equal(state.signed, 0)
  assert.equal((await sign()).source, address)
  assert.equal(state.signed, 1)
})

test('missing extension, cancellation, changed envelope, chain and signer all fail closed', async () => {
  const { state, api, sign } = scenario()
  await assert.rejects(
    connectVarial({ ...api, isConnected: async () => ({ isConnected: false }) }),
    /unavailable/,
  )
  await assert.rejects(
    connectVarial({ ...api, requestAccess: async () => ({ address: '' }) }),
    /declined/,
  )
  state.network = Networks.PUBLIC
  await assert.rejects(connectVarial(api), /Test Net/)
  await assert.rejects(sign(), /Test Net/)
  state.network = network
  state.address = Keypair.random().publicKey()
  await assert.rejects(sign(), /same disposable/)
  assert.equal(state.signed, 0)
  for (const [key, error] of [
    ['cancel', /did not sign/],
    ['changed', /changed the transaction/],
    ['switch', /Test Net/],
    ['wrongSigner', /different account/],
  ] as const) {
    const attempt = scenario()
    attempt.state[key] = true
    await assert.rejects(attempt.sign(), error)
    assert.equal(attempt.state.signed, 1)
  }
})

test('recorded Varial checkout has two W signatures and exactly one local confirmation per seat', async () => {
  const { shop, archive } = varialCheckout
  assert.deepEqual(checkSignatures((await archive()).default, shop), {
    signatures: 2,
    rejections: 1,
  })
  assert.equal(shop.reloadsAfterSeatA, 1)
  assert.deepEqual(shop.again, shop.after)
  assert.deepEqual(
    shop.after.map((o) => [o.route, o.confirmations]),
    [
      ['13', 1],
      ['14', 1],
    ],
  )
})
