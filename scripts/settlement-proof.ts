import { readFile } from 'node:fs/promises'
import { checkSettlement } from '../lib/settlement-proof.ts'
import { verifyPurchase, purchase } from '../lib/atomic-proof.ts'
import { horizon } from '../lib/verify.ts'
import report from '../proof/settlement-atomic.json'
const live = process.argv.includes('--live')
const wasm = await readFile('public/pigeonhole.wasm')
const read = live ? horizon : undefined
const proof = await checkSettlement(wasm, read)
await verifyPurchase(wasm, read)
console.log(live ? 'Live Stellar testnet Horizon' : 'Saved Stellar testnet responses')
console.log('W / one buyer signature, two 12 USDC credits, joint 24 USDC close /', purchase)
console.log('M / one atomic payment, 2 of 2 payout,', proof.timing.total, 'seconds')
console.log(
  'W / separate Varial purchase /',
  proof.signatures,
  'buyer signatures,',
  proof.rejections,
  'signed rejection count',
)
console.log(
  'Separate late return /',
  proof.amount,
  'USDC to',
  proof.payer,
  'with reviewer',
  proof.reviewer,
)
console.log(
  'Adjusted close verified / 26 USDC received, 12 released, 14 returned. A confirmed once, B canceled in the local import.',
  proof.adjustment.close,
)
console.log('Shop', proof.shop, 'absent from return signatures')
console.log('Synthetic paired pretix cases / confirmed seats, unresolved USDC')
console.table(
  Object.entries(report.cases).map(([caseId, { M, W }]) => ({
    caseId,
    M: M.paid.join('') || 'none',
    W: W.paid.join('') || 'none',
    pendingM: M.unresolved,
    pendingW: W.unresolved,
  })),
)
