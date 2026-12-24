import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export async function bridge(...args: string[]) {
  const { stdout } = await promisify(execFile)(
    '.local/pretix-env/bin/python',
    ['integration/bridge.py', ...args],
    {
      timeout: 120000,
      env: {
        ...process.env,
        DYLD_FALLBACK_LIBRARY_PATH: process.env.DYLD_FALLBACK_LIBRARY_PATH ?? '/opt/homebrew/lib',
      },
    },
  )
  return JSON.parse(stdout)
}
