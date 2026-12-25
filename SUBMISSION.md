# Pigeonhole

**Stellar USDC invoices without payment memos.** [Open the demo](https://pigeonhole-nu.vercel.app/) · [Source on GitHub](https://github.com/Sanchay117/pigeonhole) · [Recover a testnet receipt](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407)

A buyer has two open invoices for 12 USDC each. One payment arrives from their wallet without a memo. The organizer knows who paid, but which ticket should they issue?

Pigeonhole gives each invoice a **Protocol 30 W address**. [CAP-0084](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) lets a single Soroban contract receive transfers for many invoices. The address carries the invoice ID into the USDC contract transfer. The buyer has one destination to use and no separate memo to copy.

[Compare G + memo, M and W](https://pigeonhole-nu.vercel.app/#compare). A muxed M account also carries the seat ID without a memo. All three checkouts can catch a wrong seat. Pigeonhole adds a joint settlement decision, conditional returns and a receipt that links the payment history. Try **All point to B** to see where the full 24 USDC goes.

[**Resume after seat A**](https://pigeonhole-nu.vercel.app/#resume). We interrupted a real testnet checkout by reloading the browser. The wallet signed only B on return. The restricted reviewer refused swapped receipts, then approved the [24 USDC close](https://pigeonhole-nu.vercel.app/recover.html#4dfb3bc4d6dc80f60e7e0c82b093babcca11d63ba8b2bae7e41b09dcbe9e6fb6). [Two local pretix imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-4dfb3bc4.json) confirmed each seat once. One operator ran the test shop and reviewer.

[**Recover after data loss**](https://pigeonhole-nu.vercel.app/#disaster). Start with an empty ledger and one refund hash. Rebuild five transactions, check the surviving orders and import twice. In this separate [recovery drill](https://github.com/Sanchay117/pigeonhole/blob/main/RECOVERY.md), one paid seat was canceled. Its ticket stays on hold.

## Try it without a wallet

1. [Inbox](https://pigeonhole-nu.vercel.app/). Ink & Fold received 54 test USDC. Open the unassigned transfer. The [shop and reviewer signed one close](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) that paid 42 to the shop and returned 12 to the payer.
2. [Checkout](https://pigeonhole-nu.vercel.app/#checkout). Swap two addresses. The total stays at 24, but checkout blocks both payments. Restore the exact payments and rehearse locally. Choose **Verify saved signatures** to inspect a separate 24 USDC checkout.
3. [Challenge](https://pigeonhole-nu.vercel.app/#challenge). Swap two receipts or redirect a refund. Run the check to see which ledger record exposes the change.
4. [Recover](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407). A separate 2 USDC arrived after close. The payer and reviewer [returned it](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) without the shop key. This single refund hash leads back to the public invoice commitments, payments and both payouts. Download the reconstructed CSV. [All 22 browser downloads](https://github.com/Sanchay117/pigeonhole/blob/main/TRIAL.md#organizer-recovery-drill) matched the local replay across both examples.

## From payment to ticket

The [pretix bank transfer guide](https://docs.pretix.eu/guides/payment/bank-transfer/) describes the work of matching missing or mistyped references. We built a [local pretix provider](https://github.com/Sanchay117/pigeonhole/tree/main/integration) for organizers who want exact payment per seat from known wallets.

In our [recorded wallet checkout](https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md), Stellar CLI signed both 12 USDC payments. The reviewer terminal checked pretix and rescanned the till. It refused swapped receipts, then approved the corrected book. [The shop received 24 test USDC](https://horizon-testnet.stellar.org/transactions/578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7/effects). [Two imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-578a5577.json) confirmed each order once.

Our [first comparison](https://github.com/Sanchay117/pigeonhole/blob/main/COMPARISON.md) exposed a cost. When buyers combined two payments, our exact settlement returned the money and both seats stayed unpaid. We added checks before signing and [tested 16 new carts](https://pigeonhole-nu.vercel.app/#trial). With all seven blocked drafts corrected, Pigeonhole required five reviews (four exceptions and a cancellation) versus nine for ordinary bank import. It confirmed 26 of 31 intended tickets versus 24. A reference check added to the bank importer confirmed 28 and left four carts for review. Move the slider to see what happens when buyers leave.

## Verify the work

Use Node 24. Run `npm ci` and `npm run dev` for the app, or `npm run check` for the offline tests, production build and receipt replays. The [measurement report](https://github.com/Sanchay117/pigeonhole/blob/main/BENCHMARK.md) separates 10,000 generated accounting cases from a [20-payment testnet close](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468/effects).

Rebuild the workshop CSV from public Horizon with one read-only command.

```sh
npm run --silent recover -- db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407
```

## Scope and limits

This is a Stellar testnet prototype with synthetic orders and a local shop. One operator ran the shop and separate reviewer on one machine. The [contract](https://github.com/Sanchay117/pigeonhole/blob/main/contract/src/lib.rs) relies on the signers to attest history. Each till accepts one asset and closes once. Direct payments from unenrolled wallets stay reserved for a separate claim. Each checkout transfer confirms separately. Recovery needs available ledger history and covers the close plus the specific refund supplied. Private order mappings stay with the organizer. [Operations and trust assumptions](https://github.com/Sanchay117/pigeonhole/blob/main/OPERATIONS.md).
