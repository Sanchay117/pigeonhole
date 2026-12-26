# Reproducing the measurements

For ticket decisions, see the [20-batch comparison with a spreadsheet and pretix](COMPARISON.md). That experiment uses synthetic payments and local checkouts.

## Two-seat checkout

All three [recorded checkouts](CHECKOUT.md) paid the same 24 test USDC in two transfers. Each used a new shop, buyer, reviewer and till. Both browser runs reloaded between payments. In each run we deliberately submitted a swapped pair of receipt IDs to the reviewer before presenting the correct book.

| Ledger interval | Browser wallet | Stellar CLI | Varial |
| --- | ---: | ---: | ---: |
| Shop funded to till deployed | 30 s | 40 s | 40 s |
| Deployment to second seat confirmed | 25 s | 25 s | 80 s |
| Second seat to approved close | 30 s | 30 s | 25 s |
| First funding to close | **85 s** | **95 s** | **145 s** |
| Total fees across ten testnet transactions | 0.0228309 XLM | 0.0228310 XLM | 0.0228308 XLM |

These are elapsed times between Horizon ledger timestamps. Setup includes creating the buyer and reviewer accounts, trustlines, acquiring test USDC, uploading the contract and deploying the till. The last interval includes discovery, the rejection exercise, reviewer consent and confirmation. It does not isolate the time spent by the operator. The total excludes creating the local orders, enrollment before funding and pretix imports after close. The fees include the faucet transaction. They exclude starting balances and the XLM exchanged for test USDC.

The [three public histories](proof/checkout-cost.json) include all ten transaction hashes per checkout, ledger numbers, timestamps and fees in stroops. Run `npm run audit:checkout` to check the saved inputs and all three signed books. Run `npm run audit:checkout -- --live` to re-read the transactions and verify the setup operations, envelope hashes, signers, fees and time boundaries against Horizon. Both commands are read-only. For private state verification on the original shop only, add `--local` after the separator.

One observation per wallet cannot establish a speed difference. The [atomic M comparison](SETTLEMENT.md#public-purchases-and-timing) separates the scripted classic checkout from the manually inspected Varial purchase. Neither measures demand or human time saved.

## One live testnet run

Twenty invoices and 20 deposits from one generated buyer exercised the contract's list limit. Every invoice cost 1 test XLM. The deposits arrived in reverse route order. Starting with the contract address, the observer discovered all 20 and reconstructed the original digest before the reviewer signed. One late deposit was sent and returned separately.

| Stage | Client timing | Fee in test XLM |
| --- | ---: | ---: |
| Upload and deployment | Not timed | 0.1219130 |
| 20 sequential payment calls | 4.719 s median, 5.920 s p95 | 0.0857413 total |
| Address-only discovery | 4.367 s | Read only |
| [Atomic close](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468) | 10.107 s | 0.0731205 |
| Late deposit and return | Not timed | 0.0121975 total |

[Recorded timings and XDR](proof/run-2c60bfa3.json) · [Horizon fees by hash](proof/fees-2c60bfa3.json)

Timings are wall time measured by the client. Payments include transaction preparation and confirmation polling. Close includes simulation, separate reviewer reads and signing, submission and confirmation polling. The median averages observations 10 and 11. P95 uses nearest rank. These are observations for one network run. Account creation, funding and rejected simulations are outside the fee table. This does not measure concurrent throughput, worst-case refunds or mainnet costs.

```sh
npm run fees
npm run rehearse -- examples/limit-orders.csv examples/limit-payments.csv --discover
```

The first command re-verifies the recorded close and reads fee_charged from Horizon. The second creates new public testnet transactions with disposable keys. Pass its saved file to `npm run fees -- proof/run-XXXXXXXX.json` for fresh fees.

## Deterministic offline experiment

```sh
npm run benchmark -- --compare
```

The [runner](scripts/benchmark.ts) uses seed 1346916172 to generate 10,000 synthetic books split equally between USDC and XLM. It samples real transfer events with synthetic transaction IDs, varies invoice subsets, amounts and payment multiplicity, and injects duplicate imports, wrong assets and unrelated destinations. The comparison uses known routes and amounts from the source scenarios, integer totals independent of the event decoder, and reversed input order. A failing case prints its index and sets a nonzero exit status.

All 10,000 matched their expected row states, totals, returned amounts, exception counts and replay digests. The run included 17,444 duplicate imports, 18,687 partial and 10,513 excess invoice rows. The [result file](proof/benchmark.json) records p50 and p95 for one local reconciliation per case, excluding generation and the second replay. Repeating the run compares the aggregate result digest and case counts, excluding machine-dependent timings.

These synthetic books reuse a finite set of event shapes. They measure local accounting logic. They do not represent customers, live transfers, security audits or evidence of demand.
