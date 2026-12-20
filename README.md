# Pigeonhole

**54 USDC billed. 54 received. Should every ticket be issued?**

A workshop organizer sees four orders and five transfers from one wallet. All 24 ways to allocate the payments by amount would mark the last ticket paid. No payment named that ticket before close. Pigeonhole uses Stellar routing IDs to settle the three exact matches, return the unassigned payment and reconstruct the book if the spreadsheet disappears.

[Watch the 59-second walkthrough](launch/Pigeonhole.mp4) · [Inspect the USDC close](https://horizon-testnet.stellar.org/transactions/d12f95f31aa087f6d69a9ac4174f03507835c2c6d9ed8dee5c06a3fe554f9990/effects) · [Verify the late return](https://horizon-testnet.stellar.org/transactions/fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25/effects) · [Reproduce the restart test](OPERATIONS.md)

![The testnet workshop shows three matches, an open invoice and a returned transfer.](launch/inbox.png)

## Run locally

Use Node 24 LTS and npm. No wallet extension, private keys, Rust installation or API credentials are needed for the web app.

```sh
npm ci
npm run dev
```

The opening screen uses [recorded testnet payments](proof/run-d12f95f3.json). The workshop and buyers are fictional. Never send funds to these addresses.

1. **Inbox**. Choose **Hide route IDs**, try another allocation, then reveal the routes. Four distinct payments of 12 can fill four slots in 24 permutations. The 6 must go to the kit. Only one 12 actually reached the kit route.
2. **Evidence**. Swap two equal receipts in a copy. The sum stays at 54 but the reviewer rejects the proposed transaction after checking the real destinations. This read-only exercise cannot submit a payment.
3. **Check both receipts**. A separate page needs just the refund hash. It downloads the upload, deployment, five payments, close, late payment, return and two sets of effects. Export CSV. A close hash alone covers only the original batch.
4. **Tickets**. Compare the same recovered USDC book with two synthetic pretix test-order exports. A canceled order goes on hold despite its exact payment. The missing payment remains unpaid. This view uses captured records for the example even after you run a fresh batch.
5. **Run live demo**. Select test USDC or XLM for a new public testnet deployment. Allow a few minutes. The browser keeps the reviewer in a worker and discards the keys afterward. Save the final refund hash. For claims after restart use the [manual reviewer](OPERATIONS.md).
6. **Use your data**. Generate W addresses from an invoice list or reconcile supplied transaction hashes for a single asset. This read-only tool accepts up to 500 rows and 30 hashes. It cannot discover missing transfers, establish ownership or execute a close.

### Independent checks

```sh
npm run check
npm run verify
npm run --silent recover -- fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25
```

The first command runs the offline tests, production build, two recorded recoveries and ticket example. The second checks the sample against live Horizon. The third prints a CSV without reading the saved book. Use `npm run --silent replay` or `npm run --silent replay -- --restart` to inspect captured responses without a network. Captures cannot establish live inclusion after a testnet reset.

## What the ledger shows

| Testnet run | Original close | Later deposit and return |
| --- | --- | --- |
| [USDC workshop](proof/run-d12f95f3.json) | [42 to the shop and 12 back](https://horizon-testnet.stellar.org/transactions/d12f95f31aa087f6d69a9ac4174f03507835c2c6d9ed8dee5c06a3fe554f9990/effects) | [2 to closed route 4104](https://horizon-testnet.stellar.org/transactions/bf74696be9a168854e2c06a08082989d3f59f4ae8c2098b8d0710a566efc621c) and [2 back](https://horizon-testnet.stellar.org/transactions/fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25/effects) |
| [Three XLM buyers](proof/run-3744b105.json) | [20 paid and 30 returned](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects) | [2 back](https://horizon-testnet.stellar.org/transactions/73c895dacdbf1368bda894e2a26f1498b6de8ea1d040eb5cdef545d5cbfbde0f/effects) |
| [Manual approval in a second terminal](proof/run-2557b9c2.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/2557b9c2927699a8fd5ea3317565f4eb97e518c9c2ba7f9b478ab112b09eae8d) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/e67b68176f0476e691b0e38a15b2d87f663ef8c79bf25d4a9c764e754d29d30b/effects) |
| [Browser worker](proof/run-52497648.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/52497648b1c4ea9bd78e2b05730d59de7e9e07fb34b3f7df9c2a8fdec2b4e724) | [Payer and reviewer return](https://horizon-testnet.stellar.org/transactions/3a3ce1b3b7aa67a8542a8c90fc431d14489043bc7640ae27517b3466640225d4/effects) |
| [Reviewer restart](proof/run-f131543a.json) | [USDC close](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) | [First return](https://horizon-testnet.stellar.org/transactions/2b666da4a3f5e9e756f5649c730b9093a65534ed72f27605ececc5b3af5199b4/effects), then [another payer's deposit](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f) and [second return](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) |

Signatures establish the authorized accounts. Process boundaries and restart behavior were tested locally. These are developer-operated runs, with no customer or independent operator claims.

The [workshop contract](https://horizon-testnet.stellar.org/transactions/0e91458b4f6f967363823ff3b0651fa299c683ba87be1fa317446bc3533e55a8) is `CCHZZSGFFYHADXXCVJY4HOQWQGG6LFTUO7TETXYP7M7QUQ4ZKSDYI6GF`. Its [funding transaction](https://horizon-testnet.stellar.org/transactions/10266fa46d464c3b7d8df8d43a36309c13b853e90a007102d32d22da96ab6986) creates trustlines and obtains test USDC using free test XLM. [Asset validation](lib/assets.ts) pins the [documented test issuer](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) and derives its Stellar Asset Contract (SAC) on testnet. A token that only shares the symbol cannot satisfy this book.

| Invoice | Due in test USDC | Before close | Result |
| --- | ---: | --- | --- |
| INK-041 | 12 | [12 to route 4101](https://horizon-testnet.stellar.org/transactions/f3dec56db20601e7c08920ae9a3cccf9a7ccd915d9947b62e67dce238b04872b) | Matched |
| INK-042 | 12 | [12 to 4102, paid first](https://horizon-testnet.stellar.org/transactions/abb220a5ceb712bbd0f5115046ea7c52d52dc406640b343c73dd5c175a055c42) | Matched |
| INK-043 | 18 | [6](https://horizon-testnet.stellar.org/transactions/216d7be7ccc4b1c8134251361f8e5ac121686064dc7c798c179a1f0ae1e3d8d4) and [12](https://horizon-testnet.stellar.org/transactions/8edb9a3ec5949cbb1499f4815879a2ded2f47b5e0d59d1d8a7b8e013aa47c0d7) to 4103 | Matched |
| INK-044 | 12 | No transfer to 4104 | Open |
| Unknown purpose | | [12 to the bare contract](https://horizon-testnet.stellar.org/transactions/008c9af5c6729f3cefa0aaa1ecfd204acd547c0bd5e8581943b509c3d54831c7) | Returned |

## How settlement works

1. The [Soroban till](contract/src/lib.rs) fixes one asset, treasury, reviewer and order list at deployment. Each [Protocol 30 W address](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide) represents one C contract and a uint64 invoice ID. A direct SAC transfer records this ID in its [event](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md).
2. The shop decodes events. A [separate signer](lib/reviewer.ts) pins the approved orders, asset, shop and payer list. It [rebuilds each payment](lib/verify.ts) from Horizon and checks the full invocation against the simulated authorization tree before signing. A deliberately stale close missing the fifth deposit fails simulation with contract error 3.
3. The contract requires [shop and reviewer authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization), validates distinct hashes and an exact balance, then aggregates by route. It pays the treasury for exact matches and reverses short, excess, untagged or unknown payments in full. The transfers and final zero-balance check are atomic.
4. A late claim needs the **payer and reviewer**. The reviewer checks the original close, inclusion order, asset, source, destination and amount. The contract checks the original digest, blocks original and already-returned hashes, stores a persistent marker and sends the amount to the signing payer. No change to the closed orders. The runner simulates a repeat and expects error 5. Rejected simulations are local test results, never broadcast.
5. The [recovery page](app/recover.ts) verifies deployment, transaction hashes, authorization roles, the [journal digest](lib/book.ts) and the actual asset debits and credits. A refund links to its close. Each additional late payment has a separate receipt.

## Scope and trust

- **Testnet only.** Public Horizon supplies inclusion, ordering, success and effects. RPC, Friendbot and a liquid test USDC path are needed for fresh USDC runs. A reset or unavailable history can prevent recovery.
- **History is attested.** The contract cannot query old transactions. It trusts the shop and reviewer at close, or the payer and reviewer for late returns. Collusion can misdirect funds, including other late deposits. A worker or second process on the same machine does not create independent operators. Losing a required key can block returns.
- **One close per till.** Each on-chain list is capped at 20. The largest recorded batch has seven transfers. Resource limits and unapproved deposits can block settlement. Unsupported assets and indirect payments are outside recovery. USDC recipients must keep their trustlines active.
- **Direct, known payers.** Single-operation SAC payments from self-controlled G accounts only. An exchange may not credit a returned payment. Proof of routing cannot establish intent or delivery.
- **Public metadata.** Routes, invoice references, amounts and accounts are public. Use fictional orders. Original private ticket mappings cannot be reconstructed from the ledger. No production deployment, custody service or external audit is claimed.

See [Operations](OPERATIONS.md) for the separate reviewer, late claims, ticket adapter, both CSV flows and reproducible Wasm build. Built for [Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). [MIT](LICENSE) applies to original code. Dependencies retain their own licenses.
