import { test } from 'node:test'
import assert from 'node:assert/strict'
import { partition, scan } from '../lib/discovery.ts'
import { Address, Contract, xdr } from '@stellar/stellar-sdk/base'
import type { Api } from '@stellar/stellar-sdk/rpc'
import p from '../proof/run-d625e4ba.json'
import raw from './horizon-7409d561.json'
import { reconcile } from '../lib/book.ts'
const { asset, vault } = p.journal
const tx = p.unexpected[0]
const event = {
  type: 'contract',
  contractId: new Contract(asset),
  topic: [
    xdr.ScVal.scvSymbol('transfer'),
    new Address(p.payer).toScVal(),
    new Address(vault).toScVal(),
  ],
  txHash: tx,
} as Api.EventResponse

test('discovery paginates, ignores unrelated emitters and failed events and deduplicates', async () => {
  let calls = 0
  const ids = await scan(vault, asset, 9, async (q) => {
    calls++
    if (!q.cursor) {
      assert.equal(q.startLedger, 9)
      return { events: Array(q.limit).fill(event), cursor: 'next' } as Api.GetEventsResponse
    }
    assert.equal(q.startLedger, undefined)
    assert.equal(q.cursor, 'next')
    return {
      events: [
        event,
        { ...event, inSuccessfulContractCall: false, txHash: 'failed' },
        { ...event, contractId: new Contract(vault), txHash: 'other' },
      ],
      cursor: 'last',
    } as Api.GetEventsResponse
  })
  assert.deepEqual(ids, [tx])
  assert.equal(calls, 2)
  await assert.rejects(
    scan(
      vault,
      asset,
      9,
      async (q) =>
        ({ events: Array(q.limit).fill(event), cursor: 'repeat' }) as Api.GetEventsResponse,
    ),
    /stalled/,
  )
})
test('enrollment partition isolates a real extra payment on a valid route', () => {
  const d = raw[tx as keyof typeof raw]
  assert.ok('ledger' in d)
  const extra = { tx, ledger: d.ledger, events: [], envelope: d.envelope_xdr }
  const input = { ...p.journal, receipts: [extra, ...p.journal.receipts] }
  const result = partition(input, new Set(p.buyers))
  assert.equal(result.reserve, p.reserve)
  assert.deepEqual(result.unexpected, p.unexpected)
  assert.equal(reconcile(result.journal).digest, p.digest)
  assert.throws(() => partition({ ...input, receipts: [extra, extra] }, new Set()), /distinct/)
})
