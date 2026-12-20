import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { reconcile, type Receipt } from '../lib/book.ts'
import usd from '../proof/run-d12f95f3.json'
import max from '../proof/run-2c60bfa3.json'
import wrong from '../proof/run-52497648.json'

// Sample real XDR bytes with synthetic IDs. The oracle knows the original
// amounts and routes independently of the decoder. Never submit these cases.
const seed = 0x50484f4c
let state = seed
function random(limit: number) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0
  return Math.floor((state * limit) / 2 ** 32)
}
const cases = 10000
const counts = {
  exact: 0,
  partial: 0,
  excess: 0,
  open: 0,
  unknown: 0,
  untagged: 0,
  duplicateImports: 0,
  repeatedPayments: 0,
  wrongAsset: 0,
  wrongTill: 0,
  splitMatches: 0,
}
const errors: { case: number; error: string }[] = []
const digest = createHash('sha256')
const timings: number[] = []
const started = performance.now()
for (let i = 0; i < cases; i++) {
  try {
    const dollars = i % 2 === 0
    const j = (dollars ? usd : max).journal
    const routes = dollars
      ? [4102, 4101, 4103, 4103, null]
      : Array.from({ length: 20 }, (_, n) => 1020 - n)
    const prices = dollars ? [12, 12, 6, 12, 12] : Array(20).fill(1)
    const totals = new Map<number, number>()
    const hits = new Map<number, number>()
    const receipts: Receipt[] = []
    let total = 0
    let exceptions = 0
    const invoices = j.invoices
      .filter(() => random(6) !== 0)
      .map((row) => ({ ...row, due: String(dollars ? [6, 12, 18, 24][random(4)] : 1 + random(3)) }))
    if (!invoices.length) invoices.push(j.invoices[0])
    const count = 1 + random(20)
    for (let k = 0; k < count; k++) {
      const pick = random(routes.length),
        route = routes[pick]
      let rec = j.receipts[pick]
      const fault = random(14)
      if (fault === 0) {
        counts.wrongAsset++
        rec = (dollars ? max : usd).journal.receipts[0]
      } else if (fault === 1 && dollars) {
        counts.wrongTill++
        rec = wrong.journal.receipts[1]
      } else {
        total += prices[pick]
        if (route === null) {
          counts.untagged++
          exceptions++
        } else if (!invoices.some((o) => Number(o.id) === route)) {
          counts.unknown++
          exceptions++
        } else {
          if (hits.has(route)) counts.repeatedPayments++
          hits.set(route, (hits.get(route) ?? 0) + 1)
          totals.set(route, (totals.get(route) ?? 0) + prices[pick])
        }
      }
      const r = { ...rec, tx: (i * 21 + k + 1).toString(16).padStart(64, '0') }
      receipts.push(r)
      if (random(6) === 0) {
        receipts.push(r)
        counts.duplicateImports++
      }
    }
    const before = performance.now()
    const book = reconcile({ ...j, invoices, receipts })
    timings.push(performance.now() - before)
    let pay = 0
    for (const invoice of invoices) {
      const n = Number(invoice.id),
        paid = totals.get(n) ?? 0,
        due = Number(invoice.due)
      const state =
        paid === 0 ? 'Open' : paid === due ? 'Matched' : paid < due ? 'Partial' : 'Excess'
      if (state === 'Matched') {
        counts.exact++
        pay += due
        if (hits.get(n)! > 1) counts.splitMatches++
      }
      if (state === 'Partial') counts.partial++
      if (state === 'Excess') counts.excess++
      if (state === 'Open') counts.open++
      const row = book.rows.find((r) => r.id === invoice.id)
      if (row?.state !== state || row.paid !== BigInt(paid) * 10000000n)
        throw Error('Incorrect invoice ' + invoice.id)
    }
    if (
      book.release !== BigInt(pay) * 10000000n ||
      book.retained !== BigInt(total - pay) * 10000000n ||
      book.review.length !== exceptions
    )
      throw Error('Payout, exceptions or conservation')
    if (
      reconcile({ ...j, invoices: invoices.reverse(), receipts: receipts.reverse() }).digest !==
      book.digest
    )
      throw Error('Order changed digest')
    digest.update(book.digest)
  } catch (error) {
    errors.push({ case: i, error: String(error) })
  }
}
const elapsedMs = Math.round(performance.now() - started)
timings.sort((a, b) => a - b)
const percentile = (n: number) => Number(timings[Math.ceil(timings.length * n) - 1]?.toFixed(3))
const result = {
  method:
    'Synthetic XDR resampling, 50% USDC and 50% XLM. Decoder and allocation only. No live requests.',
  seed,
  cases,
  passed: cases - errors.length,
  failed: errors.length,
  errors: errors.slice(0, 25),
  counts,
  resultSHA256: digest.digest('hex'),
  measurement: {
    node: process.version,
    platform: process.platform + ' ' + process.arch,
    elapsedMs,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  },
}
console.log(JSON.stringify(result, null, 2))
if (process.argv.includes('--save'))
  await writeFile('proof/benchmark.json', JSON.stringify(result, null, 2) + '\n')
if (errors.length) process.exitCode = 1
if (process.argv.includes('--compare')) {
  const reference = JSON.parse(await readFile('proof/benchmark.json', 'utf8'))
  if (
    result.resultSHA256 !== reference.resultSHA256 ||
    JSON.stringify(result.counts) !== JSON.stringify(reference.counts)
  )
    throw Error('Benchmark results changed')
  console.log('Matched recorded digest and case counts.')
}
