import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  Transaction,
  TransactionBuilder,
  Account,
  Keypair,
  Operation,
  Asset,
  Networks,
} from '@stellar/stellar-sdk/base'
import { network, dollar, usdc } from '../lib/assets.ts'
import { signForBuyer, signedBy } from '../lib/wallet.ts'
import { checkout, checkEnvelope } from '../lib/checkout.ts'
import { withWallet } from '../scripts/cli-wallet.ts'
import sample from '../proof/run-0ee32d47.json'
import docs from './horizon-0ee32d47.json'

function trust(address: string, asset = dollar, fee = '1000') {
  return new TransactionBuilder(new Account(address, '1'), { networkPassphrase: network, fee })
    .addOperation(Operation.changeTrust({ asset }))
    .setTimeout(100)
    .build()
}
test('external signer must return exactly the requested body, network and one valid signature', async () => {
  const buyer = Keypair.random(),
    address = buyer.publicKey()
  const original = trust(address)
  const signer = (key = buyer, tx = original, net = network as string) => {
    const signed = new Transaction(tx.toXDR(), net)
    signed.sign(key)
    return signed
  }
  assert.equal(signedBy(original, signer().toXDR(), address).source, address)
  for (const t of [
    original,
    signer(Keypair.random()),
    signer(buyer, original, Networks.PUBLIC),
    signer(buyer, trust(address, dollar, '2000')),
  ]) {
    assert.throws(() => signedBy(original, t.toXDR(), address), /signature|changed/)
  }
  const twice = signer()
  twice.sign(buyer)
  assert.throws(() => signedBy(original, twice.toXDR(), address), /signature/)
  let count = 0
  const wallet = {
    address,
    sign: async () => {
      count++
      return signer().toXDR()
    },
  }
  await assert.rejects(
    signForBuyer(wallet, trust(address, new Asset('FAKE', address))),
    /trustline/,
  )
  await assert.rejects(signForBuyer(wallet, trust(address, dollar, '10000001')), /fee/)
  await signForBuyer(wallet, original)
  assert.equal(count, 1)
})

test('recorded testnet payments carry valid buyer signatures for the selected seats', () => {
  const j = sample.journal
  const cart = checkout(j.invoices, j.vault, j.treasury, usdc, sample.payer)
  j.receipts.forEach(({ tx }, i) => {
    const raw = (docs as Record<string, any>)[tx].envelope_xdr
    const unsigned = new Transaction(raw, network)
    unsigned.signatures.length = 0
    checkEnvelope(cart, i, signedBy(unsigned, raw, sample.payer))
  })
})

test(
  'Stellar CLI generates a disposable wallet and signs offline',
  { skip: !process.env.STELLAR_CLI },
  async () => {
    await withWallet(async (wallet) => {
      const t = await signForBuyer(wallet, trust(wallet.address))
      assert.equal(t.signatures.length, 1)
    })
  },
)
