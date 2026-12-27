# Do checkout checks reduce follow-up?

The [interactive trial](https://pigeonhole-nu.vercel.app/#trial) opens with the current policy. Clear **Keep funded seats** for the historical full-return comparison below.

## Same 16 carts under the current policy

Run `npm run trial -- --current` after `npm ci`. This scores the [recorded rerun](proof/current-trial.json). The rerun uses the reviewed journal for the final settlement decision, then calls the real pretix importer twice in a temporary shop. The seven blocked drafts are corrected and the four paused carts approved. No new import timings were measured for this rerun.

| Workflow | Correct tickets | Carts reviewed | Carts needing another payment | Unresolved test dollars |
| --- | ---: | ---: | ---: | ---: |
| Ordinary references | 24/31 | 9 | 7 | 96 |
| Checked references | 28/31 | 4 | 3 | 48 |
| Original Pigeonhole | 26/31 | 5 | 4 | 12 |
| Current Pigeonhole | 28/31 | 5 | 3 | 12 |

The excess and duplicate-payment cases each preserved one more seat. No wrong ticket was issued. The current policy returned 36 instead of 60. Against checked references, the tie hides two gains from damaged references and two losses from damaged routes. The remaining 12 is a paid cancellation at the original import cutoff. The [later merchant refund](SETTLEMENT.md#after-the-comparison-cutoff) is a separate experiment.

## Original full-return trial

## Protocol

This second experiment starts with the same two selected $12 seats in each of [16 scripted carts](examples/checkout-trial.json). It tests prevention before payment. The [original 20 batches](COMPARISON.md) instead fix incoming payments, including single-seat purchases and installments. Keep the two studies separate.

Use pretix's bank importer with ordinary references, a reference check before that same importer, and Pigeonhole's guarded checkout with the local pretix provider. The middle control is an experimental check, separate from the standard bank importer. Check the recipient field used by each method and exact amounts in seat order. Change the same field on each side. Draft errors occur before approval. A blocked cart gets one correction to the selected orders. Also score a sensitivity case where the buyer abandons every blocked cart. Never silently fix a received transfer.

Controls include ordinary delivery and reversed arrival. Seven damaged drafts exercise swapping, unknown and absent identifiers, a combined payment, amount errors and a duplicate as listed. After signing, allow a partial checkout, cancellation before import, extra credit, missing and corrupted bank references, and symmetric route failures outside the protected checkout. Both seats are intended except the canceled ticket. The interrupted buyer still wants both seats.

Count correct, wrong and missed tickets, unresolved dollars, carts requiring organizer review, blocked drafts, and carts needing another purchase. The original protocol counted unallocated funds or incorrect confirmations. The revised metric also counts explicit exception decisions. Count one repurchase per cart with at least one intended ticket still unpaid, even if a refund has already resolved the money. Also report the union of both queues. Use the ordinary exact settlement policy on delivered credits for the routed comparison. The stricter one-use reviewer demo can stop such a close entirely.

Measure elapsed time around actual local pretix import calls and replay them to check idempotence. Exclude shop creation, ledger I/O, settlement, signature prompts and human decisions. Publish raw observations and a repeatable test. Counts describe this case mix. Timings measure software latency only. Neither is a measurement of human effort or actual demand.

## Strict review and exceptions

The original accounting comparison counted only one unresolved order. We now count four additional decisions before settlement. The [strict preflight exercise](integration/test_strict.py) reads fresh local pretix orders, uses the actual reviewer gate on synthetic Stellar events and stops before Horizon or signing. It imports the modeled authorized outcome twice. Cancellation occurs after the simulated close. Earlier cancellations halt review.

| Reviewer path with all drafts fixed | Paid seats | Paused carts | Modeled returns | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Normal, no exception consent | 23/31 | 4 | $0 | $108 |
| Explicit approval on all four exceptions | 26/31 | 0 | $60 | $12 |

The four pauses are one unfinished cart ($12), one extra transfer ($36), two transfers to B ($24) and one missing route ($24 total). Reversed exact receipts pass in either order. The assisted outcome closes the partial cart as delivered. Completing its second payment is a different scenario. Before a close, never count a projected return as issued. [Per-cart evidence](proof/strict-trial.json) · Run `npm run trial -- --hold` or use the checkbox in the interactive trial. After the Python setup, reproduce with `.local/pretix-env/bin/python -m pretix test integration.test_strict`. No signatures or transfers are generated by this exercise.

## Results after explicit exception approval

[Run the interactive comparison](https://pigeonhole-nu.vercel.app/#trial) · [Raw pretix observations and import times](proof/checkout-trial.json) · [Protocol committed before capture](https://github.com/Sanchay117/pigeonhole/commit/3c45318)

One cancellation left 31 intended tickets. With all seven blocked drafts corrected, each workflow received $384 in simulated credits. No workflow confirmed a wrong ticket. A swapped pair in this trial can still cover both orders because the same buyer selected both seats.

| Workflow | Intended tickets | Organizer review | Buyer retry | Either | Returned | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| pretix bank import | 24/31 | 9 | 7 | 10/16 | $0 | $96 |
| Exact reference check + bank import | 28/31 | 4 | 3 | 5/16 | $0 | $48 |
| Pigeonhole + pretix | 26/31 | 5 | 4 | 5/16 | $60 | $12 |

**Where the work goes.** The five reviews include the canceled order and four exceptions. Four carts still need another purchase. One buyer stopped after the first transfer. The others involve an extra payment, two transfers to B and a bare till. Returning $60 resolves the funds in those last three cases but leaves seats unpaid. The checked reference method confirms two more tickets and ties on the combined count. Missing and corrupted text hurt the bank importers. Missing and incorrect routes hurt Pigeonhole.

**The result depends on completing checkout.** Both guards block seven carts. Each abandoned cart costs two intended tickets. If six of the seven are corrected, Pigeonhole ties ordinary bank import at 24. If none are corrected, its count falls to 12, versus 14 for checked references. The slider drops blocked cases in fixture order. Each repaired case has the same pair of exact payments, so the choice of cases does not change ticket totals. These are modeled scenarios with no observed buyer behavior.

## Reproduce

Use Node 24 after `npm ci`. The [input generator](lib/trial-input.ts) runs the real unsigned checkout rehearsal and creates synthetic transfer events. It changes a route and the corresponding text in parallel. The two post-delivery text errors and two post-delivery route errors are separate cases. Reference checking is an experimental exact field comparison. Pigeonhole uses its regular destination and amount guard. The bank importer uses the stock pretix plugin. Neither bank arm sends real bank transfers.

```sh
npm run trial
npm run trial -- --abandon
npm run --silent trial -- --csv > trial.csv
```

After the [Python setup](integration/README.md), run the comparison in a temporary Django test database. The first command checks decisions against the saved capture. The second optionally replaces it with new machine timings.

```sh
.local/pretix-env/bin/python -m pretix test integration.test_trial
PIGEONHOLE_TRIAL_CAPTURE=1 .local/pretix-env/bin/python -m pretix test integration.test_trial
```

[The harness](integration/test_trial.py) creates 288 local test orders in 144 two-order runs on pretix 2026.10.2. Each method went first once per case over three rounds. All first imports agreed across rounds. The repeated 144 imports left statuses unchanged. The [timing boundaries](integration/test_comparison.py) include creating the import job, processing and retrieving bank row outcomes for the bank methods. The routed path times applying a previously computed settlement to orders. The two paths perform different work. These timings do not establish an end-to-end speed advantage.

| Local first import | Median | 95th percentile |
| --- | ---: | ---: |
| Bank | 24.7 ms | 32.1 ms |
| Checked reference | 24.4 ms | 26.0 ms |
| Pigeonhole | 15.7 ms | 17.5 ms |

For the [complete on-chain intervals](BENCHMARK.md#two-seat-checkout), shop funding to close took 85 seconds in the browser run and 95 seconds in the CLI run. For comparison, the separate [public CLI checkout](proof/run-578a5577.json) recorded 8.14 and 6.67 seconds for the two payment broadcasts through confirmation, then 26.14 seconds for settlement including the reviewer exercise. That single run includes interactive delay. It excludes shop setup, funding and deployment.

## Organizer recovery drill

From a loaded [Inbox](https://pigeonhole-nu.vercel.app/#inbox) or [Checkout](https://pigeonhole-nu.vercel.app/#checkout) select **Recover**, then **Save CSV**. The header carries the workshop refund or the one-signature purchase settlement. For the earlier browser purchase, choose **Check the receipt** on the separate-payment card and then **Save CSV**. Recovery shows its elapsed time in the browser. A pasted receipt from elsewhere requires entering its hash and selecting **Rebuild** first.

The [Playwright drill](scripts/measure-recovery.ts) automated these two clicks in fresh 390 × 844 Chromium contexts. It compared each file byte for byte against a separate Node replay of the saved ledger data. All 33 downloads agreed. Each timing row names the receipt used. The one-signature cart covers routes 19 and 20. The earlier browser checkout covers routes 9 and 10. The two clients use the same verification library. No manual hash entry or wallet approval was needed for the built-in examples.

| Start | Horizon responses | [Live check](proof/recovery-live.json), one run each | [Local replay](proof/recovery-replay.json), median of ten | CSV |
| --- | ---: | ---: | ---: | ---: |
| Workshop refund | 12 | 3.400 s | 21 ms | 983 bytes |
| [One-signature checkout](proof/run-eef09258.json) | 5 | 2.167 s | 28 ms | 492 bytes |
| [Browser checkout](proof/run-4dfb3bc4.json) | 6 | 2.096 s | 25 ms | 491 bytes |

The clock starts when the recovery page begins processing the hash and stops when the CSV link and checks are ready. It excludes the initial page navigation, scrolls, the file transfer and any human reading or decisions. The live check reads public testnet Horizon from a local production build. The replay intercepts those same requests with saved responses. The browser shows the measured time locally and sends no analytics. Network timings vary.

```sh
npm run build
npx playwright install chromium --only-shell
npm run --silent measure:recovery
npm run --silent measure:recovery -- --live
```

Only the final command reads Horizon. Neither drill signs a payment or contacts a real shop.
