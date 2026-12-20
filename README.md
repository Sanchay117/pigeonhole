# Pigeonhole

**Lose the spreadsheet. Keep one transaction hash. Rebuild the books.**

Pigeonhole closes a batch of workshop orders on Stellar testnet. A shop publishes invoice amounts before collecting payment. Once sales close, the shop and a second signer authorize a single transaction that pays the shop for exact matches and returns exceptions in full. A bookkeeper can recover every invoice, deposit and payout from that one transaction hash.

![Pigeonhole delivery illustration](public/flight.svg)

## How to run

Use Node 24 LTS with npm. The UI, verification tools and live testnet demo require no wallet extension, API keys, environment variables or Rust installation.

```sh
npm ci && npm run dev
```

Open the local URL that Vite prints. The inbox starts with [recorded testnet events](proof/run-358ed8bd.json). The businesses and buyers are fictional. Payments use real Stellar testnet transactions and free test XLM.

1. **Hide route IDs** in the invoice book. Try another allocation. The totals balance in every arrangement. Reveal the actual routes to see why one ticket remains unpaid.
2. In **Evidence**, select **Swap two receipts**. The local copy still totals 54 XLM. The reviewer checks Horizon and refuses to sign it. This is a read-only rerun of the review logic.
3. Click **Rebuild from one hash**. A separate page loads no saved invoices. It fetches transaction envelopes and payout effects, verifies the close and exports CSV. Send the resulting URL to someone else who can access your server.
4. Use **Run live demo** for a fresh deployment. Allow a few minutes for Friendbot and ledger closes. Save the hash before reloading. The keys exist only in the running process.
5. In **Use your data**, try the second recorded batch or paste your own testnet contract, treasury, invoices and deposit hashes. This is a read-only analysis of the supplied transactions. Leaving the hashes empty generates W addresses. The tool does not discover other payments, verify ownership or execute a close.

### Recover without the UI

After `npm ci`, the following command reads a close from public Horizon, with no dependency on the `proof/` or `tests/` folders. It writes CSV to stdout and the summary to stderr.

```sh
npm run --silent recover -- 358ed8bdb687fb0a6886391f15c7e097f1668523a124268e033a8cc9b6c02293
```

