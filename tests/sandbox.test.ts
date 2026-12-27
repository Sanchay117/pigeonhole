import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newSale, replaySale, type Sale } from '../lib/sandbox.ts'
import { stroops } from '../lib/book.ts'

test('signed sandbox blocks wrong destinations, tampering and an incorrect cancellation even at equal prices', () => {
  assert.throws(() => newSale(['12', '12'], true), /Wrong seat/)
  assert.throws(() => newSale(['90', '1']), /90/)
  const sale = newSale(['12', '12'])
  sale.actions.push('cancel B')
  assert.throws(() => replaySale(sale).checkWrongSeat(), /disagree/)
  const tamper = structuredClone(sale)
  tamper.invoices[0].due = '11'
  assert.throws(() => replaySale(tamper), /differs/)
  assert.throws(() => replaySale({ ...sale, payer: newSale(['12', '12']).payer }))
  sale.actions.push('settle', 'import', 'import')
  const rebuilt = replaySale(JSON.parse(JSON.stringify(sale)))
  assert.equal(rebuilt.returned, stroops('12'))
  assert.deepEqual([...rebuilt.issued], ['1'])
  assert.throws(() => replaySale({ ...sale, actions: [...sale.actions, 'refund'] }), /No organizer/)
})
test('loss and restart, either seat, cancellation before or after import and duplicate refund', () => {
  for (const seat of ['A', 'B'] as const)
    for (const issued of [true, false]) {
      const sale: Sale = newSale(['11.25', '13'])
      sale.actions.push('lose response')
      assert.throws(() => replaySale({ ...sale, actions: [...sale.actions, 'settle'] }), /Recover/)
      sale.actions.push('recover', 'settle')
      if (issued) sale.actions.push('import')
      sale.actions.push(('cancel ' + seat) as 'cancel A' | 'cancel B')
      const debt = stroops(seat === 'A' ? '11.25' : '13')
      assert.equal(replaySale(sale).due, debt)
      sale.actions.push('refund', 'import', 'refund', 'import')
      const r = replaySale(sale)
      assert.deepEqual([...r.issued], [seat === 'A' ? '2' : '1'])
      assert.equal(r.returned, debt)
      assert.equal(r.shop + r.returned + r.held, stroops('24.25'))
      assert.equal(r.due, 0n)
    }
})
