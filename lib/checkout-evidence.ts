import { Transaction } from '@stellar/stellar-sdk/base'
import { network } from './assets.ts'
import { checkEnvelope, checkout } from './checkout.ts'
import { reconcile } from './book.ts'
import { hex } from './protocol.ts'
import { verifyRecord } from './strict-reviewer.ts'
import { signedBy } from './wallet.ts'
import { cliCheckout, recording } from './recordings.ts'

export function checkSignatures(
  records: Record<string, unknown>,
  evidence: Pick<typeof cliCheckout.shop, 'close' | 'record'> = cliCheckout.shop,
) {
  return checkBuyerSignatures(records, evidence, recording(evidence.close).proof)
}

export function checkBuyerSignatures(
  records: Record<string, unknown>,
  evidence: Pick<typeof cliCheckout.shop, 'close' | 'record'>,
  run: import('./testnet.ts').Proof,
) {
  const { journal: j, payer, reviewer } = run
  if (!j.asset) throw Error('Missing checkout asset')
  const cart = checkout(j.invoices, j.vault, j.treasury, j.asset, payer)
  for (const [index, { tx }] of j.receipts.entries()) {
    const raw = (records[tx] as { envelope_xdr: string }).envelope_xdr
    const unsigned = new Transaction(raw, network)
    unsigned.signatures.length = 0
    if (hex(unsigned.hash()) !== tx) throw Error('Payment hash mismatch')
    checkEnvelope(
      cart,
      j.receipts.length === 1 && reconcile(j).transfers.length > 1 ? 'cart' : index,
      signedBy(unsigned, raw, payer),
    )
  }
  const { record } = evidence
  if (
    evidence.close !== run.close ||
    record.vault !== j.vault ||
    record.reviewer !== reviewer ||
    record.digest !== reconcile(j).digest ||
    !verifyRecord(record)
  )
    throw Error('Reviewer record mismatch')
  return { signatures: j.receipts.length, rejections: record.rejections }
}
