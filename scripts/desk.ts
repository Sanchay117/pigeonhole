import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { createInterface } from 'node:readline'
import { ReviewChanged } from '../lib/settlement.ts'
import type { RequestReview } from '../lib/reviewer.ts'

export const deskPath = process.argv.find((s) => s.startsWith('--desk='))?.slice(7)
export async function withReviewer<T>(run: (request: RequestReview) => Promise<T>) {
  const server = deskPath ? connect(deskPath) : undefined
  const child = server
    ? undefined
    : spawn(process.execPath, ['--import', 'tsx', 'scripts/reviewer.ts'], {
        stdio: ['pipe', 'pipe', 'inherit'],
      })
  if (server)
    await new Promise<void>((resolve, reject) => {
      server.once('connect', resolve)
      server.once('error', reject)
    })
  const input = server ?? child!.stdout
  const output = server ?? child!.stdin
  const rl = createInterface({ input })
  const lines = rl[Symbol.asyncIterator]()
  const request: RequestReview = async (message) => {
    if (output.destroyed || output.writableEnded || input.readableEnded)
      throw Error('Reviewer disconnected')
    output.write(JSON.stringify(message) + '\n')
    const reply = await lines.next()
    if (reply.done) throw Error('Reviewer disconnected')
    const result = JSON.parse(reply.value)
    if (result.error && result.changed === true && message.action === 'close')
      throw new ReviewChanged(result.error)
    if (result.error) throw Error(result.error)
    return result
  }
  try {
    return await run(request)
  } finally {
    rl.close()
    output.end()
    child?.kill()
  }
}
