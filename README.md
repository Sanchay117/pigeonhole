# Pigeonhole

**Five transfers. Four invoices. Twenty-four ways to get the wrong answer.**

Pigeonhole is a Stellar testnet payment inbox for small teams that collect repeated amounts through one receiving contract. Give each invoice a unique deposit address, match incoming XLM to the right order, and keep exceptions separate when paying the treasury.

![Pigeonhole delivery illustration](public/flight.svg)

## How to run

Use Node.js 24 LTS and npm in the repository root. No environment variables, wallet, server credentials or Stellar CLI are needed for the web demo.

```sh
npm ci && npm run dev
```

Open the local URL printed by Vite. The initial view decodes [saved testnet events](proof/run-9f60511b.json) without contacting a network. Ink & Fold is fictional. The contract and payments are real testnet activity. No real funds or customer data were used.

1. Click **Hide route IDs**. The 54 XLM received appears to cover 54 XLM due. Try a second assignment. The transaction prefixes change while every total still matches.
2. Click **Reveal actual routes**. INK-043 has two transfers. INK-044 has none. One 12 XLM payment arrived without an ID.
3. Click **Verify on Stellar**. The browser reads eight transaction envelopes and the payout effects from Horizon. In **Evidence**, change one reference with **Test a mismatch** to see the digest change locally.
4. For a new deployment, select **Run live demo**. Friendbot funds a temporary account, which creates a separate payer. The app deploys the included Wasm, sends five transfers, simulates an outdated close and submits the corrected one. Allow a minute or two. Save the JSON before refreshing. Keys are ephemeral. Never send assets to demo addresses.

**Use your data** accepts a testnet contract, a treasury public key, up to 500 invoices and up to 30 hashes. Leave hashes empty to generate W addresses only. Supply rows such as `PRINT-101,123456,12.50`, one per line, without a header. Use a new unsigned 64-bit ID for every invoice, including across batches. The form is read-only. It checks only the hashes supplied, without discovering other deposits or proving ownership of the contract. The CSV contains all rows, including exceptions. Import IDs as text in a spreadsheet to retain all digits.

## The experiment

The same wallet sent all five transfers. One contract received everything. The payer entered no separate memo.

