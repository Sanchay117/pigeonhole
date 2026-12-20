import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline/promises'
import type { Readable, Writable } from 'node:stream'
import { createReviewer } from '../lib/reviewer.ts'

import { profileKey } from './profile.ts'
const manual = process.argv.includes('--manual')
const profile = process.argv.find((a) => a.startsWith('--profile='))
const key = manual && profile ? await profileKey(profile.slice(10)) : undefined
const prompt = manual
  ? createInterface({ input: process.stdin, output: process.stdout })
  : undefined
const review = createReviewer(
  await readFile('public/pigeonhole.wasm'),
  async (description) =>
    !prompt || (await prompt.question(description + '\nType yes to approve > ')).trim() === 'yes',
  undefined,
  key,
)
async function serve(input: Readable, output: Writable) {
  for await (const line of createInterface({ input })) {
    try {
      if (line.length > 256000) throw Error('Request too large')
      const result = await review(JSON.parse(line))
      output.write(JSON.stringify(result) + '\n')
    } catch (err) {
      output.write(JSON.stringify({ error: String(err) }) + '\n')
    }
  }
}
if (manual) {
  const dir = await mkdtemp(join(tmpdir(), 'pg-'))
  const path = join(dir, 'desk.sock')
  let active = false
  const server = createServer((socket) => {
    if (active) {
      socket.end(JSON.stringify({ error: 'Reviewer busy' }) + '\n')
      return
    }
    active = true
    serve(socket, socket)
      .catch(console.error)
      .finally(() => {
        active = false
      })
  })
  server.listen(path, async () => {
    console.log('Testnet reviewer', (await review({ action: 'identify' })).reviewer)
    console.log(
      'Keep this terminal open. In a second terminal use\nnpm run demo -- --usdc --desk=' + path,
    )
  })
  prompt!.on('close', () => {
    server.close()
    process.exitCode = 0
  })
} else await serve(process.stdin, process.stdout)
