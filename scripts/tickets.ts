import { readFile } from 'node:fs/promises'
import { orderCsv, compareTickets, ticketCsv } from '../lib/tickets.ts'
import { recoverAny, horizon, type Read } from '../lib/verify.ts'

const json = async (path: string) => JSON.parse(await readFile(path, 'utf8'))
const [mode = 'example', eventFile, originalFile, newFile, hash] = process.argv.slice(2)
const example = mode === 'example'
const base = 'examples/pretix/'
if (
  !example &&
  (!(eventFile && originalFile) || !(mode === 'plan' || (mode === 'check' && newFile && hash)))
)
  throw Error('Use plan EVENT ORDERS or check EVENT ORIGINAL LATEST CLOSE_OR_REFUND_HASH')
const [event, original] = await Promise.all([
  json(example ? base + 'event.json' : eventFile),
  json(example ? base + 'orders.json' : originalFile),
])
if (mode === 'plan') {
  process.stdout.write(orderCsv(event, original))
} else {
  const [latest, wasm, fixture] = await Promise.all([
    json(example ? base + 'latest.json' : newFile),
    readFile('public/pigeonhole.wasm'),
    example ? json('tests/horizon-fdb78ba4.json') : undefined,
  ])
  const read: Read = example ? async (id, s = '') => fixture[id + s] : horizon
  const { book } = await recoverAny(
    example ? 'fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25' : hash,
    wasm,
    read,
  )
  console.error(
    example
      ? 'Offline example. Synthetic pretix orders and recorded testnet transactions.'
      : 'Testnet receipt verified. Keep this review list private.',
  )
  process.stdout.write(ticketCsv(compareTickets(event, original, latest, book)))
}
