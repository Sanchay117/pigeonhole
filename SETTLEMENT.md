# Two seats, two signers

## Protocol fixed before capture

An event operator requires joint release by a shop and a reviewer. Does a contract save the operator work after a dispute? A useful result requires fewer exceptional actions or less money waiting on the organizer in a named case, with zero wrong or duplicate tickets and every unit of test USDC accounted for. Report ties and losses. Do not infer rates of incidents, adoption or staff minutes from synthetic orders.

Use [these nine cases](examples/settlement/cases.json) with identical private pretix orders, an enrolled payer, two 12 USDC seats and the same eligibility checks at import. Preserve the private manifest and history. Destroy only the derived payment index where indicated. Repeat every import. Apply an extra credit before the close decision, an early cancellation before it, a later cancellation after release but before import, and a late credit after release. The shop signing key alone goes unavailable in the last two cases. The buyer and reviewer remain available.

* **Classic M** gets two operations in one signed transaction, a manifest commitment, a dedicated shop plus reviewer account with a 2 of 2 threshold, transfer history and linked returns. Give it automatic surplus refunds and the ability to return a canceled seat before release.
* **Pigeonhole W** gets separate seat calls, the existing strict reviewer and the joint close policy. Approve a requested exception explicitly. An overpaid seat is returned in full. Respect any refusal when an order is already ineligible. Use the payer and reviewer for eligible late returns.
* Hold a canceled payout for organizer resolution after release. Do not claim money was returned until the modeled authorizations are available. Compare late credits with the shop online as a control. Giving a classic service a delegated refund signer or preventing late arrivals would change this comparison.

Record correct, incorrect and duplicate confirmations, new purchases needed for active seats returned, amount released, returned, held and unresolved, routine buyer and settlement approvals, explicit exception decisions, and additional or blocked organizer signatures. Count an unresolved cancellation as work outstanding, separately from decisions already taken. Rebuild from transfer evidence, then compare the second import to the first. Separate local setup, repeat processing and import timings from any public testnet timings. Include boundaries and overheads with each measurement. Offline outcomes model settlement and use a real temporary pretix database. Public clean purchases, if available, are single observations. Do not pool them with simulations.

## What the organizer gains

