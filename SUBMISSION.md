# Pigeonhole

**Stellar USDC invoices without payment memos.** [Open the demo](https://pigeonhole-nu.vercel.app/) · [Source on GitHub](https://github.com/Sanchay117/pigeonhole) · [Recover a testnet receipt](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407)

**[Take the 90-second tour](https://pigeonhole-nu.vercel.app/#judge)** · [Verify the merchant refund](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) · [Run the merchant drill](https://github.com/Sanchay117/pigeonhole/blob/main/integration/README.md#one-command-check)

**Two refund proposals both balance. Only one cancels the right seat.** Choose **Cancel A instead**, then **Cancel B**. The reviewer compares the proposed book with the shop’s actual cancellation. Choose **Verify saved receipts** to check three separate returns without a wallet.

| What went wrong | Who authorized the return | Test USDC back |
| --- | --- | ---: |
| A received 14 and B was canceled before payout | Shop and reviewer at close | 14 |
| Both services stopped after A. B was canceled after both tickets were paid | Shop and reviewer, from the organizer’s own balance | 12 |
| A new deposit arrived after payout | Original payer and reviewer | 2 |

The [restart log](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-05822e22.json) and [refund imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/merchant-05822e22.json) come from a synthetic pretix shop. One operator ran both signing roles. Stellar proves the transfers and authorizations. The process interruption and ticket states were observed locally.

A buyer has two open invoices for 12 USDC each. One payment arrives from their wallet without a memo. The organizer knows who paid, but which ticket should they issue?

Pigeonhole gives each invoice a **Protocol 30 W address**. [CAP-0084](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) lets a single Soroban contract receive transfers for many invoices. The address carries the invoice ID into the USDC contract transfer. The buyer has one destination to use and no separate memo to copy.

**[Verify a cancellation and an overpayment in one close](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc)**. Two seats cost 12 test USDC each. A buyer sent 14 to A and 12 to B. The organizer canceled B before payout. The shop kept 12 for A. The buyer received the 2 USDC surplus on A and all 12 for B in [one return](https://horizon-testnet.stellar.org/transactions/68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc/effects). [Two local pretix imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-68af9ae6.json) confirmed A once and left B canceled. This exercise used direct testnet deposits. The checkout wallet blocks a 14 USDC draft.

**[Who can refund a late payment?](https://pigeonhole-nu.vercel.app/#settlement)** The shop signer has gone offline. A buyer sends another 2 test USDC. Choose **Verify saved receipts** to check three purchases and a separate [late return](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799). The payer and reviewer signed the refund without the shop. Switch the shop back online to see when a classic 2 of 2 account catches up.

**[Varial signed both seats](https://pigeonhole-nu.vercel.app/recover.html#a8e098702664d21f17568ee5f1dd53fbc32ef67694cdae7af373d109f64b39a6)**. The browser reloaded after A, signed only B on return and passed a separate reviewer check after a swapped proposal was refused. [Two local imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-a8e09870.json) left one confirmation per seat. One operator ran the test shop and reviewer. [Wallet instructions](https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md#varial-on-testnet).

[Compare routing](https://pigeonhole-nu.vercel.app/#compare). An M address already carries the seat ID without a memo. For ordinary sales, our [atomic M checkout](https://github.com/Sanchay117/pigeonhole/blob/main/SETTLEMENT.md) paid both seats with one buyer signature. On the same nine synthetic cases, Pigeonhole improved from 10 to **14 of 14 active seats**, matching M. Both had zero wrong or duplicate confirmations. W required four extra review decisions and eliminated three forced rebookings. With the shop offline, the buyer and reviewer could still return late credits. At the comparison cutoff, three post-payout cancellations left 36 USDC for organizer review in each design. In a [follow-up host test](https://github.com/Sanchay117/pigeonhole/blob/main/contract/src/parity.rs), funded shops and reviewers returned all 36 through the compiled W contract. These funds stay owed while the organizer is offline.

[**Resume after seat A**](https://pigeonhole-nu.vercel.app/#resume). Replay the earlier built-in browser wallet run, lose a payment checkpoint and check the public receipt before continuing.

[**Recover after data loss**](https://pigeonhole-nu.vercel.app/#disaster). Start with an empty ledger and one refund hash. Rebuild five transactions, check the surviving orders and import twice. In this separate [recovery drill](https://github.com/Sanchay117/pigeonhole/blob/main/RECOVERY.md), one paid seat was canceled. Its ticket stays on hold.

## More ways to try it without a wallet

1. [Inbox](https://pigeonhole-nu.vercel.app/). Ink & Fold received 54 test USDC. Open the unassigned transfer. The [shop and reviewer signed one close](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) that paid 42 to the shop and returned 12 to the payer.
2. [Checkout](https://pigeonhole-nu.vercel.app/#checkout). Swap two addresses. The total stays at 24, but checkout blocks both payments. Restore the exact payments and rehearse locally. Choose **Verify saved signatures** to inspect a separate 24 USDC checkout.
3. [Challenge](https://pigeonhole-nu.vercel.app/#challenge). Swap two receipts or redirect a refund. Run the check to see which ledger record exposes the change.
4. [Recover](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407). A separate 2 USDC arrived after close. The payer and reviewer [returned it](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) without the shop key. This single refund hash leads back to the public invoice commitments, payments and both payouts. Download the reconstructed CSV. [All 22 browser downloads](https://github.com/Sanchay117/pigeonhole/blob/main/TRIAL.md#organizer-recovery-drill) matched the local replay across both examples.

## From payment to ticket

The [pretix bank transfer guide](https://docs.pretix.eu/guides/payment/bank-transfer/) describes the work of matching missing or mistyped references. We built a [local pretix provider](https://github.com/Sanchay117/pigeonhole/tree/main/integration) for organizers who want exact payment per seat from known wallets.

In our [recorded wallet checkout](https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md), Stellar CLI signed both 12 USDC payments. The reviewer terminal checked pretix and rescanned the till. It refused swapped receipts, then approved the corrected book. [The shop received 24 test USDC](https://horizon-testnet.stellar.org/transactions/578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7/effects). [Two imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-578a5577.json) confirmed each order once.

Our [first comparison](https://github.com/Sanchay117/pigeonhole/blob/main/COMPARISON.md) exposed a cost. When buyers combined two payments, our exact settlement returned the money and both seats stayed unpaid. We added checks before signing and [tested 16 new carts](https://pigeonhole-nu.vercel.app/#trial). With all seven drafts corrected, the [current policy](https://github.com/Sanchay117/pigeonhole/blob/main/proof/current-trial.json) confirmed 28 of 31 intended tickets, tying checked references. It needed five reviews versus four and left 12 test dollars unresolved versus 48 before any merchant refunds. Switch off **Keep funded seats** for the original trial. Ordinary bank import confirmed 24 with nine reviews. In the interactive model, two buyers leaving instead of correcting their payment drafts erase the current four-ticket advantage over ordinary import.

## Verify the work

Use Node 24. Run `npm ci` and `npm run dev` for the app, or `npm run check` for the offline tests, production build and receipt replays. The [measurement report](https://github.com/Sanchay117/pigeonhole/blob/main/BENCHMARK.md) separates 10,000 generated accounting cases from a [20-payment testnet close](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468/effects).

Rebuild the workshop CSV from public Horizon with one read-only command.

```sh
npm run --silent recover -- db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407
```

## Scope and limits

This is a Stellar testnet prototype with synthetic orders and a local shop. One operator ran the shop and separate reviewer on one machine. The [contract](https://github.com/Sanchay117/pigeonhole/blob/main/contract/src/lib.rs) relies on the signers to attest history. Each till accepts one asset and closes once. The batch reserve path isolates unenrolled transfers. The strict cart pauses on unknown senders. Cancellations after signing can still require organizer review. Each checkout transfer confirms separately. Recovery needs available ledger history and covers the close plus the specific refund supplied. Private order mappings stay with the organizer. [Operations and trust assumptions](https://github.com/Sanchay117/pigeonhole/blob/main/OPERATIONS.md).
