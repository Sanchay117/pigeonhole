import { createServer, connect } from 'node:net'
import { createInterface } from 'node:readline'
import type { Draft } from '../lib/checkout.ts'

export type ReadOrders = (
  ids: string[],
  vault?: string,
  treasury?: string,
  refund?: { route: string; close: string },
) => Promise<Draft[]>

// A station can enroll exactly one synthetic cart. No state changes, arbitrary
// database lookups, payment secrets, customer information or free-form commands.
export function orderFeed(read: ReadOrders, allowRestore = false) {
  let enrolled: string[] | undefined
  let busy = false
  return async ({
    ids,
    vault,
    treasury,
    refund,
  }: {
    ids: string[]
    vault?: string
    treasury?: string
    refund?: { route: string; close: string }
  }) => {
    if (
      busy ||
      !Array.isArray(ids) ||
      ids.length !== 2 ||
      ids.some((id) => typeof id !== 'string' || !/^[1-9]\d{0,15}$/.test(id)) ||
      ids[0] === ids[1]
    )
      throw Error('Expected two test payment IDs')
    if (enrolled && enrolled.join() !== ids.join()) throw Error('Different cart')
    if (vault !== undefined || treasury !== undefined) {
      if (
        (!enrolled && !allowRestore) ||
        typeof vault !== 'string' ||
        typeof treasury !== 'string' ||
        !/^C[A-Z2-7]{55}$/.test(vault) ||
        !/^G[A-Z2-7]{55}$/.test(treasury)
      )
        throw Error('Expected an enrolled checkout')
    }
    if (
      refund !== undefined &&
      (!enrolled ||
        !vault ||
        !treasury ||
        !refund ||
        !ids.includes(refund.route) ||
        typeof refund.close !== 'string' ||
        !/^[a-f0-9]{64}$/.test(refund.close))
    )
      throw Error('Invalid refund request')
    busy = true
    try {
      const rows = await read(ids, vault, treasury, refund)
      if (rows.length !== (refund ? 1 : 2)) throw Error('Missing order')
      enrolled = [...ids]
      return rows.map(({ ref, amount, address, canceled }) => {
        if (canceled !== undefined && (!vault || canceled !== true))
          throw Error('Invalid cancellation')
        return { ref, amount, address, ...(canceled ? { canceled } : {}) }
      })
    } finally {
      busy = false
    }
  }
}
export function orderPool(read: ReadOrders, allowRestore = false, limit = 1) {
  const queries = new Map<string, ReturnType<typeof orderFeed>>()
  return async (request: Parameters<ReturnType<typeof orderFeed>>[0]) => {
    if (
      !Array.isArray(request.ids) ||
      request.ids.length !== 2 ||
      request.ids.some((id) => typeof id !== 'string' || !/^[1-9]\d{0,15}$/.test(id))
    )
      throw Error('Invalid routes')
    const key = request.ids.join(',')
    const active = queries.get(key)
    if (active) return active(request)
    if (
      queries.size >= limit ||
      [...queries.keys()].some((pair) => pair.split(',').some((id) => request.ids.includes(id)))
    )
      throw Error('Different or overlapping cart')
    const query = orderFeed(read, allowRestore)
    queries.set(key, query)
    try {
      return await query(request)
    } catch (e) {
      queries.delete(key)
      throw e
    }
  }
}
export function serveOrders(read: ReadOrders, allowRestore = false, limit = 1) {
  const query = orderPool(read, allowRestore, limit)
  return createServer((socket) => {
    socket.on('error', () => {}).setTimeout(30000, () => socket.destroy())
    let raw = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 1024) return socket.destroy()
      if (!raw.includes('\n')) return
      socket.pause()
      Promise.resolve()
        .then(() => query(JSON.parse(raw)))
        .then(
          (rows) => socket.end(JSON.stringify({ rows }) + '\n'),
          () => socket.end('{"error":"Order check refused"}\n'),
        )
    })
  })
}
export function readFeed(path: string): ReadOrders {
  return async (ids, vault, treasury, refund) => {
    const socket = connect(path)
    socket.setTimeout(35000, () => socket.destroy(Error('Order source unavailable')))
    try {
      const lines = createInterface({ input: socket })
      socket.write(JSON.stringify({ ids, vault, treasury, refund }) + '\n')
      for await (const line of lines) {
        const result = JSON.parse(line)
        if (!Array.isArray(result.rows)) throw Error('Order check refused')
        return result.rows
      }
      throw Error('Order source disconnected')
    } finally {
      socket.destroy()
    }
  }
}
