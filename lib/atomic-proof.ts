import proof from '../proof/run-eef09258.json'
import shop from '../proof/pretix-eef09258.json'
import { verify, type Read } from './verify.ts'
import { checkBuyerSignatures } from './checkout-evidence.ts'
import { checkJointSignatures } from './settlement-proof.ts'
import { type reconcile, stroops } from './book.ts'

export const atomicClose = proof.close
export const purchase = proof.journal.receipts[0].tx
export const savedCart = () => import('../tests/horizon-eef09258.json')

export async function verifyPurchase(wasm: Uint8Array, read?: Read) {
  const docs: Record<string, unknown> = read ? {} : (await savedCart()).default
  const book = await verify(proof, wasm, async (id, suffix = '') => {
    const key = id + suffix
    if (read && !docs[key]) docs[key] = await read(id, suffix)
    return docs[key]
  })
  checkPurchase(book, docs)
  return book
}

// Reuse the records already fetched by the public recovery page.
export function checkPurchase(book: ReturnType<typeof reconcile>, docs: Record<string, unknown>) {
  checkJointSignatures(
    docs[atomicClose] as Parameters<typeof checkJointSignatures>[0],
    proof.journal.treasury,
    proof.reviewer,
  )
  const { signatures, rejections } = checkBuyerSignatures(docs, shop, proof)
  if (
    book.digest !== shop.record.digest ||
    signatures !== 1 ||
    rejections !== 1 ||
    book.release !== stroops('24') ||
    book.retained ||
    book.rows.length !== 2 ||
    book.transfers.length !== 2 ||
    book.rows.some(
      (row, i) =>
        row.entries.length !== 1 ||
        row.entries[0].tx !== purchase ||
        row.applied !== stroops('12') ||
        shop.before[i]?.route !== row.id ||
        shop.before[i]?.status !== 'pending' ||
        shop.after[i]?.route !== row.id ||
        shop.after[i]?.status !== 'paid' ||
        shop.after[i]?.confirmations !== 1,
    ) ||
    JSON.stringify(shop.after) !== JSON.stringify(shop.again)
  )
    throw Error('Unexpected purchase or ticket import')
  return { signatures, rejections }
}
