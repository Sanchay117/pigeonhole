import { recoverAny, type Read } from './verify.ts'
import { money, stroops } from './book.ts'
import { usdc } from './assets.ts'
import { exportCsv } from './export.ts'

// Only the late refund ID is known when the payment archive is lost.
export const refund = '8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799'
export type Binding = {
  route: string
  ref: string
  due: string
  address: string
  treasury: string
  status: string
  confirmations: number
  close?: string | null
}
export type Entry = {
  key: string
  kind: string
  amount: string
  route: string | null
  hash: string
}
export async function rebuild(wasm: Uint8Array, read: Read) {
  const seen = new Set<string>()
  const result = await recoverAny(refund, wasm, async (id, s = '') => {
    seen.add(id + s)
    return read(id, s)
  })
  const { book, late, close, journal } = result
  if (
    !late ||
    late.held ||
    book.asset !== usdc ||
    book.retained ||
    result.reserve ||
    book.rows.some((r) => r.state !== 'Matched' || r.entries.length !== 1)
  )
    throw Error('Expected the exact test checkout and its late return')
  const entries: Entry[] = [
    ...book.rows.map((row) => ({
      key: row.entries[0].tx,
      kind: 'Seat payment',
      route: row.id,
      amount: money(row.paid),
      hash: row.entries[0].tx,
    })),
    { key: close, kind: 'Shop payout', route: null, amount: money(book.release), hash: close },
    {
      key: late.deposit,
      kind: 'Late payment',
      route: late.route,
      amount: late.amount,
      hash: late.deposit,
    },
    {
      key: late.refund,
      kind: 'Late refund',
      route: late.route,
      amount: late.amount,
      hash: late.refund,
    },
  ]
  if (new Set(entries.map((r) => r.key)).size !== entries.length)
    throw Error('Duplicate transaction')
  return {
    entries,
    close,
    book,
    treasury: journal.treasury,
    reads: seen.size,
    csv: exportCsv(book, result),
  }
}
export function joinOrders(recovery: Awaited<ReturnType<typeof rebuild>>, bindings: Binding[]) {
  if (bindings.length !== recovery.book.rows.length) throw Error('Missing local order records')
  return recovery.book.rows.map((row) => {
    const b = bindings.find((o) => o.route === row.id)
    if (
      !b ||
      b.ref !== row.ref ||
      stroops(b.due) !== stroops(row.due) ||
      b.address !== row.address ||
      b.treasury !== recovery.treasury
    )
      throw Error('Local order does not match the recovered commitment')
    const paid = b.status === 'paid' && b.confirmations === 1 && b.close === recovery.close
    return {
      route: row.id,
      confirmed: paid,
      decision: paid
        ? 'Already confirmed'
        : b.status === 'canceled'
          ? 'Canceled · hold for review'
          : 'Hold for review',
    }
  })
}
