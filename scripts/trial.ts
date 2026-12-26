import { trialRows, trialTotals, trialCsv } from '../lib/trial.ts'
import { arms, checkTrialDrafts } from '../lib/trial-input.ts'

await checkTrialDrafts()
const rows = trialRows(
  process.argv.includes('--abandon'),
  undefined,
  !process.argv.includes('--hold'),
  process.argv.includes('--current'),
)
if (process.argv.includes('--csv')) process.stdout.write(trialCsv(rows))
else console.table(arms.map((arm) => trialTotals(rows, arm)))
