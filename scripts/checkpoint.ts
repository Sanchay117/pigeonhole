// Persist public transaction intent before broadcast. Wallet keys never enter this file.
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
  existsSync,
  openSync,
  closeSync,
  fsyncSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Checkpoint } from '../lib/checkout.ts'
import type { OpenSession } from '../lib/testnet.ts'
import type { Invoice, Receipt } from '../lib/book.ts'

export type State = {
  path: string
  port: number
  offline: boolean
  atomic?: boolean
  checkpoint: Checkpoint
  address?: string
  provider?: string
  orders?: Invoice[]
  open?: OpenSession
  closing?: string
  refund?: string
  receipts?: Receipt[]
}
export function checkoutFile(
  name: string,
  offline: boolean,
  resume: boolean,
  root = '.local/shops',
) {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(name)) throw Error('Invalid session name')
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'state.json')
  if (existsSync(file) !== resume)
    throw Error('Choose a fresh session or explicitly resume the original one')
  const state: State = resume
    ? JSON.parse(readFileSync(file, 'utf8'))
    : { path: '/' + randomUUID() + '/', port: 0, offline, checkpoint: { confirmed: [] } }
  if (
    resume &&
    (state.offline !== offline ||
      !state.address ||
      !/^\/[0-9a-f-]{36}\/$/.test(state.path) ||
      !Number.isInteger(state.port) ||
      state.port < 1024 ||
      (!offline && !state.open) ||
      state.closing ||
      state.refund)
  )
    throw Error('Inspect session and pending payout. Automatic submission disabled.')
  function save() {
    const temp = join(dir, randomUUID())
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx', flush: true })
    renameSync(temp, file)
    const fd = openSync(dir, 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
  return { state, save }
}
