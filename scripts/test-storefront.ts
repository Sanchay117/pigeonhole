// Run the browser wallet and loopback service together. Never connect to a desk.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'

for (const mode of [[], ['--finish'], ['--atomic']]) {
  const shop = spawn(
    process.execPath,
    ['--import', 'tsx', 'scripts/storefront.ts', '--offline', ...mode],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  const timeout = setTimeout(() => shop.kill(), 45000)
  try {
    const lines = createInterface({ input: shop.stdout })
    let tested = false
    for await (const line of lines) {
      if (!line.startsWith('http://127.0.0.1:')) continue
      const test = spawn(
        process.execPath,
        ['--import', 'tsx', 'scripts/check-storefront.ts', line, ...mode],
        { stdio: 'inherit' },
      )
      const [status] = await once(test, 'exit')
      assert.equal(status, 0)
      tested = true
      break
    }
    assert.ok(tested, 'Offline storefront did not start')
  } finally {
    clearTimeout(timeout)
    shop.kill()
  }
}
