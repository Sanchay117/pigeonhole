// The parent can read the test shop. The signer gets an order-only socket.
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { serveOrders } from './feed.ts'
import { bridge } from './shop.ts'

import { capacity } from './review-pool.ts'
const buyers = capacity()
const external = process.argv.find((s) => s.startsWith('--feed='))?.slice(7)
const dir = await mkdtemp(join(tmpdir(), 'ph-'))
const socket = external ?? join(dir, 'orders.sock')
const feed = serveOrders(
  (ids, vault, treasury, refund) =>
    vault && treasury
      ? refund
        ? bridge('refund-ready', refund.route, vault, treasury, refund.close)
        : bridge('settlement', vault, treasury, ...ids)
      : bridge('enroll', ...ids),
  process.argv.includes('--resume'),
  buyers,
)
if (!external) {
  feed.listen(socket)
  await once(feed, 'listening')
}
const profile = process.argv.slice(2).find((arg) => /^--profile=[a-zA-Z0-9_-]{1,32}$/.test(arg))
const store = resolve('.local/reviewers')
if (profile) await mkdir(store, { recursive: true, mode: 0o700 })
const files = ['node_modules', 'scripts', 'lib', 'package.json', 'public/pigeonhole.wasm', dir]
const child = spawn(
  process.execPath,
  [
    '--permission',
    ...files.map((f) => '--allow-fs-read=' + resolve(f)),
    '--allow-fs-write=' + dir,
    ...(profile
      ? ['--allow-fs-read=' + join(store, profile.slice(10) + '.pem'), '--allow-fs-write=' + store]
      : []),
    'scripts/reviewer.ts',
    '--manual',
    '--strict',
    '--resolve',
    '--orders=' + socket,
    '--buyers=' + buyers,
    ...(process.argv.includes('--resume') ? ['--resume'] : []),
    ...(profile ? [profile] : []),
  ],
  { stdio: 'inherit', env: { PATH: process.env.PATH, TMPDIR: dir, HOME: dir } },
)
try {
  const [code] = await once(child, 'exit')
  process.exitCode = code ?? 1
} finally {
  if (!external) feed.close()
}
