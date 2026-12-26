import current from '../proof/current-trial.json'
import gates from '../proof/strict-trial.json'
import trials from '../examples/checkout-trial.json'
import capture from '../proof/checkout-trial.json'
import { score } from './comparison.ts'
import { trialInputs, arms, type Arm } from './trial-input.ts'

export const trialLabels = {
  bank: 'pretix bank import',
  checked: 'Checked reference + pretix',
  routed: 'Pigeonhole + pretix',
}
type Capture = {
  digest: string
  observations: Record<string, { paid: string[]; transactions?: string[]; decisions?: string[] }>
  importMs: Record<string, number[][]>
}
export function trialRows(
  abandon: boolean | number = false,
  record: Capture = capture,
  resolve = true,
  adjusted = false,
) {
  const { digest, batches, orders } = trialInputs()
  if (record.digest !== digest || Object.keys(record.observations).length !== batches.length)
    throw Error('Unexpected checkout trial inputs')
  const blocked = batches.filter((b) => b.blocked && b.arm === 'routed').map((b) => b.id)
  const count = typeof abandon === 'boolean' ? (abandon ? blocked.length : 0) : abandon
  if (!Number.isInteger(count) || count < 0 || count > blocked.length)
    throw Error('Invalid abandonment count')
  const dropped = new Set(blocked.slice(0, count).map((id) => id.slice(0, -'-routed'.length)))
  return batches.map((b, i) => {
    const observed = record.observations[b.id]
    const ms = record.importMs[b.id]
    const [id, name] = trials[Math.floor(i / arms.length)]
    const expected = orders.map((o) => o.key).filter((k) => !b.canceled.includes(k))
    const routed = b.arm === 'routed'
    if (
      !observed ||
      ms?.length !== 3 ||
      ms.some((r) => r.length !== 2 || r.some((x) => !Number.isFinite(x) || x < 0))
    )
      throw Error('Missing trial evidence')
    if (routed) {
      const matched = orders.filter(
        (o, i) => b.settlement.states[i] === 'Matched' && !b.canceled.includes(o.key),
      )
      if (
        observed.decisions?.length !== orders.length ||
        matched.map((o) => o.key).join() !== observed.paid.join()
      )
        throw Error('Wrong seat confirmation')
    } else if (observed.transactions?.length !== b.payments.length) throw Error('Missing bank rows')
    const original = routed ? gates[b.id as keyof typeof gates] : undefined
    if (
      routed &&
      (!original ||
        original.paid.join() !== observed.paid.join() ||
        original.returned !== b.settlement.returned ||
        original.states.join() !== b.settlement.states.join())
    )
      throw Error('Strict preflight capture disagrees with import')
    const rerun = routed && adjusted ? current[b.id as keyof typeof current] : undefined
    if (
      routed &&
      adjusted &&
      (!rerun ||
        rerun.id !== b.id ||
        rerun.states.length !== orders.length ||
        rerun.paid.join() !==
          orders
            .filter((o, n) => rerun.states[n] === 'Matched' && !b.canceled.includes(o.key))
            .map((o) => o.key)
            .join())
    )
      throw Error('Missing or invalid adjusted trial capture')
    const gate = rerun ?? original
    const left = dropped.has(id) && b.blocked
    const exception = !!gate && gate.gate !== 'ready' && !left
    const held = exception && !resolve
    const batch = {
      ...b,
      payments: left ? [] : b.payments,
      expected,
      name,
      group: 'Checkout',
      note: name,
    }
    const result = score(
      batch,
      left || held ? [] : (gate?.paid ?? observed.paid),
      left || held ? 0 : (gate?.returned ?? 0),
    )
    return {
      id,
      name,
      arm: b.arm,
      blocked: b.blocked,
      abandoned: left,
      gate: left ? 'abandoned' : (gate?.gate ?? 'bank'),
      held,
      exception,
      review: exception || result.pending > 0 || result.wrong > 0,
      retry: !held && result.missed > 0,
      ms: left || held || rerun ? [] : ms,
      ...result,
    }
  })
}
export type TrialRow = ReturnType<typeof trialRows>[number]
export function trialTotals(rows: TrialRow[], arm: Arm) {
  const selected = rows.filter((r) => r.arm === arm)
  const values = selected.flatMap((r) => r.ms.map((sample) => sample[0])).sort((a, b) => a - b)
  const sum = (
    key:
      | 'blocked'
      | 'correct'
      | 'wrong'
      | 'missed'
      | 'review'
      | 'retry'
      | 'affected'
      | 'pending'
      | 'returned'
      | 'gross'
      | 'abandoned',
  ) => selected.reduce((n, r) => n + Number(r[key]), 0)
  return {
    method: trialLabels[arm],
    blocked: sum('blocked'),
    abandoned: sum('abandoned'),
    correct: sum('correct'),
    wrong: sum('wrong'),
    missed: sum('missed'),
    review: sum('review'),
    retry: sum('retry'),
    either: sum('affected'),
    received: sum('gross'),
    returned: sum('returned'),
    unresolved: sum('pending'),
    medianMs: !values.length
      ? null
      : +((values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2).toFixed(1),
    p95Ms: !values.length ? null : +values[Math.ceil(values.length * 0.95) - 1].toFixed(1),
  }
}
export function trialCsv(rows: TrialRow[]) {
  const lines = [
    [
      'case',
      'arm',
      'blocked',
      'abandoned',
      'correct',
      'wrong',
      'missed',
      'review',
      'repurchase',
      'gate',
      'held',
      'exception',
      'received',
      'returned',
      'pending',
      'first_import_ms',
      'repeat_import_ms',
    ],
  ]
  for (const r of rows)
    lines.push(
      [
        r.id,
        r.arm,
        r.blocked,
        r.abandoned,
        r.correct,
        r.wrong,
        r.missed,
        r.review,
        r.retry,
        r.gate,
        r.held,
        r.exception,
        r.gross,
        r.returned,
        r.pending,
        ...[0, 1].map((i) => r.ms.map((a) => a[i]).join(' ')),
      ].map(String),
    )
  return lines.map((row) => row.join(',')).join('\r\n') + '\r\n'
}
