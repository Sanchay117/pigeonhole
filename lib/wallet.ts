import { Buffer } from 'buffer'
import { Keypair, Transaction } from '@stellar/stellar-sdk/base'
import { network, dollar } from './assets.ts'
import { checkEnvelope, type Cart } from './checkout.ts'

export type TestWallet = {
  address: string
  sign: (unsignedXdr: string) => Promise<string>
}

// An external wallet receives only this testnet envelope. Bind both the complete
// body (including fee, expiry and sequence) and the signer before broadcasting.
export function signedBy(unsigned: Transaction, signedXdr: string, address: string) {
  if (
    unsigned.networkPassphrase !== network ||
    unsigned.source !== address ||
    unsigned.signatures.length
  )
    throw Error('Expected an unsigned testnet transaction from the buyer')
  const tx = new Transaction(signedXdr, network)
  if (!Buffer.from(tx.hash()).equals(unsigned.hash())) throw Error('Wallet changed the transaction')
  const [signature] = tx.signatures
  const key = Keypair.fromPublicKey(address)
  if (
    tx.signatures.length !== 1 ||
    !Buffer.from(signature.hint.toXDR()).equals(key.signatureHint()) ||
    !key.verify(tx.hash(), signature.signature)
  )
    throw Error('Invalid buyer signature')
  return tx
}

export async function signForBuyer(
  wallet: TestWallet,
  tx: Transaction,
  seat?: { cart: Cart; index: number },
) {
  if (
    tx.source !== wallet.address ||
    tx.networkPassphrase !== network ||
    tx.signatures.length ||
    BigInt(tx.fee) > 10_000_000n ||
    !Number(tx.timeBounds?.maxTime)
  )
    throw Error('Unexpected buyer, network, signatures, fee or expiry')
  if (seat) checkEnvelope(seat.cart, seat.index, tx)
  else {
    const [op] = tx.operations
    if (
      tx.operations.length !== 1 ||
      tx.memo.type !== 'none' ||
      op.type !== 'changeTrust' ||
      op.source ||
      !('equals' in op.line) ||
      !dollar.equals(op.line as typeof dollar) ||
      op.limit !== '922337203685.4775807'
    )
      throw Error('Expected only the test USDC trustline')
  }
  const before = new Transaction(tx.toXDR(), network)
  return signedBy(before, await wallet.sign(before.toXDR()), wallet.address)
}
