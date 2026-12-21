# Reproducing the measurements

For ticket decisions, see the [20-batch comparison with a spreadsheet and pretix](COMPARISON.md). That experiment uses synthetic payments and local checkouts.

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
