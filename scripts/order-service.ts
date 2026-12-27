// This process owns the test database. It only serves narrow, read-only
// order queries on a private Unix socket. No reviewer key is loaded.
import { mkdtemp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serveOrders } from './feed.ts'
import { bridge } from './shop.ts'
import { capacity } from './review-pool.ts'
const socket = join(await mkdtemp(join(tmpdir(), 'ph-orders-')), 'orders.sock')
const feed = serveOrders(
  (ids, vault, treasury, refund) =>
    vault && treasury
      ? refund
        ? bridge('refund-ready', refund.route, vault, treasury, refund.close)
        : bridge('settlement', vault, treasury, ...ids)
      : bridge('enroll', ...ids),
  process.argv.includes('--resume'),
  capacity(),
)
feed.listen(socket, () => console.log('Order feed', socket))
