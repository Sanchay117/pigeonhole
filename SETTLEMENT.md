# Two seats, two signers

## Current result

[Open the comparison](https://pigeonhole-nu.vercel.app/#settlement) · [Verify the 14 USDC return](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc) · [Atomic results](proof/settlement-atomic.json) · [Separate-payment results](proof/settlement-adjusted.json) · [Original results](proof/settlement.json)

The first test exposed two problems. A cancellation before release stalled both seats. A buyer who paid extra lost the entire seat and had to buy again. We changed the single-payer settlement policy and reran the [same nine inputs](examples/settlement/cases.json) on fresh local pretix orders. For each pair, the two arms used the same private order records. The input digest and every Classic result still match the original. These are targeted regression cases selected before the first run. They cannot establish customer demand or typical savings.

| Nine synthetic cases | Classic M | Previous W | Current W |
| --- | ---: | ---: | ---: |
| Active seats confirmed | 14 / 14 | 10 / 14 | 14 / 14 |
| Wrong or duplicate confirmations | 0 | 0 | 0 |
| Active seats requiring another purchase | 0 | 3 | 0 |
| Buyer purchase signatures | 9 | 18 | 9 |
| Additional exception decisions | 0 | 3 | 4 |
| USDC received | 228 | 228 | 228 |
| Released to shop | 204 | 156 | 204 |
| Returned to payer | 20 | 48 | 24 |
| Still held | 4 | 24 | 0 |
| Already paid out on later cancellations | 36 | 36 | 36 |
| **Unresolved USDC** | **40** | **60** | **36** |

The new atomic purchase cut the W approval count from 18 to nine. All settlement and import results match the preceding adjusted build. Compared with the original build, four financial outcomes changed. In the pre-release cancellation, A now confirms and B gets 12 back. The other three cases overfund A by 2. A now confirms in all three and the payer gets only the extra 2 back on that route. Both combined cases still need organizer action on B because it was canceled **after** release. Each late return needs the original payer and reviewer. Classic held two late credits of 2 while the shop was offline. For both designs, unresolved funds are the amount still held plus the canceled payouts already with the shop.

**A separate public checkout put both fixes together.** Two direct testnet deposits brought in 26. The reviewer rejected the wrong cancellation and co-signed [a close paying 12 to the shop and 14 to the original payer](https://horizon-testnet.stellar.org/transactions/68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc/effects). The [local shop](proof/pretix-68af9ae6.json) confirmed A once across two imports. The [receipt walkthrough](CHECKOUT.md#settling-a-changed-cart) separates ledger evidence from local observations. This checkout is outside the nine paired cases.

## After the comparison cutoff

At the first two imports, both designs owed 12 on each of three later cancellations. None of the buyers could withdraw those 36 from the till. In the separate [compiled Wasm test](contract/src/parity.rs), the shop and reviewer came back, and the shop had enough funds. Each call returned 12 to the original payer. The resulting W balances across the cases are 168 for 14 active seats and 60 back to buyers, totaling 228. An unavailable signer or insufficient treasury leaves a debt. The experiment did not run a new post-sale Classic return.

The [public merchant refund](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) used a different buyer and a cancellation after both tickets had been confirmed. It checks a case that the three paired cancellations, between close and import, do not cover.

## Organizer effort

[Change the cost assumptions](https://pigeonhole-nu.vercel.app/#settlement). Both options require two routine approvals at close. Once all delayed cases finish, three late returns each cost one reviewer approval for either design. M also needs three shop callbacks. W moves those approvals to buyers and adds four other review decisions. Both use nine purchase signatures. The observed two blocked callbacks count as work that will eventually happen. They are excluded from completed approvals at the original cutoff.

With equal setup and unpriced buyer effort, **three callbacks must cost more than four extra reviews** for W to reduce staff effort. At one review per callback, Classic saves one decision across the nine cases. At two, W saves two. At one quarter of a review unit per additional buyer approval, the three returns cost 0.75 units. Setup, failure rates and buyer weights are adjustable. The nine cases were selected for coverage. No human time or incidence rate was measured.

The [tour](https://pigeonhole-nu.vercel.app/#judge) also lets the buyer or reviewer go offline. If only the buyer is unavailable, M can return the late deposit. Without the reviewer neither design can. Neither can fund a paid cancellation without the organizer.

### Cost model and limits

[Adjust the inputs](https://pigeonhole-nu.vercel.app/#settlement) or download the calculation. The paired cases include three late credits and four exceptions. The illustration prices time at $24 per hour, each callback at three minutes, reviewer work at two minutes and a buyer return at 15 seconds. XLM is assigned $0.20 purely for arithmetic. With these assumptions, incremental costs for nine carts are $6.00 for Classic, $6.14 for Pigeonhole and $8.40 for checked references. Pigeonhole breaks even at 3.12 minutes per callback against Classic and 2.19 against checked references. Fewer incidents or a faster shop can reverse the result.

The [observed atomic checkout](proof/atomic-fees.json) took 80 seconds from synthetic funding to payout, including operator waits. It used 1.0354126 test XLM in fees. The upload accounts for 1.0131886 XLM. [Reusing code](lib/code-cache.ts) requires the exact original upload in Horizon and matching active contract bytes with at least 1,000 ledgers remaining. Each shop still deploys a fresh instance. If those checks fail, setup falls back to a new upload. The calculator charges one upload per workload and 0.022224 XLM per cart, assuming the other charges stay constant. We verified live reuse eligibility without submitting a second purchase. If uploads must repeat, that projection understates cost.

The [model](lib/costs.ts) counts organizer setup and callbacks, buyer return time, reviewer exception and late checks, and checkout network fees. Checked references assume one shop callback per incident with zero network fees and no independent reviewer. Errors in references are additional, disjoint cases. This is a sensitivity analysis. The [16-cart import trial](TRIAL.md) separately observes checked-reference behavior. The model excludes common approvals, implementation, support, archiving, extra transfer fees, wait time and lost sales. The two 100-cart presets are hypothetical. No measured staff times, market prices or realized savings are claimed.

## Original protocol fixed before the first capture

An event operator requires joint release by a shop and a reviewer. Does a contract save the operator work after a dispute? A useful result requires fewer exceptional actions or less money waiting on the organizer in a named case, with zero wrong or duplicate tickets and every unit of test USDC accounted for. Report ties and losses. Do not infer rates of incidents, adoption or staff minutes from synthetic orders.

Use [these nine cases](examples/settlement/cases.json) with identical private pretix orders, an enrolled payer, two 12 USDC seats and the same eligibility checks at import. Preserve the private manifest and history. Destroy only the derived payment index where indicated. Repeat every import. Apply an extra credit before the close decision, an early cancellation before it, a later cancellation after release but before import, and a late credit after release. The shop signing key alone goes unavailable in the last two cases. The buyer and reviewer remain available.

* **Classic M** gets two operations in one signed transaction, a manifest commitment, a dedicated shop plus reviewer account with a 2 of 2 threshold, transfer history and linked returns. Give it automatic surplus refunds and the ability to return a canceled seat before release.
* **Pigeonhole W** gets separate seat calls, the existing strict reviewer and the joint close policy. Approve a requested exception explicitly. An overpaid seat is returned in full. Respect any refusal when an order is already ineligible. Use the payer and reviewer for eligible late returns.
* Hold a canceled payout for organizer resolution after release. Do not claim money was returned until the modeled authorizations are available. Compare late credits with the shop online as a control. Giving a classic service a delegated refund signer or preventing late arrivals would change this comparison.

Record correct, incorrect and duplicate confirmations, new purchases needed for active seats returned, amount released, returned, held and unresolved, routine buyer and settlement approvals, explicit exception decisions, and additional or blocked organizer signatures. Count an unresolved cancellation as work outstanding, separately from decisions already taken. Rebuild from transfer evidence, then compare the second import to the first. Separate local setup, repeat processing and import timings from any public testnet timings. Include boundaries and overheads with each measurement. Offline outcomes model settlement and use a real temporary pretix database. Public clean purchases, if available, are single observations. Do not pool them with simulations.

## What the organizer gains

[Open the nine cases](https://pigeonhole-nu.vercel.app/#settlement) and select **Bring shop online**. Classic catches up on the 2 USDC refund. W moves one approval from the shop to the payer. It saves a shop callback when that key is offline. Both paths still require a reviewer. If the payer disappears, the W return cannot proceed.

**Verify saved receipts** checks three public purchases plus a separate [2 USDC return](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799). The original shop and reviewer signed the close. The payer and reviewer signed the refund. The [verifier](lib/settlement-proof.ts) checks the envelope signatures, reviewer authorizations at the recorded ledgers, asset, amounts and effects. Save the refund receipt to get the linked ledger records without private ticket information. The signature evidence establishes which keys participated. Shop downtime is a test condition.

For ordinary two-seat sales, **choose atomic M**. It has lower fees and needs no contract deployment. W fits a narrower requirement. Both sides approve release, then the payer can resolve a late credit with the reviewer even if the shop never signs again. A classic service could delegate returns or retire a receiving account. Those designs change the assumptions here.

## Original paired results before the policy change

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

The [paired test](integration/test_settlement.py) creates fresh synthetic orders in pretix 2026.10.2 and rolls back between arms so both use the same private order records. Both use the same order write gate, with classic addresses in a test-only adapter. The [offline runner](scripts/settlement-lab.ts) uses one set of disposable participants per pair. It builds and checks signed history, deletes the two derived balances only in the specified cases and reconstructs them from the serialized payments. The strict reviewer stops if the fresh order read fails. In the original run the paused cart was read twice without inventing a close. The current reviewer separately reads cancellations on the bound till and asks for approval of the updated payout.

These cases model settlement locally. The first capture used disposable envelope signatures in the W model. The current rerun checks Soroban reviewer authorizations against locally constructed invocation trees, applies the adjusted policy and checks both imports. The paired runner submits no transactions. A separate [Soroban host test](contract/src/parity.rs) executes the distributed Wasm on all nine input vectors with a test asset, synthetic route facts and mocked authorizations. It checks the requested signer identities, debits, credits and residual balances against the paired results. It reproduces the financial inputs after any index rebuild. The Django runner verifies both imports and the index rebuild separately. The [contract tests](contract/src/test.rs) exercise return permissions and duplicate claims separately. The [recovery drill](RECOVERY.md) restores five financial records from one historical refund. None of these exercises estimates demand, failure frequency or minutes of human work.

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

The test checks the current order outcomes, recomputes the input digest and requires the original Classic arm to stay unchanged. Elapsed times may vary. It never needs a wallet, test funds or customer details.
