// Private test harness. The output is never accepted by the live ledger bridge.
import { stdin } from 'node:process'
import { exactPayments, type Draft } from '../lib/checkout.ts'
import { previewCart, rehearseCheckout } from '../lib/checkout-preview.ts'
import { money, type Invoice } from '../lib/book.ts'

let raw = ''
for await (const chunk of stdin) raw += chunk
const input: { orders: Invoice[]; drafts?: Draft[] } = JSON.parse(raw)
const cart = previewCart(input.orders)
if (!input.drafts) {
  const rows = exactPayments(cart).map((p, i) => ({ ...input.orders[i], address: p.address }))
  console.log(JSON.stringify({ rows, vault: cart.vault, treasury: cart.treasury }))
} else {
  try {
    const book = await rehearseCheckout(cart, input.drafts)
    console.log(
      JSON.stringify({
        paid: money(book.release),
        returned: money(book.retained),
        rows: book.rows.map(({ id, ref, due, address, state }) => ({
          id,
          ref,
          due,
          address,
          state,
        })),
      }),
    )
  } catch (error) {
    console.log(JSON.stringify({ blocked: String(error) }))
  }
}
