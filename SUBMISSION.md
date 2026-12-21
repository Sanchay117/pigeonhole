# Pigeonhole

**Stellar payment reconciliation for workshop organizers. Recover the books from one receipt, even after a late refund.**

## Would you issue all four tickets?

Ink & Fold bills 54 USDC for four workshop orders. One wallet sends exactly 54 USDC over five transfers. Every one of the 24 ways to balance the spreadsheet by amount marks the fourth ticket paid. No transfer used that ticket's route before closing.

Pigeonhole gives each invoice a Protocol 30 W address on one shared Soroban contract. The shop commits the orders before taking payments. A separate reviewer rebuilds the payments from Stellar Horizon. Swapping two equal receipts keeps the total correct and still fails the review.

Pigeonhole discovers transfers directly from a till address. The contract calculates its own payout. Exact matches pay the organizer. Missing routes, unknown IDs, overpayments and shortfalls go back in full. The shop and reviewer authorize one atomic close.

## What if a stranger pays?

In a separate test, an unregistered sender paid 1 USDC to a correctly paid route. The reviewer checked it independently. The shop still collected 42, the original buyer got 12 back and the extra 1 stayed reserved. [The sender reclaimed it](https://horizon-testnet.stellar.org/transactions/f17d5b36dfdff38cc2335d3e2ec9c3f25a0249eeed1953ca1160840bb9beb989/effects). A late payment cannot spend that reserve.

## When a customer pays too late

We shut down the shop and reviewer processes after settlement. We restarted only the reviewer and sent 2 test USDC from a new buyer to the closed till. The payer and reviewer authorized a return without the shop key. A repeat failed in simulation.

Paste the refund hash into the recovery page. The app follows it to the original close, recovers the orders, checks payment destinations and verifies both sets of payouts. It exports the book as CSV without the merchant's saved files.

## From payment to a ticket

[pretix documents](https://docs.pretix.eu/guides/payment/bank-transfer/) how missing and mistyped payment references create manual reconciliation work. Our [payment provider](integration/README.md) ran inside a local pretix installation. Two programmatically created workshop orders paid 12 test USDC each. We canceled one after settlement and imported the same close twice. The active order was confirmed once and the canceled order stayed on hold. An order digest binds the event, order, amount and route without publishing customer information.

## When would an organizer choose this?

For workshops that want exact payment per seat, routing helps when the buyer omits or mistypes the bank reference. Open **Compare** to see the reverse case too. A buyer who chooses the wrong valid address can pay for the wrong seat.

In [20 synthetic batches](COMPARISON.md), Pigeonhole left funds unresolved in 3 batches, compared with 8 for the pretix bank importer and 9 for the spreadsheet. Full returns explain much of that difference. pretix confirmed 19 of 24 intended tickets, including both seats in one combined payment. Pigeonhole confirmed 15 and the spreadsheet 14. Counting wrong and missed tickets alongside unresolved funds put both pretix and Pigeonhole at 11 affected batches. The experiment models returns and measures no staff time.

## Fixing the two-seat payment

The combined payment exposed a problem we could prevent at checkout. The [buyer now selects two seats](launch/Checkout.mp4) and gets two exact payments. Swap their destinations and the total stays at 24, but the checkout blocks both transfers. Restore the destinations and both seats match in the offline rehearsal.

We ran this checkout on Stellar testnet with two local pretix test orders. Both 12 USDC transfers settled. The [shop received 24](https://horizon-testnet.stellar.org/transactions/0ee32d47907876432b39d1267be9d5a86e72f6497f4636577294b5fc9246ece3/effects), and [pretix confirmed each order once across two imports](proof/pretix-0ee32d47.json). Recovering from the close hash produced the same CSV as the offline replay.

The [checkout tests](CHECKOUT.md) cover every two-, three- and four-seat selection in test USDC and XLM. A buyer can still choose the wrong seat at the start. Transfers confirm separately, so a failure can leave a partially paid cart.

## Try it

[Watch the 59-second walkthrough](launch/Pigeonhole.mp4). With Node 24, run `npm ci && npm run dev`. Select **Hide route IDs** and **Reveal actual routes**. Open **Challenge** and try to substitute a same-price event, manipulate a refund or replay a real claim. Then choose **Check both receipts** from the inbox. Start a new run in USDC or XLM with free test assets. No wallet extension or API key required.

```sh
npm run --silent recover -- 8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e
```

If the network is unavailable, `npm run --silent replay -- --restart` uses the captured records. `npm run tickets` replays the ticket example offline.

## Public Stellar testnet evidence

[Source on GitHub](https://github.com/Sanchay117/pigeonhole) · [Checkout walkthrough](https://github.com/Sanchay117/pigeonhole/blob/main/launch/Checkout.mp4) · [Reproduce the checkout](https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md)

- [20-invoice test](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468/effects) discovered 20 deposits in 4.367 seconds. Settlement took 10.107 seconds including independent review and confirmation polling. The [benchmark](BENCHMARK.md) separates this one live run from 10,000 passing synthetic accounting cases.
- [Local pretix results](proof/pretix-689a9409.json) link to [24 test USDC settled on Stellar](https://horizon-testnet.stellar.org/transactions/689a94094d32b98ba7b49d0658d56d45f3c04f0e3b75983989886aa161022d71/effects).
- [USDC workshop close](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) paid 42 to the shop and returned 12 immediately. [Late return](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) paid back a separate 2.
- [Restart exercise](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) had a [new payer](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f) and [return](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) after the original shop process exited.
- [Three-buyer XLM close](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects) paid 20 and returned 30 across four exceptions. Reproduce with `npm run rehearse`.
- [Technical guide](OPERATIONS.md) covers the separate reviewer, signed claim workflow and build. [Contract](contract/src/lib.rs) and [verification code](lib/verify.ts) are included.

The workshop, buyers and pretix exports are synthetic. Transactions ran on Stellar testnet. Separate keys and processes were exercised by the developer. The ledger cannot establish independent human control or a process restart. Soroban relies on both signers to attest historical transfers. This prototype supports self-controlled direct payments, one close per till and one return per verified late deposit. It has no production custody, live ticket issuance or customer adoption claims.