| Invoice | Due (XLM) | Transfer evidence on Horizon | Outcome |
| --- | ---: | --- | --- |
| INK-041 | 12 | [12 to route 4101](https://horizon-testnet.stellar.org/transactions/dde494c2845cd917f95c4f7424170d88f74e6d990c380b3666104b6851f67ffa/effects) | Matched |
| INK-042 | 12 | [12 to route 4102, paid first](https://horizon-testnet.stellar.org/transactions/7b8c88c8f380da14cb99903180286ab38f5a09604b673579149d292bb4c4246a/effects) | Matched |
| INK-043 | 18 | [6](https://horizon-testnet.stellar.org/transactions/600a937cd13ba7df041ce2a43c33732bda719777e089cb1c76ca8f2267b64e55/effects) + [12](https://horizon-testnet.stellar.org/transactions/6f0c3e770c393d5ab87055fbbae32f4a6a01b47504cb7412b049a3fab931d8d2/effects) to 4103 | Matched |
| INK-044 | 12 | No credit to route 4104 | Open |
| Unassigned | | [12 to the base address](https://horizon-testnet.stellar.org/transactions/3d3942a0b8a84fc4085c954beb5f7de053350403bd13236aa985ff84f8b9ea35/effects) | Held for review |

If every transfer must be assigned whole and every invoice must be filled, the 6 belongs with the 18. Four distinct 12 XLM transfers remain for four slots. All 4! = 24 assignments balance. None respects all of the actual payment destinations. [The comparison](lib/compare.ts) enumerates these assignments locally.

**Testnet contract** `CBPHRDR3CZHVT4YXH2EZUFHMQ4RIPG3BDGINRXN6W3F5DWRKA6H3EBFS`

[Deployment](https://horizon-testnet.stellar.org/transactions/6a8bf71e55ff9e6fb4a7587279fb7131661c365843be1383636139bbd0e0fee5) · [Treasury received 42 XLM](https://horizon-testnet.stellar.org/transactions/9f60511bf534a19810889d33d65fc9efbc3d89df393eed6edaaaa4ae9e05cbf6/effects) · [Separate browser run](https://horizon-testnet.stellar.org/transactions/8b64c6f58cc4d7efcb3bb7e8ea114e1f9b027dc9126cf41b2c53101adc783450/effects)

## How it works

Stellar has [documented missing memo problems](https://stellar.org/blog/developers/muxed-accounts-faq) for pooled accounts. [Protocol 30](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide) extended multiplexing to contract destinations. Pigeonhole applies it to each invoice and checks the result again at settlement.

- **Route.** [CAP-84](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) lets a W address carry one C address and a uint64 ID. A native Stellar Asset Contract (SAC) transfer credits the base contract. The transfer event carries the ID in `to_muxed_id`. There is no separate account, per-invoice balance or callback into the receiving contract. Senders need W-compatible contract transfers.
- **Reconcile.** [The matcher](lib/book.ts) checks the emitting native XLM SAC and destination. It uses integer stroops, deduplicates by transaction and event position, and groups credits by route. Exact totals can settle. Partial, excess, unknown and untagged credits stay out of the proposed payout. A second real transfer counts separately from a duplicate import.
- **Close.** The client sorts invoice references by ID and credits by event key, then hashes a versioned JSON array containing the network, asset, till, treasury, batch, invoice data, credits and totals. The [Soroban contract](contract/src/lib.rs) requires treasury authorization, the current batch, an exact balance, a nonempty digest and a positive payout within that balance. It transfers to the fixed treasury, increments the batch and emits a receipt. The late payment made the old 42 XLM balance stale. Testnet simulation returned contract error 3. Only the corrected close was broadcast.
- **Check.** [The verifier](lib/verify.ts) recomputes hashes, derives the contract ID, checks Wasm, constructor, payment arguments, close arguments and treasury credit. It trusts Horizon for transaction inclusion and success. [Historical replay](scripts/archive.ts) reconstructs the same allocation from direct transfer envelopes after RPC events expire.

## Reproduce and test

| Command | What it checks or runs |
| --- | --- |
| `npm test` | Offline TypeScript tests against saved XDR, including conflicting receipts, counterfeit emitters, split payments, export and tampering |
| `npm run build` | Type check and build a static site in `dist/` |
| `npm run verify` | Read and verify the included run using public testnet Horizon |
| `npm run archive` | Compare the Horizon reconstruction with the saved RPC digest |
| `npm run demo` | Create a fresh testnet deployment and write `proof/run-*.json` |
| `npm run verify -- proof/run-9f60511b.json` | Verify a particular file, substituting its path |
| `cargo test --locked --manifest-path contract/Cargo.toml` | Test authorization, replay, invalid amounts and balance changes in the Soroban test environment |

The testnet can reset. If historical records disappear or a faucet is temporarily unavailable, the recorded demo and offline tests still work. A fresh run needs public access to Friendbot and Stellar RPC. Verification needs Horizon.

### Rebuild the contract

The included Wasm was built with Rust 1.99.1, Stellar CLI 30.0.1 and Soroban SDK 30.0.0. Use the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) and the Rust toolchain selected by rustup. Build to a separate directory to preserve the reference binary.

```sh
rustup target add wasm32v1-none
stellar contract build --manifest-path contract/Cargo.toml --out-dir contract/target/rebuilt
shasum -a 256 public/pigeonhole.wasm contract/target/rebuilt/pigeonhole.wasm
```

The reference SHA-256 is `5c6092cdc48a5cfc6d0f8fbf7cb8569784441b4e97be0238feb94e77e4499454`. Toolchain changes can alter the bytes. A changed binary needs a fresh demo for verification.

## Trust and limits

This is a testnet prototype for one batch at a time. The treasury controls allocation. It can sign another payout for funds under review. The contract enforces the payee, balance and batch, and records the digest. It cannot inspect historical payment events or establish that an off-chain invoice is genuine. The digest makes later changes detectable. It provides no confidentiality.

The demo uses disposable keys, so after the run there is no retained signer to release the unassigned test XLM. Production use would need persistent treasury signing, durable import and carry-forward records, route issuance controls, exception resolution, contract lifetime management and review of the code. An incoming payment can force a fresh close. No automatic refunds, mainnet mode or merchant adoption are claimed.

Built for [Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). Original project code is available under [MIT](LICENSE). Dependencies retain their own licenses, including the Stellar SDKs, Lucide icons, DM Sans and IBM Plex Mono.
