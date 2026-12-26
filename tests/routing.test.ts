import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Address, Transaction, scValToNative } from '@stellar/stellar-sdk/base'
import { dollar, network } from '../lib/assets.ts'
import { stroops } from '../lib/book.ts'
import { compareRouting, type Label } from '../lib/routing.ts'

const expected = {
  correct: ['4101', 'Seat A'],
  missing: [null, undefined],
  unknown: ['4199', undefined],
  other: ['4102', 'Seat B'],
} as const
const cases = Object.keys(expected) as Label[]
for (const memo of cases) {
  test('Routing comparison with ' + memo + ' memo and all four destinations', () => {
    for (const route of cases) {
      const result = compareRouting(memo, route)
      assert.deepEqual([result.memo.id, result.memo.matched], expected[memo])
      assert.deepEqual([result.route.id, result.route.matched], expected[route])
      assert.equal(!!result.issue, route !== 'correct')
      const classic = new Transaction(result.memo.envelope, network)
      const sac = new Transaction(result.route.envelope, network)
      assert.equal(classic.signatures.length + sac.signatures.length, 0)
      assert.equal(classic.memo.type, memo === 'missing' ? 'none' : 'id')
      assert.equal(sac.memo.type, 'none')
      const [pay] = classic.operations
      const [call] = sac.operations
      assert.ok(pay.type === 'payment' && pay.asset.equals(dollar))
      assert.equal(pay.destination, result.memo.to)
      assert.equal(stroops(pay.amount), stroops('12'))
      assert.ok(
        call.type === 'invokeHostFunction' && call.func.type === 'hostFunctionTypeInvokeContract',
      )
      assert.equal(sac.source, classic.source)
      assert.equal(
        Address.fromScAddress(call.func.value.contractAddress).toString(),
        dollar.contractId(network),
      )
      assert.equal(call.func.value.functionName.toString(), 'transfer')
      assert.deepEqual(
        call.func.value.args.map((v) => scValToNative(v)),
        [classic.source, result.route.to, stroops(pay.amount)],
      )
      assert.equal(result.route.to[0], route === 'missing' ? 'C' : 'W')
    }
  })
}

import { MuxedAccount } from '@stellar/stellar-sdk/base'
import { guardedPair, methods } from '../lib/routing.ts'
test('same two-seat guards for G + memo, M and W after SDK serialization', () => {
  for (const method of methods) {
    for (const label of cases) {
      const r = guardedPair(method, label)
      assert.equal(r.allowed, label === 'correct')
      assert.deepEqual([r.id, r.matched], expected[label])
      assert.equal(r.pair[1].matched, 'Seat B')
      assert.equal(r.pair[1].id, '4102')
      assert.equal(r.pair[1].amount, '12')
      assert.equal(r.amount, '12')
    }
    assert.equal(guardedPair(method, 'correct', '24').allowed, false)
    assert.equal(guardedPair(method, 'correct', '11.9999999').allowed, false)
    assert.equal(guardedPair(method, 'other', '12', true).issues.filter(Boolean).length, 2)
  }
  const classic = guardedPair('memo', 'correct')
  const muxed = guardedPair('muxed', 'correct')
  for (const [i, item] of muxed.pair.entries()) {
    const tx = new Transaction(item.envelope, network)
    const op = tx.operations[0]
    assert.ok(op.type === 'payment' && op.asset.equals(dollar))
    assert.equal(tx.memo.type, 'none')
    const address = MuxedAccount.fromAddress(op.destination, '0')
    assert.equal(address.baseAccount().accountId(), classic.to)
    assert.equal(address.id(), classic.pair[i].id)
    assert.equal(tx.signatures.length, 0)
  }
})
test('bypassed checkout projects both payments and caps the funded seat', () => {
  for (const method of methods) {
    assert.deepEqual(guardedPair(method, 'correct').outcome, {
      shop: '24',
      returned: '0',
      review: '0',
    })
    assert.deepEqual(
      guardedPair(method, 'other').outcome,
      method === 'route'
        ? { shop: '12', returned: '12', review: '0' }
        : { shop: '24', returned: '0', review: '24' },
    )
    assert.deepEqual(
      guardedPair(method, 'missing').outcome,
      method === 'route'
        ? { shop: '12', returned: '12', review: '0' }
        : { shop: '24', returned: '0', review: '12' },
    )
  }
})