The expected result is 54 test XLM received, 42 paid to the shop, 12 returned, 0 left at close. Verify the deployment and [both transfers on Horizon](https://horizon-testnet.stellar.org/transactions/358ed8bdb687fb0a6886391f15c7e097f1668523a124268e033a8cc9b6c02293/effects). For a different outcome, use the second hash below.

## Two reproducible cases

### 1. The totals agree and the orders do not

Ink & Fold sells three 12 XLM workshop tickets and one 18 XLM kit. A buyer makes five transfers for 54 XLM. Assign each transfer whole, allow one invoice to take multiple payments, and require every invoice to be fully paid. The 6 must go to the kit. Four distinct 12 XLM transfers remain for four slots. [The comparison](lib/compare.ts) enumerates all 24 possibilities. Every one would mark INK-044 paid without a deposit to its assigned route.

| Order | Due | Actual testnet payment | Result |
| --- | ---: | --- | --- |
| INK-041 | 12 | [12 to 4101](https://horizon-testnet.stellar.org/transactions/36d3b7a02da39258637cf6399c7164f0c8253e32928a49d3f8147099dfd92005/effects) | Paid |
| INK-042 | 12 | [12 to 4102, paid first](https://horizon-testnet.stellar.org/transactions/8fba6212f1d92807f52bdf8202f5c86769b8770a780536e62fb5463a6c981e72/effects) | Paid |
| INK-043 | 18 | [6](https://horizon-testnet.stellar.org/transactions/bee2b1e8e6a47770f01f64cf39b59b4f719334b5c31592b0317f937015810923/effects) and [12](https://horizon-testnet.stellar.org/transactions/4721cb79c8badf501bdc6763aacca6196b592283d41483ca0fbfe4805f68cd45/effects) to 4103 | Paid |
| INK-044 | 12 | No transfer to 4104 | Open |
| Unknown purpose | | [12 to the bare contract](https://horizon-testnet.stellar.org/transactions/30b8047d31f4881f209b4af05d0154ad62d8775da86c375d75ca5e0959117fd4/effects) | Returned to buyer |

Contract `CAM454HRZBNCV7BH3YRWLVOVGMT5EYE7BSGVOPHL2PNE5GIWHDEYTBVF`

[Deployment and original orders](https://horizon-testnet.stellar.org/transactions/91301116cfce9f8cf913b74dbff93adcdfda7992f39a118323769cd97f244c25) · [Two-signer close](https://horizon-testnet.stellar.org/transactions/358ed8bdb687fb0a6886391f15c7e097f1668523a124268e033a8cc9b6c02293) · [Separate browser run](https://horizon-testnet.stellar.org/transactions/7e1cb9b104cc7c72a518c6f968f120ac548a910f187eaebbca8b425d1964c276/effects)

### 2. Three buyers, seven transfers

The [orders](examples/orders.csv) and [payment inputs](examples/payments.csv) include route 0, an ID above JavaScript's safe integer limit, and the largest unsigned 64-bit ID. Two seats matched, including a 4 + 6 split. The 11 XLM overpayment and 9 XLM underpayment each reversed in full. The unknown route returned 2 and the untagged transfer returned 8. Total paid to the shop was 20 XLM. Refunds totalled 30 XLM.

Contract `CD5UU2X7K54JGJUADHIRWFJJ4H6XOAK2FBFIBPRMVR65HS4FOXGO7Y2L`

[Seven transfers and raw events](proof/run-4485a09c.json) · [Payout and refunds](https://horizon-testnet.stellar.org/transactions/4485a09c1a87cc72d56f34ba998688be1074920acd1870c0f33685e39e82fb1d/effects)

```sh
npm run --silent recover -- 4485a09c1a87cc72d56f34ba998688be1074920acd1870c0f33685e39e82fb1d
```

### Try another sales pattern

```sh
npm run rehearse -- examples/orders.csv examples/payments.csv
```

This creates **new public testnet transactions**. Use synthetic data only. Never include names, private order information, real account details or credentials. The two unquoted CSV files contain one record per line with the exact headers shown in the examples.

- `ref,id,due` specifies a public order reference, unique decimal route and amount. Use 1 to 20 invoices.
- `buyer,id,amount` specifies a short local alias, route (blank for untagged), and test XLM. Provide 2 to 20 deposits across up to five aliases, at most 90 XLM per alias. The runner generates fresh accounts for all roles.
- Only the CSV rehearsal sends payments. The web workbench accepts up to 500 invoice rows without the header and 30 transaction hashes. Treat route IDs as text in spreadsheet software.

## What gets checked

1. **Before collecting.** [The contract](contract/src/lib.rs) fixes the asset, treasury, reviewer, invoice references, route IDs and amounts at deployment. Each W address is a [Protocol 30 muxed contract address](https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide). It represents the same C address and a different uint64 ID. Ordinary token transfers call the Stellar Asset Contract (SAC). The [transfer event](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) carries the destination ID. The receiving contract gets no callback.
2. **Before signing.** The shop decodes RPC events. [The reviewer](lib/verify.ts) separately reads the upload, deployment and direct XLM transfer envelopes from Horizon. It checks hashes, order of inclusion, exact call arguments, opted-in payer addresses and agreement with the proposed close. It checks the authorization request before signing. An intentionally stale close omitting the final deposit must fail RPC simulation with contract error 3. The client never broadcasts the stale request.
3. **At settlement.** Soroban requires [both authorizations](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization). The contract refuses repeats, duplicate hashes, invalid values and a mismatch between the balance and declared deposits. It groups amounts by route and calculates its own payout. If an invoice is not paid exactly, its full contributions return to the attested senders. All transfers and the zero-balance check execute atomically.
4. **After a loss.** The close carries the upload and deployment hashes, deposit references and a SHA-256 journal digest. The [recovery page](app/recover.ts) uses this public trail, the known Wasm and Horizon. It verifies the deployment, deposit destinations, close arguments, authorization roles and actual account credits. Recovery checks the [canonical journal](lib/book.ts) independently of the merchant's file. The digest covers the ordered invoice and transfer records, network, asset, till, treasury and totals.

## Tests and builds

| Command | Scope |
| --- | --- |
| `npm test` | Offline tests with captured XDR and [public Horizon responses](tests/horizon-358ed8bd.json), including substitutions, altered receipts, redirected refunds and historical replay |
| `npm run build` | Type check and build the inbox and standalone recovery pages to `dist/` |
| `npm run verify` | Compare the saved default run to live Horizon |
| `npm run verify -- proof/run-4485a09c.json` | Check the multi-buyer rehearsal |
| `npm run archive` | Compare the digest from direct payment envelopes to the RPC journal |
| `npm run demo` | Run the five-payment testnet case and save a new proof file |
| `cargo test --locked --manifest-path contract/Cargo.toml` | Contract authorization, aggregation, returns, replay, malformed payments and rollback |

To rebuild the checked-in Wasm, use Rust 1.99.1, Soroban SDK 30.0.0 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30.0.1 with the rustup toolchain first on PATH.

```sh
rustup target add wasm32v1-none
stellar contract build --manifest-path contract/Cargo.toml --out-dir contract/target/rebuilt
shasum -a 256 public/pigeonhole.wasm contract/target/rebuilt/pigeonhole.wasm
```

Reference SHA-256 is `d7133ce693143002a060972d23421b59f1624ac252d7d142eeee35e284b81ade`. A changed binary needs a new deployment. The earlier one-signer experiment in `proof/legacy/` uses different code and is incompatible with this verifier.

## Trust and limits

- **Testnet only.** There are no real merchants or production assets in these examples. Public Horizon is trusted for inclusion, success and effects. A testnet reset can remove history. The offline tests still work from recorded responses. Live recovery explicitly fails when records are missing.
- **Two keys, one demo process.** The shop and reviewer use separate keys in the same browser or Node process. The contract cannot see old transfers. Both signers could collude to misreport them. The verifier detects mismatches with the published transactions after settlement. A real deployment would need separately operated signers and durable keys.
- **One batch per contract.** The contract caps each list at 20. The live cases cover five and seven transfers. Network resource limits can lower capacity. Late deposits after close have no recovery path. Unapproved deposits can prevent closing. Use a fresh till for each test and never pay a sample address.
- **Known payers only.** Native XLM, direct single-operation SAC transfers and disposable accounts that opt into full returns. A pooled exchange wallet may not credit a refund correctly. There is no stablecoin, exchange or production wallet support.
- **Public metadata.** Invoice labels, amounts, addresses and references are public. Rebuilding a payment history cannot establish a buyer's intention or delivery of goods. The project has not been audited.

Built for [Stellar Hacks Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). [MIT](LICENSE) applies to original code. Dependencies retain their own licenses, including the Stellar SDKs, Lucide icons, DM Sans and IBM Plex Mono.
