import { destination, reconcile, stroops, xlm, type Invoice } from './book.ts'
import { StrKey } from '@stellar/stellar-sdk/base'

export type Batch = {
  invoices: Invoice[]
  deposits: { buyer: string; id: string | null; amount: string }[]
}

// Only generated accounts and the newly deployed till can receive demo funds.
// The CSV dialect is deliberately small. Never accept a secret or address.
export function parseBatch(orders: string, payments: string): Batch {
  function parse(s: string, header: string) {
    const [first, ...lines] = s.trim().split(/\r?\n/)
    if (first !== header || !lines.length || lines.length > 20)
      throw Error('Expected ' + header + ' and 1 to 20 rows')
    return lines.map((line) => {
      const parts = line.split(',').map((v) => v.trim())
      if (parts.length !== 3) throw Error('Expected exactly three fields per line')
      return parts
    })
  }
  const invoices = parse(orders, 'ref,id,due').map(([ref, id, due]) => ({ ref, id, due }))
  // Validate the full invoice list before creating any testnet accounts.
  reconcile({
    vault: xlm,
    treasury: StrKey.encodeEd25519PublicKey(new Uint8Array(32)),
    batch: 0,
    invoices,
    receipts: [],
  })
  const totals = new Map<string, bigint>()
  const deposits = parse(payments, 'buyer,id,amount').map(([buyer, id, amount]) => {
    if (!/^[a-zA-Z0-9_-]{1,16}$/.test(buyer))
      throw Error('Use short buyer aliases, no keys or addresses')
    if (id !== '') destination(xlm, id)
    const total = (totals.get(buyer) ?? 0n) + stroops(amount)
    if (total > stroops('90')) throw Error('Limit 90 test units per buyer')
    totals.set(buyer, total)
    return { buyer, id: id || null, amount }
  })
  if (deposits.length < 2 || totals.size > 5)
    throw Error('Expected 2 to 20 payments from up to 5 buyers')
  return { invoices, deposits }
}
