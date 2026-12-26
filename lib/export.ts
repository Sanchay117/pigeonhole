import { money, type reconcile } from './book.ts'
import type { LateReceipt, Cancellation } from './verify.ts'
import type { Proof } from './testnet.ts'

type Settlement = {
  close: string
  reserve: bigint
  late?: LateReceipt
  cancellation?: Cancellation
}

export function exportCsv(
  book: ReturnType<typeof reconcile>,
  settlement: boolean | Settlement = false,
) {
  const receipt = typeof settlement === 'object' ? settlement : undefined
  const settled = Boolean(settlement)
  const late = receipt?.late
  // References and amounts are restricted by reconcile to CSV-safe characters.
  const lines = [
    [
      'reference',
      'route_id',
      'address',
      'expected_' + book.code.toLowerCase(),
      'received_' + book.code.toLowerCase(),
      'status',
      'transactions',
    ],
  ]
  if (settled) lines[0].push('returned_' + book.code.toLowerCase())
  const append = (row: string[], returned = '') => {
    if (settled) row.push(returned)
    lines.push(row)
  }
  for (const r of book.rows) {
    const reversed = settled && ['Partial', 'Excess'].includes(r.state)
    append(
      [
        r.ref,
        r.id,
        r.address,
        r.due,
        money(r.paid),
        reversed ? 'Returned' : r.state,
        r.entries.map((e) => e.tx).join(' '),
      ],
      settled && r.returned ? money(r.returned) : '',
    )
  }
  for (const c of book.review)
    append(
      ['', c.id ?? '', '', '', money(c.amount), settled ? 'Returned' : 'Review', c.tx],
      money(c.amount),
    )
  if (receipt?.cancellation) {
    const c = receipt.cancellation
    append(['', c.route, '', '', '', 'Merchant refund', c.refund], c.amount)
  }
  if (receipt?.reserve)
    append(['', '', '', '', money(receipt.reserve), 'Reserved at close', receipt.close])
  // A reclaim pays out part of the reserve already recorded at close.
  // Only a late deposit brings new funds into the till.
  if (late)
    append(
      [
        '',
        late.route ?? '',
        '',
        '',
        late.held ? '' : late.amount,
        late.held ? 'Reserve return' : 'Late return',
        late.deposit + ' ' + late.refund,
      ],
      late.amount,
    )
  return lines.map((line) => line.join(',')).join('\r\n') + '\r\n'
}

export function exportProof(p: Proof) {
  return JSON.stringify(p, null, 2) + '\n'
}
