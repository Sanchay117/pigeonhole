import { watcher } from '../lib/discovery.ts'
import { money } from '../lib/book.ts'
const read = watcher(process.argv[2] ?? '')
do {
  const { book, closed, outside, first, latest, reserved } = await read()
  console.log(
    'Event window',
    first,
    latest,
    closed ? 'Closed' : 'Open',
    book.code,
    'reserve',
    money(reserved),
  )
  console.table(
    book.rows.map((r) => ({ route: r.id, due: r.due, received: money(r.paid), state: r.state })),
  )
  console.log(
    book.transfers.length,
    'credits in book',
    book.review.length,
    'unassigned',
    book.digest,
  )
  for (const c of outside) console.log('Outside closed book', money(c.amount), book.code, c.tx)
  if (!process.argv.includes('--watch')) break
  await new Promise((resolve) => setTimeout(resolve, 7000))
} while (true)
