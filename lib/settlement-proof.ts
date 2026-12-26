// Compare actual recorded authorizations. The modeled outage never sends funds.
import {
  Transaction,
  inspectAuthEntry,
  buildAuthorizationEntryPreimage,
  Keypair,
  hash,
  checkAuthEntryReadiness,
} from '@stellar/stellar-sdk/base'
import { network } from './assets.ts'
import { verifyClassic, type Entry } from './classic-evidence.ts'
import { requireSigners } from './classic.ts'
import { checkSignatures } from './checkout-evidence.ts'
import { varialCheckout } from './recordings.ts'
import { refund } from './disaster.ts'
import { recoverAny, verify, type Read } from './verify.ts'
import { unit, type reconcile } from './book.ts'
import { verifyRecord } from './strict-reviewer.ts'
import adjusted from '../proof/run-68af9ae6.json'
import imports from '../proof/pretix-68af9ae6.json'
import classic from '../proof/classic-checkout.json'

// These recordings use one G signer for each role. Check at inclusion, not today.
export function checkJointSignatures(
  record: Pick<Entry, 'envelope_xdr' | 'ledger' | 'successful'>,
  source: string,
  reviewer: string,
) {
  const tx = new Transaction(record.envelope_xdr, network)
  if (tx.source !== source || source === reviewer || !record.successful)
    throw Error('Wrong settlement signer')
  requireSigners(tx, [source])
  const [op] = tx.operations
  if (
    tx.operations.length !== 1 ||
    op.type !== 'invokeHostFunction' ||
    op.source ||
    op.auth?.length !== 2
  )
    throw Error('Expected one joint invocation')
  const entry = op.auth.find((e) => inspectAuthEntry(e).address === reviewer)
  if (!entry || !checkAuthEntryReadiness(entry, record.ledger).ready)
    throw Error('Missing reviewer authorization')
  const info = inspectAuthEntry(entry)
  const signatures = info.signers[0]?.signatures
  if (
    info.signers.length !== 1 ||
    signatures?.length !== 1 ||
    signatures[0].publicKey !== reviewer ||
    !info.signatureExpirationLedger
  )
    throw Error('Wrong reviewer')
  const message = buildAuthorizationEntryPreimage(entry, info.signatureExpirationLedger, network)
  if (!Keypair.fromPublicKey(reviewer).verify(hash(message.toXDR()), signatures[0].signature))
    throw Error('Reviewer signature mismatch')
}

// The chain proves transfers, destinations and the two authorizations. The
// private order states are a recorded local observation, checked separately.
export function checkAdjustment(
  book: ReturnType<typeof reconcile>,
  docs: Record<string, any>,
  recorded = imports,
) {
  const { record, before, atClose, after, again } = recorded
  const { payer, journal, reviewer, close } = adjusted
  if (
    recorded.close !== close ||
    record.vault !== journal.vault ||
    record.reviewer !== reviewer ||
    record.digest !== book.digest ||
    book.digest !== adjusted.digest ||
    record.rejections !== 1 ||
    !verifyRecord(record)
  )
    throw Error('Adjusted reviewer record mismatch')
  const [a, b] = journal.invoices.map((s) => book.rows.find((r) => r.id === s.id))
  if (
    !a ||
    !b ||
    book.transfers.length !== 2 ||
    book.total !== 26n * unit ||
    book.release !== 12n * unit ||
    a.state !== 'Matched' ||
    a.returned !== 2n * unit ||
    b.state !== 'Canceled' ||
    b.returned !== 12n * unit
  )
    throw Error('Wrong adjustment split')
  for (const transfer of book.transfers) {
    if (transfer.from !== payer) throw Error('Wrong deposit payer')
    requireSigners(new Transaction(docs[transfer.tx].envelope_xdr, network), [payer])
  }
  checkJointSignatures(docs[close], journal.treasury, reviewer)
  if (
    [before, atClose, after, again].some(
      (rows) => rows.length !== 2 || rows.some((r, i) => r.route !== journal.invoices[i].id),
    ) ||
    before.some((r) => r.status !== 'pending' || r.confirmations !== 0) ||
    atClose[0].status !== 'pending' ||
    atClose[1].status !== 'canceled' ||
    atClose.some((r) => r.confirmations !== 0) ||
    after[0].status !== 'paid' ||
    after[0].confirmations !== 1 ||
    after[1].status !== 'canceled' ||
    after[1].confirmations !== 0 ||
    JSON.stringify(after) !== JSON.stringify(again)
  )
    throw Error('Inconsistent pretix imports')
  return { close, record, after }
}

export async function checkSettlement(wasm: Uint8Array, live?: Read) {
  const { proof, shop, archive } = varialCheckout
  const docs: Record<string, unknown> = live
    ? {}
    : {
        ...(await import('../tests/horizon-68af9ae6.json')).default,
        ...(await archive()).default,
        ...(await import('../tests/horizon-689a9409.json')).default,
      }
  const read: Read = async (hash, suffix = '') => {
    const key = hash + suffix
    if (!docs[key] && live) docs[key] = await live(hash, suffix)
    if (!docs[key]) throw Error('Missing evidence for ' + key)
    return docs[key]
  }
  const events: Entry[] = live
    ? await Promise.all(
        classic.events.map(async (saved) => {
          const row = await read(saved.hash)
          if (
            row.hash !== saved.hash ||
            row.ledger !== saved.ledger ||
            row.created_at !== saved.created_at ||
            row.fee_charged !== saved.fee_charged
          )
            throw Error('Classic ledger metadata changed')
          return row
        }),
      )
    : classic.events
  const timing = verifyClassic(classic.m, events)
  const [book, prior, adjustedBook] = await Promise.all([
    verify(proof, wasm, read),
    recoverAny(refund, wasm, read),
    verify(adjusted, wasm, read),
  ])
  const adjustment = checkAdjustment(adjustedBook, docs)
  const { signatures, rejections } = checkSignatures(docs, shop)
  if (book.release !== 24n * unit || book.retained || signatures !== 2 || rejections !== 1)
    throw Error('Unexpected wallet result')
  const { late, index, journal } = prior
  if (
    !late ||
    late.held ||
    late.amount !== '2' ||
    late.payer === journal.treasury ||
    index.reviewer === journal.treasury
  )
    throw Error('Unexpected late return')
  checkJointSignatures(await read(proof.close), proof.journal.treasury, proof.reviewer)
  checkJointSignatures(await read(prior.close), journal.treasury, index.reviewer)
  checkJointSignatures(await read(refund), late.payer, index.reviewer)
  return {
    timing,
    adjustment,
    classicPayment: events[4].hash,
    classicRelease: events[5].hash,
    varialClose: proof.close,
    linkedClose: prior.close,
    signatures,
    rejections,
    payer: late.payer,
    reviewer: index.reviewer,
    shop: journal.treasury,
    amount: late.amount,
    refund: late.refund,
    lateDeposit: late.deposit,
  }
}
