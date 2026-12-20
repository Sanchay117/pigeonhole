# Pigeonhole

## One line

Pigeonhole gives each invoice its own Stellar deposit address and shows which payments a merchant can safely match before closing the books.

## The problem

A print shop sold three identical workshop tickets and a larger kit. One wallet sent 54 XLM, exactly what the shop billed. The spreadsheet balances. Should the shop ship every order?

In this example, no. One transfer went to the shop without identifying an order. Match by amount alone and there are 24 ways to fill the four invoices. Every one marks an unsupported order as paid.

## What we built

Pigeonhole creates a Protocol 30 W address for each invoice on one Soroban contract. The operator can match split payments, spot overpayments and separate deposits that need a human decision. No customer has to copy a separate memo.

A late transfer changes the balance between reconciliation and settlement. In the demo, the old close fails in testnet simulation. The corrected close moves 42 test XLM to a fixed treasury, leaves 12 in review and records a fingerprint of the invoice book. Anyone with the exported journal can check it against Horizon.

The contract enforces treasury authorization, payee, batch and balance. Invoice attribution happens in the client and the operator signs the result. This is an unaudited testnet prototype with a fictional shop.

## Try it

Run `npm ci && npm run dev` with Node 24. Click **Hide route IDs**, **Try another match**, then **Reveal actual routes**. Open INK-043 to inspect the split payment. Click **Verify on Stellar** to check the payout. **Run live demo** uses free test XLM and fresh keys without a wallet extension.

Contract `CBPHRDR3CZHVT4YXH2EZUFHMQ4RIPG3BDGINRXN6W3F5DWRKA6H3EBFS`

[Deployment](https://horizon-testnet.stellar.org/transactions/6a8bf71e55ff9e6fb4a7587279fb7131661c365843be1383636139bbd0e0fee5) · [Tagged payment](https://horizon-testnet.stellar.org/transactions/7b8c88c8f380da14cb99903180286ab38f5a09604b673579149d292bb4c4246a/effects) · [Untagged payment](https://horizon-testnet.stellar.org/transactions/3d3942a0b8a84fc4085c954beb5f7de053350403bd13236aa985ff84f8b9ea35/effects) · [Settlement](https://horizon-testnet.stellar.org/transactions/9f60511bf534a19810889d33d65fc9efbc3d89df393eed6edaaaa4ae9e05cbf6/effects)

## Optional 60-second recording guide

| Time | Screen | Narration |
| --- | --- | --- |
| 0-10s | Inbox, Hide route IDs | This shop billed 54 XLM. Its wallet received 54. Would you fulfil every order? |
| 10-21s | Try another match twice | Four payments are exactly 12 each. Here are 24 ways to make every invoice look paid. Watch the transaction IDs change. |
| 21-33s | Reveal actual routes, open INK-043 | Stellar now lets one contract have many deposit addresses. Two transfers paid this kit. The last ticket received nothing on its address. |
| 33-46s | Unassigned, Evidence | Someone sent 12 directly to the base contract. The old balance check failed in simulation. We recalculated, moved 42 and kept the unassigned 12 separate. |
| 46-60s | Verify on Stellar, Test a mismatch | Check each payment and the payout on Horizon. Change one invoice label and the journal no longer matches the fingerprint recorded at settlement. |
