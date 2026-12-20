# Pigeonhole

**Stellar payment reconciliation for workshop organizers. Recover the books from one receipt, even after a late refund.**

## Would you issue all four tickets?

Ink & Fold bills 54 USDC for four workshop orders. One wallet sends exactly 54 USDC over five transfers. Every one of the 24 ways to balance the spreadsheet by amount marks the fourth ticket paid. No transfer used that ticket's route before closing.

Pigeonhole gives each invoice a Protocol 30 W address on one shared Soroban contract. The shop commits the orders before taking payments. A separate reviewer rebuilds the payments from Stellar Horizon. Swapping two equal receipts keeps the total correct and still fails the review.

The contract calculates its own payout. Exact matches pay the organizer. Missing routes, unknown IDs, overpayments and shortfalls go back in full. The shop and reviewer authorize one atomic close.

## When a customer pays too late

We shut down the shop and reviewer processes after settlement. We restarted only the reviewer and sent 2 test USDC from a new buyer to the closed till. The payer and reviewer authorized a return without the shop key. A repeat failed in simulation.

Paste the refund hash into the recovery page. The app follows it to the original close, recovers the orders, checks payment destinations and verifies both sets of payouts. It exports the book as CSV without the merchant's saved files.

Payment is only part of the ticket decision. In **Tickets**, compare two synthetic pretix order exports. One of three matched orders has since been canceled. The organizer can hold that ticket for review without publishing customer details.

## Try it

[Watch the 59-second walkthrough](launch/Pigeonhole.mp4). With Node 24, run `npm ci && npm run dev`. Select **Hide route IDs**, **Reveal actual routes**, **Evidence** and **Swap two receipts**. Then choose **Check both receipts** from the inbox. Start a new run in USDC or XLM with free test assets. No wallet extension or API key required.

```sh
npm run --silent recover -- 8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e
```

If the network is unavailable, `npm run --silent replay -- --restart` uses the captured records. `npm run tickets` replays the ticket example offline.

## Public Stellar testnet evidence

- [USDC workshop close](https://horizon-testnet.stellar.org/transactions/d12f95f31aa087f6d69a9ac4174f03507835c2c6d9ed8dee5c06a3fe554f9990/effects) paid 42 to the shop and returned 12 immediately. [Late return](https://horizon-testnet.stellar.org/transactions/fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25/effects) paid back a separate 2.
- [Restart exercise](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) had a [new payer](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f) and [return](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) after the original shop process exited.
- [Three-buyer XLM close](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects) paid 20 and returned 30 across four exceptions. Reproduce with `npm run rehearse`.
- [Technical guide](OPERATIONS.md) covers the separate reviewer, signed claim workflow and build. [Contract](contract/src/lib.rs) and [verification code](lib/verify.ts) are included.

The workshop, buyers and pretix exports are synthetic. Transactions ran on Stellar testnet. Separate keys and processes were exercised by the developer. The ledger cannot establish independent human control or a process restart. Soroban relies on both signers to attest historical transfers. This prototype supports self-controlled direct payments, one close per till and one return per verified late deposit. It has no production custody, live ticket issuance or customer adoption claims.
