import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  Account,
  Keypair,
  MuxedAccount,
  Transaction,
  TransactionBuilder,
  Operation,
  Memo,
  hash,
} from '@stellar/stellar-sdk/base'
import { network, dollar } from '../lib/assets.ts'
import { signedBy } from '../lib/wallet.ts'
import { browserCheckout } from '../lib/recordings.ts'
import { stroops } from '../lib/book.ts'

// Give the classic control a single buyer signature and a commitment to the
// same public order list as the browser run. No RPC calls or submissions.
test('one signed classic transaction carries two checked M payments and an order commitment', () => {
  const {
    journal: { treasury, invoices, asset },
  } = browserCheckout.proof
  const buyer = Keypair.random()
  const payer = buyer.publicKey()
  const commitment = hash(
    Buffer.from(
      JSON.stringify([
        'pretix-cart/v1',
        network,
        asset,
        treasury,
        payer,
        invoices.map((row) => [row.ref, row.id, String(stroops(row.due))]),
      ]),
    ),
  )
  const build = (orders: typeof invoices, shop = treasury, digest = commitment) => {
    const tx = new TransactionBuilder(new Account(payer, '0'), {
      networkPassphrase: network,
      fee: '1000',
    })
    for (const { id, due } of orders) {
      const destination = new MuxedAccount(new Account(shop, '0'), id).accountId()
      tx.addOperation(Operation.payment({ destination, asset: dollar, amount: due }))
    }
    return tx.addMemo(Memo.hash(digest)).setTimeout(60).build()
  }
  function check(tx: Transaction) {
    const decoded = new Transaction(tx.toXDR(), network)
    assert.equal(decoded.source, payer)
    assert.equal(decoded.operations.length, invoices.length)
    assert.ok(
      decoded.memo.type === 'hash' &&
        decoded.memo.value instanceof Uint8Array &&
        Buffer.from(decoded.memo.value).equals(commitment),
      'Different cart',
    )
    for (const [i, op] of decoded.operations.entries()) {
      assert.ok(op.type === 'payment' && !op.source && op.asset.equals(dollar), 'Wrong instruction')
      const address = MuxedAccount.fromAddress(op.destination, '0')
      assert.equal(address.baseAccount().accountId(), treasury, 'Wrong shop')
      assert.equal(address.id(), invoices[i].id, 'Wrong seat')
      assert.equal(stroops(op.amount), stroops(invoices[i].due), 'Wrong amount')
    }
  }
  const [a, b] = invoices
  assert.throws(() => check(build([b, a])), /Wrong seat/)
  assert.throws(() => check(build([a, a])), /Wrong seat/)
  assert.throws(() => check(build([a, { ...b, due: '11.9999999' }])), /Wrong amount/)
  assert.throws(() => check(build(invoices, Keypair.random().publicKey())), /Wrong shop/)
  assert.throws(() => check(build(invoices, treasury, Buffer.alloc(32))), /Different cart/)
  const bundle = build(invoices)
  check(bundle)
  const unsigned = new Transaction(bundle.toXDR(), network)
  bundle.sign(buyer)
  const verified = signedBy(unsigned, bundle.toXDR(), payer)
  check(verified)
  assert.equal(verified.signatures.length, 1)
  assert.equal(verified.operations.length, 2)
})
