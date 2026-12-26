import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verify, recoverAny, review, reviewLate, type Read } from '../lib/verify.ts'
import { stroops } from '../lib/book.ts'
import { exportCsv } from '../lib/export.ts'
import p from '../proof/run-d625e4ba.json'
import data from './horizon-7409d561.json'
const wasm = readFileSync('public/pigeonhole.wasm')
const read: Read = async (id, s = '') => (data as Record<string, unknown>)[id + s]
const buyers = new Set(p.buyers)
test('isolated USDC and a later deposit went back to distinct payers without reopening the book', async () => {
  const book = await verify(p, wasm, read)
  const claim = await recoverAny(p.reclaimed, wasm, read)
  const late = await recoverAny(p.late.refund, wasm, read)
  assert.equal(book.release, stroops('42'))
  assert.equal(book.retained, stroops('12'))
  assert.equal(claim.reserve, stroops('1'))
  assert.equal(claim.late?.held, true)
  assert.equal(claim.late.amount, '1')
  assert.equal(late.late?.held, false)
  assert.notEqual(late.late.payer, claim.late.payer)
  assert.equal(claim.book.digest, late.book.digest)
  assert.equal(late.book.digest, p.digest)
  await review(p.journal, p, wasm, buyers, read)
  await assert.rejects(review(p.journal, p, wasm, buyers, read, true), /outdated signing contract/)
})
test('recovery CSV includes the reserve once and separates incoming and outgoing amounts', async () => {
  for (const [hash, incoming, outgoing] of [
    [p.close, 55, 12],
    [p.reclaimed, 55, 13],
    [p.late.refund, 57, 14],
  ] as const) {
    const receipt = await recoverAny(hash, wasm, read)
    const [header, ...rows] = exportCsv(receipt.book, receipt)
      .trim()
      .split('\r\n')
      .map((row) => row.split(','))
    assert.equal(header[7], 'returned_usdc')
    assert.ok(rows.every((row) => row.length === header.length))
    assert.equal(rows.find((row) => row[5] === 'Reserved at close')?.[6], p.close)
    assert.equal(
      rows.reduce((sum, row) => sum + Number(row[4]), 0),
      incoming,
    )
    assert.equal(
      rows.reduce((sum, row) => sum + Number(row[7]), 0),
      outgoing,
    )
  }
})
test('a reserve return cannot serve as a late receipt, even when the amounts and payer match the claim', async () => {
  const { late: claim } = await recoverAny(p.reclaimed, wasm, read)
  assert.ok(claim?.held)
  const { deposit, refund, amount, payer } = claim
  const late = { ...p.late, deposit, refund, amount, payer }
  for (const reclaimed of [p.reclaimed, undefined])
    await assert.rejects(verify({ ...p, late, reclaimed }, wasm, read), /late receipt/)
  await assert.rejects(verify({ ...p, reclaimed: p.late.refund }, wasm, read), /reserve return/)
  await verify({ ...p, late: undefined }, wasm, read)
})
test('proof files identify exactly the buyers who paid into the closed book', async () => {
  for (const change of [
    { payer: p.journal.treasury },
    { buyers: [...p.buyers, p.reviewer] },
    { buyers: [p.payer, p.payer] },
    { buyers: [] },
    { buyers: [p.reviewer], payer: p.reviewer },
  ])
    await assert.rejects(verify({ ...p, ...change }, wasm, read), /buyer list/)
})
test('missing, repeated, enrolled or later deposits cannot justify a reserve', async () => {
  for (const unexpected of [
    [],
    [...p.unexpected, ...p.unexpected],
    [p.journal.receipts[0].tx],
    [p.late.deposit],
  ])
    await assert.rejects(review(p.journal, { ...p, unexpected }, wasm, buyers, read), /reserve/)
  await assert.rejects(review(p.journal, { ...p, reserve: '1' }, wasm, buyers, read), /reserve/)
  await assert.rejects(reviewLate(p.close, p.journal.receipts[1].tx, wasm, read), /follow close/)
  await assert.rejects(verify({ ...p, unexpected: [p.late.deposit] }, wasm, read), /reserve/)
})
