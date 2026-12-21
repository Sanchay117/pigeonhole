# Pigeonhole

**[Open the live demo](https://pigeonhole-nu.vercel.app/)** · [Try checkout](https://pigeonhole-nu.vercel.app/#checkout) · [Compare workflows](https://pigeonhole-nu.vercel.app/#compare) · [Take the challenge](https://pigeonhole-nu.vercel.app/#challenge)

**54 USDC billed. 54 received. Should every ticket be issued?**

A workshop organizer sees four orders and five transfers from one wallet. All 24 ways to allocate the payments by amount would mark the last ticket paid. No payment named that ticket before close. Pigeonhole uses Stellar routing IDs to settle the three exact matches, return the unassigned payment and reconstruct the book if the spreadsheet disappears.

[Watch the 59-second walkthrough](launch/Pigeonhole.mp4) · [Inspect the USDC close](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) · [Verify the late return](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) · [Reproduce the restart test](OPERATIONS.md)

![The testnet workshop shows three matches, an open invoice and a returned transfer.](launch/inbox.png)

## What to try first

Open **Checkout** with seats A and B selected. Swap their addresses. Both cost 12 USDC, so the total stays at 24. The buyer sees two errors before signing. Restore the exact payments and rehearse to match both seats offline. [Watch the checkout](launch/Checkout.mp4) or [inspect the checks and test coverage](CHECKOUT.md).

In the [public testnet checkout](CHECKOUT.md#one-public-testnet-checkout), two 12 USDC transfers paid the shop 24. We imported the same close twice into a local pretix test shop. Each order was confirmed once. [Check the 24 USDC receipt](https://pigeonhole-nu.vercel.app/recover.html#0ee32d47907876432b39d1267be9d5a86e72f6497f4636577294b5fc9246ece3) or run `npm run --silent replay -- --checkout` after installation.

Open **Compare** to try the [same 20 synthetic batches](COMPARISON.md) in an [editable spreadsheet](public/comparison.xlsx), the pretix bank importer and Pigeonhole. A buyer wants seat A but names B in the bank reference. Try the same mistake on the route, then count missed tickets alongside unresolved funds. Run `npm run compare` to reproduce the results offline after setup.

Open **Challenge** and try to approve an unrelated ticket order, hide an extra deposit or redirect a refund. Six exercises use copies of public ledger records. The optional repeat simulation calls Stellar without signing or broadcasting. See the [measurement report](BENCHMARK.md) and [local pretix integration](integration/README.md).

![A judge attempts to include a stranger's payment in an invoice. The reviewer catches it.](launch/challenge.png)

## Run locally

Use Node 24 LTS and npm. No wallet extension, private keys, Rust installation or API credentials are needed for the web app.

```sh
npm ci
npm run dev
```

The opening screen uses [recorded testnet payments](proof/run-7515ed0f.json). The workshop and buyers are fictional. Never send funds to these addresses.

1. **Inbox**. Choose **Hide route IDs**, try another allocation, then reveal the routes. Four distinct payments of 12 can fill four slots in 24 permutations. The 6 must go to the kit. Only one 12 actually reached the kit route.
2. **Evidence**. Swap two equal receipts in a copy. The sum stays at 54 but the reviewer rejects the proposed transaction after checking the real destinations. This read-only exercise cannot submit a payment.
3. **Check both receipts**. A separate page needs just the refund hash. It downloads the upload, deployment, five payments, close, late payment, return and two sets of effects. Export CSV. A close hash alone covers only the original batch.
4. **Tickets**. Compare the same recovered USDC book with two synthetic pretix test-order exports. A canceled order goes on hold despite its exact payment. The missing payment remains unpaid. This view uses captured records for the example even after you run a fresh batch.
5. **Run live demo**. Select test USDC or XLM for a new public testnet deployment. Allow a few minutes. The browser keeps the reviewer in a worker and discards the keys afterward. Save the final refund hash. For claims after restart use the [manual reviewer](OPERATIONS.md).
6. **Use your data**. Choose **Watch till** with a Pigeonhole contract address. The observer reads the order list, discovers recent credits and refreshes every seven seconds. Try `CBRGKGS62MOBA3LI47HNGEKDUU4T3LUT27EO7DL4BJHK3AZAMBKVSNSN`. The closed book contains five payments. Two other transfers sit outside that book. The manual form also accepts up to 500 rows and 30 hashes. This page is read-only.

### Independent checks

```sh
npm run check
npm run checkout
npm run verify
npm run --silent recover -- db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407
```

The first command runs the offline tests, production build, two recorded recoveries and ticket example. The second checks the sample against live Horizon. The third prints a CSV without reading the saved book. Use `npm run --silent replay` or `npm run --silent replay -- --restart` to inspect captured responses without a network. Captures cannot establish live inclusion after a testnet reset.

## What the ledger shows

| Testnet run | Original close | Later deposit and return |
| --- | --- | --- |
| [Unapproved payer](proof/run-d625e4ba.json) | [42 paid, 12 returned and 1 reserved](https://horizon-testnet.stellar.org/transactions/d625e4baf89729710764753dfb9bb11e3b0b0444d17afd8bf3cb890d4bc64960) | [1 reclaimed](https://horizon-testnet.stellar.org/transactions/f17d5b36dfdff38cc2335d3e2ec9c3f25a0249eeed1953ca1160840bb9beb989/effects) and [a different 2 returned](https://horizon-testnet.stellar.org/transactions/7409d561e5bec45f351280aa169fe055b3dd8139f7218c312d831a84af526f50/effects) |
| [Bound order file](proof/run-98647abf.json) | [Original order commitments](https://horizon-testnet.stellar.org/transactions/c847720fa4d8f0e34eb2979f6a43fa07a1dc3ccb635dfffa580d466fec31c7c6) | [Recover this batch](https://horizon-testnet.stellar.org/transactions/32f88080cbf324c5d79c3134b902e997796c7f24c0f0c3dd54820ae01bfe8e85) |
| [Local pretix checkout](proof/pretix-689a9409.json) | [Two orders settled for 24 test USDC](https://horizon-testnet.stellar.org/transactions/689a94094d32b98ba7b49d0658d56d45f3c04f0e3b75983989886aa161022d71/effects) | [2 returned](https://horizon-testnet.stellar.org/transactions/8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799/effects) |
| [20-invoice XLM run](proof/run-2c60bfa3.json) | [20 matched at close](https://horizon-testnet.stellar.org/transactions/2c60bfa39a38c5e87271949b547379941728cb8c4aeb5e28256c0f7829f26468/effects) | [Measured fees](proof/fees-2c60bfa3.json) |
| [USDC workshop](proof/run-7515ed0f.json) | [42 to the shop and 12 back](https://horizon-testnet.stellar.org/transactions/7515ed0f41ca9818ab0583785eaabc7084b72e0c501b18064b553e9a063c1248/effects) | [2 to closed route 4104](https://horizon-testnet.stellar.org/transactions/0e483aa1c25b057860948743eb85128243712007473483e361a3715463af7fc7) and [2 back](https://horizon-testnet.stellar.org/transactions/db7764f73edc6c10e042ae62219ab95002893042b5a663241eceea59b22a1407/effects) |
| [Three XLM buyers](proof/run-3744b105.json) | [20 paid and 30 returned](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects) | [2 back](https://horizon-testnet.stellar.org/transactions/73c895dacdbf1368bda894e2a26f1498b6de8ea1d040eb5cdef545d5cbfbde0f/effects) |
| [Manual approval in a second terminal](proof/run-2557b9c2.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/2557b9c2927699a8fd5ea3317565f4eb97e518c9c2ba7f9b478ab112b09eae8d) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/e67b68176f0476e691b0e38a15b2d87f663ef8c79bf25d4a9c764e754d29d30b/effects) |
| [Browser worker](proof/run-52497648.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/52497648b1c4ea9bd78e2b05730d59de7e9e07fb34b3f7df9c2a8fdec2b4e724) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/3a3ce1b3b7aa67a8542a8c90fc431d14489043bc7640ae27517b3466640225d4/effects) |
| [Reviewer restart](proof/run-f131543a.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) | [First return](https://horizon-testnet.stellar.org/transactions/2b666da4a3f5e9e756f5649c730b9093a65534ed72f27605ececc5b3af5199b4/effects), then [another payer's deposit](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f) and [second return](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) |

Signatures establish the authorized accounts. Process boundaries and restart behavior were tested locally. These are developer-operated runs, with no customer or independent operator claims.

The [workshop contract](https://horizon-testnet.stellar.org/transactions/726dfe4d6e27368b9ff83be3e2129ea1bb9766ce18281c6ee0b844cd51d55cb1) is `CAE2RNAXDWYJ46IZXW5SV2VHBM7B43Y3QJ4UVJYPPC5KFDQA5YSZVB5Q`. Its [funding transaction](https://horizon-testnet.stellar.org/transactions/e57ae431e83ea415d0d64f76ecbb373c192b7bfb01ef005204194c38e60a044b) creates trustlines and obtains test USDC using free test XLM. [Asset validation](lib/assets.ts) pins the [documented test issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) and derives its Stellar Asset Contract (SAC) on testnet. A token that only shares the symbol cannot satisfy this book.

| Invoice | Due in test USDC | Before close | Result |
| --- | ---: | --- | --- |
| INK-041 | 12 | [12 to route 4101](https://horizon-testnet.stellar.org/transactions/7c73c9d89255016d0b2ffad79155691e1d4dfb6619d753148b2d051ed9f1e481) | Matched |
| INK-042 | 12 | [12 to 4102, paid first](https://horizon-testnet.stellar.org/transactions/550f3aead1d4d1c523e2264d1d4cebd727e55d13fc7f3ff42dbf938289baacaa) | Matched |
| INK-043 | 18 | [6](https://horizon-testnet.stellar.org/transactions/f27deae08a28a1f75a022bd101d012ff0bcd0b113bac205815b6b02649d54e82) and [12](https://horizon-testnet.stellar.org/transactions/0fcbf2d5c322748cef8d613b3042239dca84cda6a701c98174ff78c7b04aeb73) to 4103 | Matched |
| INK-044 | 12 | No transfer to 4104 | Open |
| Unknown purpose | | [12 to the bare contract](https://horizon-testnet.stellar.org/transactions/1226fbf7c257f22de8a2c57711b78b103664a8ddd15406eb4c950b4d7d958f2e) | Returned |

## How settlement works

1. The [Soroban till](contract/src/lib.rs) fixes one asset, treasury, reviewer and order list at deployment. Each [Protocol 30 W address](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide) represents one C contract and a uint64 invoice ID. A direct SAC transfer records this ID in its [event](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md).
2. The shop decodes events. A [separate signer](lib/reviewer.ts) pins the approved orders, asset, shop and payer list. It [rebuilds each payment](lib/verify.ts) from Horizon and checks the full invocation against the simulated authorization tree before signing. A deliberately stale close missing the fifth deposit fails simulation with contract error 3.
3. The contract requires [shop and reviewer authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization), validates distinct hashes and an exact balance, then aggregates by route. It pays the treasury for exact matches and reverses short, excess, untagged or unknown payments in full. Unenrolled direct deposits go into a separate reserve, even if they used a valid invoice ID. The transfers and final check that only the reserve remains are atomic.
4. A late claim needs the **payer and reviewer**. The reviewer checks the original close, inclusion order, asset, source, destination and amount. The contract checks the original digest, blocks original and already-returned hashes, stores a persistent marker and sends the amount to the signing payer. No change to the closed orders. The runner simulates a repeat and expects error 5. Rejected simulations are local test results, never broadcast.
5. The [recovery page](app/recover.ts) verifies deployment, transaction hashes, authorization roles, the [journal digest](lib/book.ts) and the actual asset debits and credits. A refund links to its close. Each additional return has a separate receipt. The reserve total is signed at close. The list of excluded hashes is checked in the proof file and by the reviewer, while the contract only stores their aggregate. A reserve reclaim and a late return share the same replay protection.

## Scope and trust

- **Testnet only.** Public Horizon supplies inclusion, ordering, success and effects. RPC, Friendbot and a liquid test USDC path are needed for fresh USDC runs. A reset or unavailable history can prevent recovery.
- **History is attested.** The contract cannot query old transactions. It trusts the shop and reviewer at close, or the payer and reviewer for late returns. Collusion can misdirect funds, including other late deposits. A worker or second process on the same machine does not create independent operators. Losing a required key can block returns.
- **One close per till.** Each on-chain list is capped at 20. The [largest recorded batch](BENCHMARK.md) has 20 payments. A verifier checks each unenrolled deposit before accepting a reserve. Resource limits, ongoing arrivals, missing history or indirect deposits can still block closure. Unsupported assets and indirect payments are outside recovery. USDC recipients must keep their trustlines active.
- **Direct, known payers.** Single-operation SAC payments from self-controlled G accounts only. An exchange may not credit a returned payment. Proof of routing cannot establish intent or delivery.
- **Public metadata.** Routes, invoice references, amounts and accounts are public. Use fictional orders. Original private ticket mappings cannot be reconstructed from the ledger. No production deployment, custody service or external audit is claimed.

See [Operations](OPERATIONS.md) for the separate reviewer, late claims, ticket adapter, both CSV flows and reproducible Wasm build. Built for [Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). [MIT](LICENSE) applies to original code. Dependencies retain their own licenses.
