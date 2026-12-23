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
