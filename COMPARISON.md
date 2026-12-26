# Which tickets get paid?

These 20 batches use the original exact-only close. See the [paired rerun](SETTLEMENT.md) for the current single-buyer cancellation and surplus rules.

**A buyer wants seat A. The payment reference says B.** The spreadsheet and pretix bank importer confirm B. Pigeonhole confirms A because the transfer went to A's address. Put the mistake in the address instead and the result reverses. If both labels say B, all three confirm the wrong ticket.

Open [Spreadsheet and pretix](https://pigeonhole-nu.vercel.app/#workflows) under **More**. Start with **Reference points to B**, then choose **Try the same mistake on the route**. The price and intended ticket stay fixed. Toggle **Count wrong and missed tickets** to see why a balanced till can still leave a customer without their seat.

[The separate checkout trial](TRIAL.md) starts before buyers pay. It tests both guarded references and guarded routes and models abandoned carts.

## Results

We tested 20 synthetic batches with 40 orders, 29 transfers, $338 received and 24 intended tickets. Each workflow saw the same scenarios. All three confirmed the same nine intended tickets in the five control batches.

| Workflow | Correct of 24 | Wrong | Missed | Batches with unresolved funds | Batches with funds or ticket issues | Applied | Returned | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Spreadsheet | 14 | 3 | 10 | 9 | 12 | $204 | $0 | $134 |
| pretix bank transfer | 19 | 3 | 5 | 8 | 11 | $264 | $0 | $74 |
| Pigeonhole | 15 | 2 | 9 | 3 | 11 | $204 | $109 | $25 |

**Pigeonhole left fewer batches with money to resolve.** Of its $25 unresolved, $12 belongs to an order canceled before import. Two deposits of $12 and $1 from unenrolled senders stay reserved at close. The $109 in returns is modeled. No money moved in this experiment.

**pretix confirmed four more intended tickets.** It split a single $24 transfer naming two orders, honored an $18 payment for a $12 order and honored one of two separate $12 payments for the same seat. Pigeonhole returned the full amount in each case. Across all seven batches with returns, seven intended tickets stayed unpaid. Buyers may need to pay again.

We fixed the [cases](examples/comparison.json) and test plan in commit `5d819c1` before running the comparison. After seeing the results, we also counted batches with **any** unresolved funds, wrong confirmations or misses, once each. Under that broader measure Pigeonhole and pretix tie at 11 of 20. Neither count measures staff time.

The tie depends on the case mix. Pigeonhole avoided issues that affected pretix in all three reference errors and the short payment. pretix avoided issues that affected Pigeonhole in all three route errors and the combined payment. They agreed on whether an issue occurred in the other 12 batches. We have no data on how common these cases are in real workshops.

For a workshop taking direct transfers from enrolled wallets, Pigeonhole fits a policy of returning non-exact payments at close. The [pretix bank import](https://docs.pretix.eu/guides/payment/bank-transfer/) handled the combined payment better. An address identifies where the payment landed. The buyer can still choose the wrong one.

### Follow-up experiment with a different checkout

Open **Checkout** and follow the link to the single 24 USDC payment. The original buyer sent all 24 to A, leaving B unpaid. Exact settlement returned all 24. The [new checkout](CHECKOUT.md) prepares one 12 USDC transfer for each selected seat and blocks an address swap. Both seats matched in the corrected rehearsal. This changes the payments before signing. The original 20 batches and their scores above stay fixed.

![The comparison shows all three workflows and a buyer who intended seat A but named B in the bank reference.](launch/comparison.png)

## Test plan

Twenty synthetic batches each contain two 12 USD workshop seats. Every method sees the same incoming payments in the same order. The [fixture](examples/comparison.json) fixes the organizer's intended ticket list before any matcher runs. Only the scorer reads that list. A test USDC represents one USD in this exercise.

The question is which tickets should be marked paid at import. The organizer accepts active orders fully funded by an enrolled buyer. An overpayment can cover one seat with the balance owed back. A combined payment can cover two seats. A canceled order or an unrelated sender cannot authorize a ticket. These are the test organizer's choices. A merchant with different policies might score a different result.

- The spreadsheet sums payments by normalized event and order reference, including installments. It requires an exact total on an active order. It never guesses from price.
- The pretix bank transfer plugin receives the reference, amount, date and payer and applies its own order matching.
- Pigeonhole receives the corresponding route, amount and sender, partitions unenrolled credits and runs its reconciliation logic. The test provider checks the order at import. Returns are calculated under the exact settlement policy. No test payment is sent.

A correct confirmation marks an intended ticket paid. A wrong confirmation marks a different ticket paid. A missed ticket is an intended ticket that stays unconfirmed. An order can only count once per measure. The scorer also tracks funds applied to confirmed tickets, automatic returns and unresolved funds. Applied money is capped at face value, including on a mistaken confirmation. The three amounts must sum to gross receipts for every workflow and batch.

Count a batch with unresolved funds once as a proxy for manual follow-up. This includes reserves, partial payments left pending, unallocated funds, overages and cancellation reviews. A full reversal can leave the intended ticket unpaid and require another payment. Silent errors, buyer retries, setup, fees and time spent are outside this workload measure. Report misses and wrong confirmations alongside it.

The three reference faults have matching route faults. Keep these groups separate when interpreting results. The mix deliberately tests edge cases and cannot estimate their prevalence or operator time saved.

## Reproduce the results

With Node 24, install the dependencies once with `npm ci`. The following commands run offline. The CSV has one row per batch and workflow, including cancellations and the original payment labels in arrival order. JSON preserves each payment as a separate record.

```sh
npm run compare
npm run --silent compare -- --group="Route errors"
npm run --silent compare -- --csv > decisions.csv
npm run --silent compare -- --json > decisions.json
```

The [scorer](lib/comparison.ts) recalculates the spreadsheet rule and the [Stellar event simulation](lib/comparison-input.ts), then checks the [captured pretix outcomes](proof/comparison-pretix.json) against the input digest and settlement. Only the scorer sees the intended ticket list. The simulation feeds synthetic events into the same sender partition and reconciliation functions the app uses. The [testnet measurements](BENCHMARK.md) cover separate ledger activity.

### Check the formulas

Open the [editable workbook](public/comparison.xlsx). In a copy, change the blank reference in `Transfers!E16` to `INK-A0AAA`. The spreadsheet should confirm one more intended ticket and leave $12 less unresolved. The app always uses the original cases. With Python 3 and LibreOffice's `soffice` on your path, run `npm run compare:sheet` to recalculate a temporary copy and check every transfer, ticket and batch against the scorer.

### Run the actual pretix imports

Use Python 3.12, uv and the [pretix system dependencies](integration/README.md). Run from the repository root after `npm ci`. Skip environment creation if you already installed the local provider.

```sh
uv venv --python 3.12 .local/pretix-env
uv pip install --python .local/pretix-env/bin/python -e integration
export PRETIX_CONFIG_FILE="$PWD/integration/pretix.cfg"
export DATA_DIR="$PWD/.local/pretix-data"
# On Apple Silicon with Homebrew, also export DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib
.local/pretix-env/bin/python -m pretix test integration.test_checkout integration.test_comparison
```

The [Django test](integration/test_comparison.py) creates separate test-mode checkouts for the two providers in a temporary database. It passes synthetic statement rows to the pretix 2026.10.2 bank importer in order, assigning each transfer a distinct date and ID. The Pigeonhole provider receives simulated settlement states for the corresponding order slots. Both runs read the actual paid orders, repeat the import and check for changes. This tests confirmation logic without a bank connection, a storefront, a signed transaction or a live shop. Set `PIGEONHOLE_CAPTURE=1` only to intentionally replace the saved outcomes.

### Check the browser

Install the Playwright browser once with `npx playwright install chromium --only-shell`, or set `CHROMIUM_PATH` to an installed Chromium executable. Run `npm run compare:browser` to build and exercise the local production preview. It checks filters, both counting rules, paired errors, downloads, checkout corrections and layout at 28 widths with external requests blocked.

The same test walks through amount-only matching, ticket cancellation and all six reviewer challenges. It serves saved Horizon responses to the recovery page, then simulates an outage and checks that the clearly labeled offline replay exports an identical CSV.
