# One checkout, three Stellar routes

[Compare routing](https://pigeonhole-nu.vercel.app/#compare). A buyer owes 12 test USDC on each of two seats. A is route 4101 and B is 4102. In each example the second payment points to B. Change the first one and inspect both unsigned envelopes.

| Method | Where the ID goes | If A loses its ID and both transfers go through | If both transfers point to B |
| --- | --- | --- | --- |
| Classic G + memo | Separate memo ID | Shop gets 24, including 12 for review | Shop gets 24, both credits need review |
| Classic M | ID in the muxed account address | Bare G gets 12 for review, B gets 12 | Shop gets 24, both credits need review |
| Protocol 30 W | ID in the muxed contract address | At approved close, shop gets 12 and payer gets 12 back | At approved close, both seats stay unpaid and payer gets 24 back |

With correct instructions all three checkouts accept both transfers. With a missing or incorrect ID all three can block the error before signing. **M already supports routing without a memo.** For a service that only needs to identify a deposit, a muxed account can be enough.

Pigeonhole is useful when the seller wants the contract to hold funds for a joint decision. The [reviewer](lib/strict-reviewer.ts) verifies deposits, pauses irregular carts for explicit consent and signs a book with the shop. The on-chain close records the deployment and deposit references used in [recovery](RECOVERY.md). Direct classic payments credit an account immediately. A classic operator can separately build review, refund and recovery services.

## What is measured

The [SDK example](lib/routing.ts) constructs six unsigned testnet envelopes, serializes them and decodes the payer, asset, amount and ID. The classic examples decode the base account and memo or muxed ID. The W path calls the USDC Stellar Asset Contract directly and passes both envelopes through the same reconciliation function used in receipt recovery. The experiment normalizes the decoded instructions to one seat and amount check. The live wallet also checks the full prepared call and authorizations.

The table models bypassing checkout. Our classic importer groups by ID and marks a whole overpaid order for review. The W example assumes an enrolled payer, explicit exception approval and both signatures. The refund for B covers the entire overpaid order, including its exact-price portion. These projections measure neither wallet compatibility nor buyer error frequency. The [16-cart comparison](TRIAL.md) tests a different question about order outcomes.

Run `node --import tsx --test tests/routing.test.ts` after `npm ci`. The [tests](tests/routing.test.ts) cover missing and unknown IDs, wrong seats, swapped routes, incorrect amounts, actual muxed IDs and cash outcomes. [Browser checks](scripts/check-comparison.ts) cover all three controls and decoded transfers.

## Can a classic checkout use fewer signatures?

Yes. The interactive comparison varies one instruction at a time. A stronger classic checkout can bundle both M-address payments in one [atomic transaction](https://developers.stellar.org/docs/learn/fundamentals/transactions/operations-and-transactions). The [offline control](tests/muxed-cart.test.ts) uses routes 9 and 10, amounts, order references, issuer and shop from the recorded browser checkout, with a new disposable buyer. It also includes a hash of the order list and participants in the transaction memo.

```sh
node --import tsx --test tests/muxed-cart.test.ts
```

The test checks the serialized transaction, signs it once and verifies the returned envelope. It rejects swapped or repeated destinations, a one-stroop amount change, a different shop and a different commitment. We left the disposable buyer unfunded. The test measures transaction structure and signature count only. No classic payment was submitted.

For a two-seat purchase this design removes the interruption between payment signatures. Pigeonhole currently asks for two separate transfers plus joint approval at close. Its proposed benefit comes later, when signers decide which deposits to release or return and an operator needs to reconstruct that decision. A classic shop could retain its own order manifest, index transfers, add multisignature controls and link refunds. A fair operations comparison has to give it those options and count setup, review and buyer retries on both sides.
