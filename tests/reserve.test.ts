import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { verify, recoverAny, review, reviewLate, type Read } from '../lib/verify.ts'
import { stroops } from '../lib/book.ts'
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
  await review(p.journal, p, wasm, buyers, read, true)
})
test('missing, repeated, enrolled or later deposits cannot justify a reserve', async () => {
  for (const unexpected of [
    [],
    [...p.unexpected, ...p.unexpected],
    [p.journal.receipts[0].tx],
    [p.late.deposit],
  ])
    await assert.rejects(
      review(p.journal, { ...p, unexpected }, wasm, buyers, read, true),
      /reserve/,
    )
  await assert.rejects(
    review(p.journal, { ...p, reserve: '1' }, wasm, buyers, read, true),
    /reserve/,
  )
  await assert.rejects(reviewLate(p.close, p.journal.receipts[1].tx, wasm, read), /follow close/)
  await assert.rejects(verify({ ...p, unexpected: [p.late.deposit] }, wasm, read), /reserve/)
})
