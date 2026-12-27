import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline/promises'
import type { Readable, Writable } from 'node:stream'
import { createReviewer } from '../lib/reviewer.ts'

import { Keypair } from '@stellar/stellar-sdk/base'
import { ReviewChanged } from '../lib/settlement.ts'
import { strictReviewer } from '../lib/strict-reviewer.ts'
import { recover, review as verifyProposal } from '../lib/verify.ts'
import { watcher } from '../lib/discovery.ts'
import { readFeed } from './feed.ts'
import { bridge } from './shop.ts'
import { capacity, reviewPool, sequentialConsent } from './review-pool.ts'
import { profileKey } from './profile.ts'
const manual = process.argv.includes('--manual')
const profile = process.argv.find((a) => a.startsWith('--profile='))
const strict = process.argv.includes('--strict')
if (strict && !manual) throw Error('Strict checkout requires a separate approval terminal')
const orders = process.argv.find((a) => a.startsWith('--orders='))?.slice(9)
if (orders) {
  if (
    !strict ||
    !process.permission ||
    process.permission.has('child') ||
    process.permission.has('fs.read', process.cwd() + '/.local/pretix-data/db.sqlite3')
  )
    throw Error('Expected a restricted reviewer')
  console.log('Restricted signer. Direct database access and child processes denied.')
}
const buyers = capacity()
if (buyers > 1 && !orders) throw Error('Use the isolated station for concurrent buyers')
if (profile && process.argv.includes('--resume'))
  await readFile(join('.local/reviewers', profile.slice(10) + '.pem'))
const key = manual && profile ? await profileKey(profile.slice(10)) : Keypair.random()
const prompt = manual
  ? createInterface({ input: process.stdin, output: process.stdout })
  : undefined
const wasm = await readFile('public/pigeonhole.wasm')
const question = sequentialConsent((text) => prompt!.question(text))
function createSession() {
  const base = createReviewer(
    wasm,
    async (description) =>
      !prompt || (await question(description + '\nType yes to approve > ')).trim() === 'yes',
    undefined,
    key,
  )
  const review = strict
    ? strictReviewer(
        key,
        base,
        orders
          ? readFeed(orders)
          : (ids, vault, treasury, refund) =>
              vault && treasury
                ? refund
                  ? bridge('refund-ready', refund.route, vault, treasury, refund.close)
                  : bridge('settlement', vault, treasury, ...ids)
                : bridge('enroll', ...ids),
        (vault) => watcher(vault)(),
        process.argv.includes('--resolve')
          ? async (description) =>
              (await question(description + '\nType resolve to review the close > ')).trim() ===
              'resolve'
          : undefined,
        async (close) => {
          const { journal, book, index } = await recover(close, wasm)
          return { vault: journal.vault, digest: book.digest, reviewer: index.reviewer }
        },
        async (till, index, policy) => {
          await verifyProposal(till.journal, index, wasm, new Set(policy.buyers), undefined, true)
        },
      )
    : base
  return review
}
const single = buyers === 1 ? createSession() : undefined
const connect = reviewPool(
  buyers,
  createSession,
  async (close) => (await recover(close, wasm)).journal.vault,
)
async function serve(input: Readable, output: Writable) {
  const review = single ?? connect()
  for await (const line of createInterface({ input })) {
    try {
      if (line.length > 256000) throw Error('Request too large')
      const result = await review(JSON.parse(line))
      output.write(JSON.stringify(result) + '\n')
    } catch (err) {
      if (strict) console.log('Refused', String(err))
      output.write(
        JSON.stringify({ error: String(err), changed: err instanceof ReviewChanged }) + '\n',
      )
    }
  }
}
if (manual) {
  const dir = await mkdtemp(join(tmpdir(), 'pg-'))
  const path = join(dir, 'desk.sock')
  let active = 0
  const server = createServer((socket) => {
    if (active >= buyers) {
      socket.end(JSON.stringify({ error: 'Reviewer busy' }) + '\n')
      return
    }
    active++
    serve(socket, socket)
      .catch(console.error)
      .finally(() => {
        active--
      })
  })
  server.listen(path, async () => {
    if (orders) console.log('For browser checkout run npm run storefront -- --desk=' + path)
    console.log('Testnet reviewer', key.publicKey())
    console.log(
      (strict
        ? 'Keep this terminal open. In a second terminal use\nnpm run checkout:wallet -- --desk='
        : 'Keep this terminal open. In a second terminal use\nnpm run demo -- --usdc --desk=') +
        path,
    )
  })
  prompt!.on('close', () => {
    server.close()
    process.exitCode = 0
  })
} else await serve(process.stdin, process.stdout)
