import { Address, Contract, nativeToScVal, xdr } from '@stellar/stellar-sdk/base'
import { Buffer } from 'buffer'
import { credits, reconcile, stroops, xlm, type Invoice, type Journal } from './book.ts'

export type Index = {
  upload: string
  deploy: string
  reviewer: string
  reserve?: string
  unexpected?: string[]
}
export const addr = (s: string) => new Address(s).toScVal()
export const i128 = (amount: bigint) => nativeToScVal(amount, { type: 'i128' })
export const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
const u64 = (id: string) => nativeToScVal(BigInt(id), { type: 'u64' })
const vector = (a: xdr.ScVal[]) => xdr.ScVal.scvVec(a)
function bytes(s: string) {
  if (!/^[0-9a-f]{64}$/.test(s)) throw Error('Invalid hash')
  return nativeToScVal(Buffer.from(s, 'hex'), { type: 'bytes' })
}

export function constructorArgs(
  treasury: string,
  reviewer: string,
  orders: Invoice[],
  asset = xlm,
) {
  return [
    addr(asset),
    addr(treasury),
    addr(reviewer),
    vector(
      orders.map((o) => vector([u64(o.id), i128(stroops(o.due)), xdr.ScVal.scvString(o.ref)])),
    ),
  ]
}
// A one-payment settlement has no nonempty stale prefix to simulate.
export function staleCloseOp(j: Journal, index: Index) {
  return j.receipts.length === 1
    ? undefined
    : closeOp({ ...j, receipts: j.receipts.slice(0, -1) }, index)
}
export function closeOp(j: Journal, index: Index) {
  const book = reconcile(j)
  const seen = new Set<string>()
  if (!j.receipts.length || j.receipts.length > 20 || j.batch !== 0)
    throw Error('Expect one window of 1 to 20 deposits')
  // The contract expects any atomic group before standalone credits.
  const groups = j.receipts.map((r) => ({ r, cs: credits(j.vault, r, book.asset) }))
  if (book.transfers.length > 20 || groups.filter((g) => g.cs.length > 1).length > 1)
    throw Error('Invalid cart or deposit count')
  const payments = groups
    .sort((a, b) => b.cs.length - a.cs.length)
    .flatMap(({ r, cs }) => {
      if (!cs.length || seen.has(r.tx)) throw Error('Expected one credit per unique transfer')
      if (
        cs.length > 1 &&
        (cs.length !== j.invoices.length ||
          cs.some(
            (c, i) =>
              c.from !== cs[0].from ||
              c.id !== j.invoices[i].id ||
              c.amount !== stroops(j.invoices[i].due),
          ))
      )
        throw Error('Incomplete or reordered cart')
      seen.add(r.tx)
      return cs.map((c) =>
        vector([
          bytes(c.tx),
          addr(c.from),
          c.id === null ? xdr.ScVal.scvVoid() : u64(c.id),
          i128(c.amount),
        ]),
      )
    })
  const reserve = BigInt(index.reserve ?? '0')
  if (reserve < 0n) throw Error('Invalid reserve')
  if (j.canceled !== undefined && reserve) throw Error('Cannot adjust reserved deposits')
  return new Contract(j.vault).call(
    j.canceled !== undefined ? 'adjust' : reserve ? 'segregate' : 'close',
    bytes(index.upload),
    bytes(index.deploy),
    vector(payments),
    bytes(book.digest),
    ...(j.canceled !== undefined ? [vector(j.canceled.map(u64))] : reserve ? [i128(reserve)] : []),
  )
}
export function cancelOp(vault: string, close: string, route: string, digest: string) {
  return new Contract(vault).call('cancel', bytes(close), u64(route), bytes(digest))
}

export function lateOp(
  vault: string,
  close: string,
  deposit: string,
  payer: string,
  amount: bigint,
  digest: string,
  held = false,
) {
  return new Contract(vault).call(
    held ? 'reclaim' : 'late',
    bytes(close),
    bytes(deposit),
    addr(payer),
    i128(amount),
    bytes(digest),
  )
}

export function invocation(op: xdr.Operation) {
  if (op.body.type !== 'invokeHostFunction') throw Error('Expected host function')
  return op.body.value.hostFunction
}

export function checkAuthorization(
  entries: xdr.SorobanAuthorizationEntry[],
  fn: xdr.HostFunction,
  reviewer: string,
  merchantDebit?: xdr.Operation,
) {
  if (fn.type !== 'hostFunctionTypeInvokeContract' || entries.length !== 2)
    throw Error('Unexpected authorization request')
  let hasSource = false,
    hasReviewer = false
  for (const entry of entries) {
    const { credentials, rootInvocation: root } = entry
    const child =
      credentials.type === 'sorobanCredentialsSourceAccount' && merchantDebit
        ? invocation(merchantDebit)
        : undefined
    const nested = root.subInvocations[0]
    if (
      (child
        ? child.type !== 'hostFunctionTypeInvokeContract' ||
          root.subInvocations.length !== 1 ||
          nested.subInvocations.length !== 0 ||
          nested.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
          nested.function.contractFn.toXDR('base64') !== child.value.toXDR('base64')
        : root.subInvocations.length !== 0) ||
      root.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
      root.function.contractFn.toXDR('base64') !== fn.value.toXDR('base64')
    )
      throw Error('Authorization does not match the reviewed invocation')
    if (credentials.type === 'sorobanCredentialsSourceAccount') hasSource = true
    else if (
      (credentials.type === 'sorobanCredentialsAddress' ||
        credentials.type === 'sorobanCredentialsAddressV2') &&
      Address.fromScAddress(credentials.value.address).toString() === reviewer
    )
      hasReviewer = true
  }
  if (!hasReviewer || !hasSource) throw Error('Expected both source and reviewer')
}
