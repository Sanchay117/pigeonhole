import { compareWorkflows, comparisonCsv, methods, names, summarize } from '../lib/comparison.ts'
import capture from '../proof/comparison-pretix.json'

const rows = compareWorkflows()
const group = process.argv.find((x) => x.startsWith('--group='))?.slice(8)
const selected = group ? rows.filter((row) => row.group === group) : rows
if (!selected.length)
  throw Error('Choose a group from ' + [...new Set(rows.map((r) => r.group))].join(', '))
const totals = Object.fromEntries(methods.map((m) => [names[m], summarize(selected, m)]))
if (process.argv.includes('--csv')) process.stdout.write(comparisonCsv(selected))
else if (process.argv.includes('--json'))
  console.log(JSON.stringify({ totals, rows: selected }, null, 2))
else {
  console.log(
    selected.length,
    'synthetic batches. Captured pretix',
    capture.pretix,
    'checkouts. No network requests.',
  )
  console.table(totals)
  console.log(
    'Follow-up counts batches with unresolved funds. Amounts in test USD. Returns are modeled.',
  )
  console.log(
    'Affected also includes batches with wrong or missed tickets. Each batch counts once.',
  )
  console.log('Use --csv for all decisions or --json for the original payments and scores.')
}