[Open the nine cases](https://pigeonhole-nu.vercel.app/#settlement) and select **Bring shop online**. Classic catches up on the 2 USDC refund. W moves one approval from the shop to the payer. It saves a shop callback when that key is offline. Both paths still require a reviewer. If the payer disappears, the W return cannot proceed.

**Verify saved receipts** checks two public purchases plus a separate [2 USDC return](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799). The original shop and reviewer signed the close. The payer and reviewer signed the refund. The [verifier](lib/settlement-proof.ts) checks the envelope signatures, reviewer authorizations at the recorded ledgers, asset, amounts and effects. Save the refund receipt to get the linked ledger records without private ticket information. The signature evidence establishes which keys participated. Shop downtime is a test condition.

For ordinary two-seat sales, **choose atomic M**. It requires one purchase signature, resolves excess payments more flexibly under this policy and has no mid-purchase interruption. W fits a narrower requirement. Both sides approve release, then the payer can resolve a late credit with the reviewer even if the shop never signs again. A classic service could delegate returns or retire a receiving account. Those designs change the assumptions here.

## Paired results

[Plan committed before the run](https://github.com/Sanchay117/pigeonhole/commit/e6473e4) · [Case inputs](examples/settlement/cases.json) · [All observations](proof/settlement.json)

Each pair shows classic M first and W second. Money is test USDC. A and B refer to confirmed orders. The word "none" means neither ticket was confirmed.

| Case | Tickets M / W | Returned M / W | Unresolved M / W |
| --- | --- | ---: | ---: |
| Clean | AB / AB | 0 / 0 | 0 / 0 |
| Cancel B before release | A / none | 12 / 0 | 0 / 24 |
| Cancel B after release | A / A | 0 / 0 | 12 / 12 |
| Extra 2 on A | AB / B | 2 / 14 | 0 / 0 |
| Erase index | AB / AB | 0 / 0 | 0 / 0 |
| Extra, cancel B after release, erase | A / none | 2 / 14 | 12 / 12 |
| Late 2, shop online | AB / AB | 2 / 2 | 0 / 0 |
| Late 2, shop offline | AB / AB | 0 / 2 | 2 / 0 |
| Combined case plus late 2, shop offline | A / none | 2 / 16 | 14 / 12 |
| **Total** | **14 / 10 of 14** | **20 / 48** | **40 / 60** |

Both received 228. Classic paid out 204, returned 20 and held 4. W paid out 156, returned 48 and held 24. Each payout total includes 36 on orders canceled before import. Those amounts remain unresolved. In both arms the confirmed seat value, returns and unresolved funds sum to 228. There were **zero wrong confirmations and zero duplicates** across both arms.

Every purchase needed one M or two W signatures. Every completed release required the shop and reviewer. Classic closed all nine. W closed eight, including three explicit exception decisions that returned A and required rebooking. One W cart paused before close because B was already canceled. On three late credits Classic needed the shop three more times, with one completed approval and two blocked. W used three payer approvals instead. Count these separately from signatures on the extra deposits themselves. No buyer actually repurchased in this experiment.

The [paired test](integration/test_settlement.py) creates fresh synthetic orders in pretix 2026.10.2 and rolls back between arms so both use the same private order records. Both use the same order write gate, with classic addresses in a test-only adapter. The [offline runner](scripts/settlement-lab.ts) uses one set of disposable participants per pair. It builds and checks signed history, deletes the two derived balances only in the specified cases and reconstructs them from the serialized payments. The strict reviewer stops if the fresh order read fails. A paused cart checks that confirmations stay at zero twice without inventing a close.

These cases model settlement locally. The first capture used disposable envelope signatures in the W model. The subsequent rerun checks actual Soroban reviewer authorizations against locally constructed invocation trees and reproduces all nine outcomes. No offline case submits transactions or executes Wasm. The [contract tests](contract/src/test.rs) exercise return permissions and duplicate claims separately. The [recovery drill](RECOVERY.md) restores five financial records from one historical refund. None of these exercises estimates demand, failure frequency or minutes of human work.

## Public purchases and timing

| Testnet measure | [Classic M](proof/classic-checkout.json) | [Varial W](proof/pretix-a8e09870.json) |
| --- | ---: | ---: |
| Setup from first funding | 15 s | 40 s |
| Payment interval | 5 s | 80 s |
| Last payment to release | 5 s | 25 s |
| First funding through release | **25 s** | **145 s** |
| Transactions including faucet | 6 | 10 |
| Total network fees in test XLM | 0.0001100 | 0.0228308 |
| Local order start through first import | about 83 s | about 170 s |

These are two single observations with different disposable accounts and fresh local orders. Only the offline pairs share the same order identities. The [scripted classic purchase](scripts/classic-run.ts) used two independent signer keys in one process. It funded the shop, created the receiving account and buyer, established a 2 of 2 threshold with the reviewer, acquired test USDC, made [two atomic M payments](https://horizon-testnet.stellar.org/transactions/fbe9ecaaca487de1ed2488bd8ea7f71da37ff25e5fa4b15711358b3607b9a6a5) and [paid the shop](https://horizon-testnet.stellar.org/transactions/8547b70fc8f49a242a3ec6726bcd85d5e60716f6fb0c769b11750b551354eaea). Its first verifier incorrectly required the Friendbot operation source to be implicit. We corrected the check and resumed from the same six records. The 83 seconds include that interruption, measured from creation of the local start file. We did not repeat the purchase.

The [Varial purchase](CHECKOUT.md#varial-on-testnet) includes manual transaction inspection, a reload and an intentionally rejected proposal. The local timer begins after the browser connects. The two imports confirmed each order once in each design. The ledger intervals use Horizon timestamps. Fees exclude starting balances and assets exchanged for test USDC. This comparison cannot isolate protocol speed or predict production latency.

In the original cold local case, order creation took 54.5 ms and shared setup including the Node process startup took 295.0 ms. In [six further clean pairs](proof/settlement-repeat.json) median order creation was 28.7 ms and shared setup 0.7 ms. From order binding through the first import, including local signing and interprocess communication, medians were 22.5 ms for M and 24.3 ms for W. The first import alone took 8.0 and 7.9 ms, and repeat import 0.94 and 0.91 ms. These are local machine timings without wallets, network waits, manual decisions or database migration.

## Reproduce without new payments

With Node 24 and dependencies installed, the first command checks saved records. The second reads public Horizon. Both print the paired results.

```sh
npm run settlement
npm run settlement -- --live
```

To rerun the paired experiment, install the [local test shop dependencies](integration/README.md), set the environment variables listed there and use the temporary test database. Skip the public payment commands.

```sh
.local/pretix-env/bin/python -m pretix test integration.test_settlement
```

The test requires identical order outcomes and recomputes the input digest. Elapsed times may vary. It never needs a wallet, test funds or customer details.
