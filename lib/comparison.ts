import fixture from '../examples/comparison.json'
import capture from '../proof/comparison-pretix.json'
import { inputs } from './comparison-input.ts'

export const methods = ['sheet', 'bank', 'routed'] as const
export type Method = (typeof methods)[number]
export const names = { sheet: 'Spreadsheet', bank: 'pretix bank transfer', routed: 'Pigeonhole' }
type Example = (typeof fixture.cases)[number]
export type Batch = Omit<Example, 'expected' | 'canceled' | 'payments'> & {
  payments: Example['payments'][number][]
  expected: string[]
  canceled: string[]
}
export type Observation = {
  bank: { paid: string[]; transactions: string[] }
  routed: { paid: string[]; decisions: string[] }
}

// This exact-reference rule is also implemented with SUMIFS in the workbook.
export function spreadsheet({ payments, canceled }: Pick<Batch, 'payments' | 'canceled'>) {
  const normalize = (ref: string) => ref.toUpperCase().replace(/[ -]/g, '')
  return fixture.orders
    .filter((order) => {
      const amount = payments
        .filter((p) => normalize(p.reference) === 'INK' + order.code)
        .reduce((n, p) => n + p.amount, 0)
      return !canceled.includes(order.key) && amount === order.due
    })
    .map((o) => o.key)
}

export function score(batch: Batch, paid: string[], returned = 0) {
  const { expected, canceled, payments } = batch
  for (const keys of [paid, expected, canceled]) {
    if (
      new Set(keys).size !== keys.length ||
      keys.some((k) => !fixture.orders.some((o) => o.key === k))
    )
      throw Error('Duplicate or unknown ticket in ' + batch.id)
  }
  if (expected.some((k) => canceled.includes(k))) throw Error('Invalid target list')
  const correct = paid.filter((k) => expected.includes(k)).length
  const gross = payments.reduce((s, p) => s + p.amount, 0)
  const applied = fixture.orders.reduce((s, o) => s + (paid.includes(o.key) ? o.due : 0), 0)
  const pending = gross - applied - returned
  if (![gross, applied, returned, pending].every((v) => Number.isSafeInteger(v) && v >= 0))
    throw Error('Invalid amounts in ' + batch.id)
  return {
    paid,
    correct,
    wrong: paid.length - correct,
    missed: expected.length - correct,
    followUp: Number(pending > 0),
    affected: Number(pending > 0 || correct !== paid.length || correct !== expected.length),
    gross,
    applied,
    returned,
    pending,
  }
}

export type Result = ReturnType<typeof score>
export type Row = Batch & { results: Record<Method, Result> }

export function compareWorkflows(
  record: {
    digest: string
    observations: Record<string, Observation>
  } = capture,
): Row[] {
  const { batches, digest } = inputs()
  const keys = new Set(batches.map((b) => b.id))
  if (
    record.digest !== digest ||
    keys.size !== batches.length ||
    Object.keys(record.observations).length !== keys.size
  )
    throw Error('Comparison inputs changed. Rerun the pretix experiment.')
  return fixture.cases.map((batch: Batch, i) => {
    const input = batches[i]
    const observed = record.observations[batch.id]
    if (
      !observed ||
      observed.bank.transactions.length !== input.payments.length ||
      observed.routed.decisions.length !== fixture.orders.length
    )
      throw Error('Incomplete pretix capture for ' + batch.id)
    const { states, returned, reserve, released } = input.settlement
    const confirmed = fixture.orders
      .filter((o, k) => states[k] === 'Matched' && !batch.canceled.includes(o.key))
      .map((o) => o.key)
    const routed = score(batch, observed.routed.paid, returned)
    if (
      confirmed.join() !== routed.paid.join() ||
      reserve + released !== routed.pending + routed.applied
    )
      throw Error('Inconsistent checkout or settlement for ' + batch.id)
    return {
      ...batch,
      results: {
        sheet: score(batch, spreadsheet(input)),
        bank: score(batch, observed.bank.paid),
        routed,
      },
    }
  })
}

export function summarize(rows: Row[], method: Method) {
  const totals = {
    correct: 0,
    wrong: 0,
    missed: 0,
    followUp: 0,
    affected: 0,
    gross: 0,
    applied: 0,
    returned: 0,
    pending: 0,
  }
  for (const row of rows) {
    for (const key of Object.keys(totals) as (keyof typeof totals)[])
      totals[key] += row.results[method][key]
  }
  return totals
}

export function comparisonCsv(rows: Row[]) {
  const lines = [
    [
      'case',
      'group',
      'method',
      'intended',
      'paid',
      'correct',
      'wrong',
      'missed',
      'follow_up',
      'affected',
      'gross_usd',
      'applied_usd',
      'returned_usd',
      'pending_usd',
      'scenario',
      'canceled',
      'payments_in_order',
    ],
  ]
  for (const row of rows)
    for (const m of methods) {
      const r = row.results[m]
      lines.push([
        row.id,
        row.group,
        names[m],
        row.expected.join(' '),
        r.paid.join(' '),
        ...[
          r.correct,
          r.wrong,
          r.missed,
          r.followUp,
          r.affected,
          r.gross,
          r.applied,
          r.returned,
          r.pending,
        ].map(String),
        row.name,
        row.canceled.join(' '),
        row.payments
          .map((p) =>
            [
              p.sender,
              '$' + p.amount,
              p.reference || '(no reference)',
              p.route ? '#' + p.route : '(no route)',
            ].join(' / '),
          )
          .join(' | '),
      ])
    }
  return (
    lines
      .map((line) => line.map((x) => '"' + x.replaceAll('"', '""') + '"').join(','))
      .join('\r\n') + '\r\n'
  )
}
