# Pigeonhole

**Stellar USDC invoices without payment memos.**

**[Take the 90-second tour](https://pigeonhole-nu.vercel.app/#judge)** · [Verify the merchant refund](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) · [Run the merchant drill](https://github.com/Sanchay117/pigeonhole/blob/main/integration/README.md#one-command-check)

**Two refund proposals both balance. Only one cancels the right seat.** Choose **Cancel A instead**, then **Cancel B**. The reviewer compares the proposed book with the shop’s actual cancellation. Choose **Verify saved receipts** to check three separate returns without a wallet.

| What went wrong | Who authorized the return | Test USDC back |
| --- | --- | ---: |
| A received 14 and B was canceled before payout | Shop and reviewer at close | 14 |
| Both services stopped after A. B was canceled after both tickets were paid | Shop and reviewer, from the organizer’s own balance | 12 |
| A new deposit arrived after payout | Original payer and reviewer | 2 |

The [restart log](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-05822e22.json) and [refund imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/merchant-05822e22.json) come from a synthetic pretix shop. One operator ran both signing roles. Stellar proves the transfers and authorizations. The process interruption and ticket states were observed locally.

[Try the live demo](https://pigeonhole-nu.vercel.app/) · [Recover a real testnet receipt](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407)

One buyer owes 12 USDC on each of two invoices. A 12 USDC payment reaches the shop's shared account without a memo. The amount and sender match both orders.

Pigeonhole gives each invoice its own **[Protocol 30 W address](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)**. It combines one shared Soroban contract with a 64-bit invoice ID. The buyer sends USDC directly through the Stellar Asset Contract, and the destination carries the ID. The shop and a reviewer sign one close that keeps the price of each funded active seat and returns unapplied money to the enrolled buyer in a reviewed checkout. If a payment arrives late, the payer and reviewer can return it separately. The refund hash lets the shop rebuild the invoice CSV from public Stellar history.

**[Verify a cancellation and an overpayment in one close](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc)**. Two seats cost 12 test USDC each. A buyer sent 14 to A and 12 to B. The organizer canceled B before payout. The shop kept 12 for A. The buyer received the 2 USDC surplus on A and all 12 for B in [one return](https://horizon-testnet.stellar.org/transactions/68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc/effects). [Two local pretix imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-68af9ae6.json) confirmed A once and left B canceled. This exercise used direct testnet deposits. The checkout wallet blocks a 14 USDC draft.

**[Who can refund a late payment?](https://pigeonhole-nu.vercel.app/#settlement)** The shop signer has gone offline. A buyer sends another 2 test USDC. Choose **Verify saved receipts** to check three purchases and a separate [late return](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799). The payer and reviewer signed the refund without the shop. Switch the shop back online to see when a classic 2 of 2 account catches up.

**[Varial signed both seats](https://pigeonhole-nu.vercel.app/recover.html#a8e098702664d21f17568ee5f1dd53fbc32ef67694cdae7af373d109f64b39a6)**. The browser reloaded after A, signed only B on return and passed a separate reviewer check after a swapped proposal was refused. [Two local imports](https://github.com/Sanchay117/pigeonhole/blob/main/proof/pretix-a8e09870.json) left one confirmation per seat. One operator ran the test shop and reviewer. [Wallet instructions](https://github.com/Sanchay117/pigeonhole/blob/main/CHECKOUT.md#varial-on-testnet).

[Compare routing](https://pigeonhole-nu.vercel.app/#compare). An M address already carries the seat ID without a memo. For ordinary sales, our [atomic M checkout](https://github.com/Sanchay117/pigeonhole/blob/main/SETTLEMENT.md) paid both seats with one buyer signature. On the same nine synthetic cases, Pigeonhole improved from 10 to **14 of 14 active seats**, matching M. Both had zero wrong or duplicate confirmations. W required four extra review decisions and eliminated three forced rebookings. With the shop offline, the buyer and reviewer could still return late credits. At the comparison cutoff, three post-payout cancellations left 36 USDC for organizer review in each design. In a [follow-up host test](https://github.com/Sanchay117/pigeonhole/blob/main/contract/src/parity.rs), funded shops and reviewers returned all 36 through the compiled W contract. These funds stay owed while the organizer is offline.

![The Protocol 30 inbox shows three paid invoices, one open invoice and a returned transfer.](launch/inbox.png)

[**Resume after seat A**](https://pigeonhole-nu.vercel.app/#resume). Replay the earlier built-in browser wallet run, lose a payment checkpoint and check the public receipt before continuing.

[**Recover after data loss**](https://pigeonhole-nu.vercel.app/#disaster). Start with an empty ledger and one refund hash. Rebuild five transactions, check the surviving orders and import twice. In this separate [recovery drill](https://github.com/Sanchay117/pigeonhole/blob/main/RECOVERY.md), one paid seat was canceled. Its ticket stays on hold.

## More ways to try it without a wallet

1. [**Inbox**](https://pigeonhole-nu.vercel.app/). Select INK-041 to see its W address. In this workshop, 54 test USDC arrived. Only 42 reached the right invoices. Open the unassigned transfer to see why the other 12 went back.
2. [**Checkout**](https://pigeonhole-nu.vercel.app/#checkout). Swap the addresses of two 12 USDC seats. The total stays at 24, yet both transfers are blocked. Restore exact payments and rehearse locally. Then choose **Verify saved signatures** to check the [recorded browser checkout](CHECKOUT.md#browser-interruption-on-stellar-testnet). This is a separate 24 USDC run.
3. [**Challenge**](https://pigeonhole-nu.vercel.app/#challenge). Choose **Swap two receipts** and run the check. The reviewer catches the changed destinations even though the amounts agree. Five more cases cover altered invoices, reserves, refunds and ticket orders.
4. [**Recover**](https://pigeonhole-nu.vercel.app/recover.html#db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407). Start with the late refund hash. Download the CSV and check the [original payouts](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) and [separate 2 USDC return](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects). If Horizon is unavailable, replay the saved responses.

![The challenge page shows all six checks completed, including a repeat claim.](launch/challenge.png)

## Where this fits

Pigeonhole fits a workshop selling fixed-price seats to known wallets. The [pretix provider](integration/README.md) checks the event, order and current booking status before confirmation. A buyer can make an exact transfer for each seat. The organizer can trace a payment even when the buyer leaves out the memo.

**[Check the testnet run](CHECKOUT.md#a-wallet-a-reviewer-and-two-pretix-orders).** A disposable Stellar CLI wallet signed two transfers. A separate reviewer terminal read the local orders and scanned the till. It refused swapped receipts before approving a [24 USDC close](https://pigeonhole-nu.vercel.app/recover.html#578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7). [Two local imports](proof/pretix-578a5577.json) left one confirmed payment on each order. One operator ran both terminals.

**[Try the checkout trial](https://pigeonhole-nu.vercel.app/#trial).** With all seven drafts corrected, the [current policy](https://github.com/Sanchay117/pigeonhole/blob/main/proof/current-trial.json) confirmed 28 of 31 intended tickets, tying checked references. It needed five reviews versus four and left 12 test dollars unresolved versus 48 before any merchant refunds. Switch off **Keep funded seats** for the original trial. In the [16 synthetic carts](TRIAL.md), ordinary bank import confirmed 24 and needed nine reviews. Move the slider to model abandonment. If two buyers leave instead of fixing their drafts, the current policy also confirms 24.

The [original 20 batches](COMPARISON.md) measure payments that already arrived. In that setting pretix confirmed more intended tickets. Those full returns could make the buyer pay again. For a shop that regularly accepts combined transfers, the bank importer's ability to split them can be more useful.

## Run locally

Use Node 24 and npm. The web app includes a built contract. No API credentials or wallet extension are required.

```sh
npm ci
npm run dev
```

The opening screen uses [saved testnet receipts](proof/run-7515ed0f.json). **More** opens the ticket checks, the comparison tools, payment evidence and a read-only observer. **Run live demo** creates a fresh public testnet deployment using free test USDC or XLM. Never send funds to sample addresses.

For a local merchant check, run `npm run merchant` on macOS or Linux with Node 24, uv and [native dependencies](integration/README.md#one-command-check). It prepares missing packages, runs a process failure drill, verifies the saved checkout and exercises real local pretix imports. It creates no public transactions. For a quick financial replay after `npm ci`, run `npm run --silent replay -- --merchant`.

### Independent checks

| Command | What it checks |
| --- | --- |
| `npm run check` | Offline tests, production build, seven saved recoveries and a ticket import example |
| `npm run checkout` | Checkout amounts, destination checks and recorded payments |
| `npm run audit:checkout` | Varial, built-in browser and CLI signatures, signed rejection counts and pretix import history. Add `-- --live` to read public Horizon |
| `npm run settlement` | Atomic M, Varial, the 14 USDC return, separate late refund signatures and nine paired cases |
| `npm run trial` | Two-seat drafts, reviews, retries and local import timings |
| `npm run compare` | The 20 spreadsheet, pretix and Pigeonhole batches |
| `npm run verify` | The workshop receipts against public Horizon |

In the [organizer drill](TRIAL.md#organizer-recovery-drill), **Recover** followed by **Save CSV** reproduced the same files across 20 local replays and two live Horizon checks. Checkout follows its own 24 USDC close. Inbox follows the separate workshop refund.

Rebuild the invoice CSV from the refund hash using Horizon, or replay the same receipt offline.

```sh
npm run --silent recover -- db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407 > invoices.csv
npm run --silent replay
```

## What the ledger shows

| Testnet run | Original close | Later deposit and return |
| --- | --- | --- |
| [Unapproved payer](proof/run-d625e4ba.json) | [42 paid, 12 returned and 1 reserved](https://horizon-testnet.stellar.org/transactions/d625e4baf89729710764753dfb9bb11e3b0b0444d17afd8bf3cb890d4bc64960) | [1 reclaimed](https://horizon-testnet.stellar.org/transactions/f17d5b36dfdff38cc2335d3e2ec9c3f25a0249eeed1953ca1160840bb9beb989/effects) and [a different 2 returned](https://horizon-testnet.stellar.org/transactions/7409d561e5bec45f351280aa169fe055b3dd8139f7218c312d831a84af526f50/effects) |
| [Bound order file](proof/run-98647abf.json) | [Original order commitments](https://horizon-testnet.stellar.org/transactions/c847720fa4d8f0e34eb2979f6a43fa07a1dc3ccb635dfffa580d466fec31c7c6) | [Recover this batch](https://horizon-testnet.stellar.org/transactions/32f88080cbf324c5d79c3134b902e997796c7f24c0f0c3dd54820ae01bfe8e85) |
| [Browser wallet reload](proof/pretix-4dfb3bc4.json) | [One reload between transfers](https://horizon-testnet.stellar.org/transactions/4dfb3bc4d6dc80f60e7e0c82b093babcca11d63ba8b2bae7e41b09dcbe9e6fb6/effects) | `npm run --silent replay -- --browser` |
| [Stellar CLI wallet](proof/pretix-578a5577.json) | [Two transfers and a separate reviewer](https://horizon-testnet.stellar.org/transactions/578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7/effects) | No late transfer |
| [Local pretix checkout](proof/pretix-689a9409.json) | [Two orders settled for 24 test USDC](https://horizon-testnet.stellar.org/transactions/689a94094d32b98ba7b49d0658d56d45f3c04f0e3b75983989886aa161022d71/effects) | [2 returned](https://horizon-testnet.stellar.org/transactions/8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799/effects) |
| [20-invoice XLM run](proof/run-2c60bfa3.json) | [20 matched at close](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468/effects) | [Measured fees](proof/fees-2c60bfa3.json) |
| [USDC workshop](proof/run-7515ed0f.json) | [42 to the shop and 12 back](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) | [2 to closed route 4104](https://horizon-testnet.stellar.org/transactions/0e483aa1c25b057860948743eb85128243712007473483e361a3715463af7fc7) and [2 back](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) |
| [Three XLM buyers](proof/run-3744b105.json) | [20 paid and 30 returned](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects) | [2 back](https://horizon-testnet.stellar.org/transactions/73c895dacdbf1368bda894e2a26f1498b6de8ea1d040eb5cdef545d5cbfbde0f/effects) |
| [Manual approval in a second terminal](proof/run-2557b9c2.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/2557b9c2927699a8fd5ea3317565f4eb97e518c9c2ba7f9b478ab112b09eae8d) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/e67b68176f0476e691b0e38a15b2d87f663ef8c79bf25d4a9c764e754d29d30b/effects) |
| [Browser worker](proof/run-52497648.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/52497648b1c4ea9bd78e2b05730d59de7e9e07fb34b3f7df9c2a8fdec2b4e724) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/3a3ce1b3b7aa67a8542a8c90fc431d14489043bc7640ae27517b3466640225d4/effects) |
| [Reviewer restart](proof/run-f131543a.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) | [First return](https://horizon-testnet.stellar.org/transactions/2b666da4a3f5e9e756f5649c730b9093a65534ed72f27605ececc5b3af5199b4/effects), then [another payer's deposit](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f) and [second return](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) |

The [workshop contract](https://horizon-testnet.stellar.org/transactions/726dfe4d6e27368b9ff83be3e2129ea1bb9766ce18281c6ee0b844cd51d55cb1) is `CAE2RNAXDWYJ46IZXW5SV2VHBM7B43Y3QJ4UVJYPPC5KFDQA5YSZVB5Q`. Its [funding transaction](https://horizon-testnet.stellar.org/transactions/e57ae431e83ea415d0d64f76ecbb373c192b7bfb01ef005204194c38e60a044b) creates trustlines and obtains test USDC using free test XLM. [Asset validation](lib/assets.ts) pins the [documented test issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) and derives its Stellar Asset Contract (SAC) on testnet. A token that only shares the symbol cannot satisfy this book.

| Invoice | Due in test USDC | Before close | Result |
| --- | ---: | --- | --- |
| INK-041 | 12 | [12 to route 4101](https://horizon-testnet.stellar.org/transactions/7c73c9d89255016d0b2ffad79155691e1d4dfb6619d753148b2d051ed9f1e481) | Matched |
| INK-042 | 12 | [12 to 4102, paid first](https://horizon-testnet.stellar.org/transactions/550f3aead1d4d1c523e2264d1d4cebd727e55d13fc7f3ff42dbf938289baacaa) | Matched |
| INK-043 | 18 | [6](https://horizon-testnet.stellar.org/transactions/f27deae08a28a1f75a022bd101d012ff0bcd0b113bac205815b6b02649d54e82) and [12](https://horizon-testnet.stellar.org/transactions/0fcbf2d5c322748cef8d613b3042239dca84cda6a701c98174ff78c7b04aeb73) to 4103 | Matched |
| INK-044 | 12 | No transfer to 4104 | Open |
| Unknown purpose | | [12 to the bare contract](https://horizon-testnet.stellar.org/transactions/1226fbf7c257f22de8a2c57711b78b103664a8ddd15406eb4c950b4d7d958f2e) | Returned |

## How settlement works

1. The [Soroban till](contract/src/lib.rs) fixes one asset, treasury, reviewer and order list at deployment. Each [Protocol 30 W address](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide) represents one C contract and a uint64 invoice ID. A direct Stellar Asset Contract (SAC) transfer records this ID in its [event](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md).
2. The shop decodes events. A [separate signer](lib/reviewer.ts) pins the approved orders, asset, shop and payer list. It [rebuilds each payment](lib/verify.ts) from Horizon and checks the full invocation against the simulated authorization tree before signing. A deliberately stale close missing the fifth deposit fails simulation with contract error 3.
3. The contract requires [shop and reviewer authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization), validates distinct hashes and an exact balance, then aggregates by route. In a [reviewed single-buyer checkout](CHECKOUT.md#settling-a-changed-cart), the signers commit the canceled IDs and the contract caps each eligible seat at its price. Canceled, short, untagged and unknown routes return in full. An extra payment never funds another seat. The general batch close retains its exact-only policy, returning excess routes in full. The separate reserve path isolates unenrolled direct deposits. A strict checkout pauses for investigation if it finds one. The transfers and final check that only the reserve remains are atomic.
4. A late claim needs the **payer and reviewer**. The reviewer checks the original close, inclusion order, asset, source, destination and amount. The contract checks the original digest, blocks original and already-returned hashes, stores a persistent marker and sends the amount to the signing payer. No change to the closed orders. The runner simulates a repeat and expects error 5. Rejected simulations are local test results, never broadcast.
5. The [recovery page](app/recover.ts) verifies deployment, transaction hashes, authorization roles, the [journal digest](lib/book.ts) and the actual asset debits and credits. A refund links to its close. Each additional return has a separate receipt. The reserve total is signed at close. The list of excluded hashes is checked in the proof file and by the reviewer, while the contract only stores their aggregate. A reserve reclaim and a late return share the same replay protection.

## Scope and limits

- **Stellar testnet.** The workshop and orders are synthetic. The developer operated both signing roles. Public Horizon supplies inclusion, ordering, success and effects. RPC, Friendbot and a liquid test USDC path are needed for fresh USDC runs. A reset or unavailable history can prevent recovery. Saved responses support offline checks only.
- **History is attested.** The contract cannot query old transactions. It trusts the shop and reviewer at close, or the payer and reviewer for late returns. Collusion can misdirect funds, including other late deposits. A worker or second process on the same machine does not create independent operators. Losing a required key can block returns.
- **One close per till.** Each on-chain list is capped at 20. The [largest recorded batch](BENCHMARK.md) has 20 payments. A verifier checks each unenrolled deposit before accepting a reserve. Resource limits, ongoing arrivals, missing history or indirect deposits can still block closure. Unsupported assets and indirect payments are outside recovery. USDC recipients must keep their trustlines active.
- **Direct, known payers.** Use self-controlled G accounts and a wallet that supports [W destinations on direct SAC transfers](https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos). A classic Payment operation cannot pay a W address. Each seat transfer confirms separately. An exchange may not credit a returned payment. Proof of routing cannot establish intent or delivery.
- **Public metadata.** Routes, invoice references, amounts and accounts are public. Use fictional orders. Original private ticket mappings cannot be reconstructed from the ledger. No production deployment, custody service or external audit is claimed.

See [Operations](OPERATIONS.md) for the separate reviewer, late claims, ticket adapter, both CSV flows and reproducible Wasm build. Built for [Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). [MIT](LICENSE) applies to original code. Dependencies retain their own licenses.
