import { money, type reconcile } from './book.ts'
import type { LateReceipt } from './verify.ts'
import type { Proof } from './testnet.ts'

export function exportCsv(book: ReturnType<typeof reconcile>, settled = false, late?: LateReceipt) {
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
  for (const r of book.rows)
    lines.push([
      r.ref,
      r.id,
      r.address,
      r.due,
      money(r.paid),
      settled && ['Partial', 'Excess'].includes(r.state) ? 'Returned' : r.state,
      r.entries.map((e) => e.tx).join(' '),
    ])
  for (const c of book.review)
    lines.push(['', c.id ?? '', '', '', money(c.amount), settled ? 'Returned' : 'Review', c.tx])
  if (late)
    lines.push([
      '',
      late.route ?? '',
      '',
      '',
      late.amount,
      late.held ? 'Reserve return' : 'Late return',
      late.deposit + ' ' + late.refund,
    ])
  return lines.map((line) => line.join(',')).join('\r\n') + '\r\n'
}

export function exportProof(p: Proof) {
  return JSON.stringify(p, null, 2) + '\n'
}
