# Running Pigeonhole on Stellar testnet

All demos use free test assets. They make new public transactions. Use only fictional orders. Never send to a saved sample address.

## Independent signing and restart

The default CLI launches a separate Node process. The reviewer generates its own key, loads its own Wasm and contacts Horizon and RPC independently. Messages contain public order data, transaction references and Soroban authorization entries. The parent signs the envelope as shop at close and as original payer for a late claim. The default reviewer approves valid requests automatically. Browser runs isolate the same policy in a web worker.

For explicit consent on macOS or Linux use two terminals. Both start in the project directory after `npm ci`.

**Reviewer terminal**

```sh
npm run reviewer -- --profile=print-night
```

Set a unique passphrase at the hidden prompt. The optional profile creates an encrypted testnet-only Ed25519 key under `.local/reviewers/` with owner-only file permissions. Keep that directory private. The passphrase and key cannot be recovered from a receipt. Omitting the profile generates an ephemeral reviewer. The private Unix socket path changes at each start.

**Shop terminal**

Run the printed command with the actual socket path.

```sh
npm run demo -- --usdc --desk=SOCKET
```

Check the order list, asset and participants in the reviewer terminal. Type `yes` only for the expected enrollment, 42 USDC payout with 12 returned, then the independent 2 USDC return. Once signing begins, approve promptly because envelopes time out. Keep the **close** hash. When the shop exits, stop the reviewer. Restart it with the same profile and verify its public address matches. Use the new socket in a third command.

```sh
npm run late -- CLOSE_HASH --desk=NEW_SOCKET
```

This creates a new disposable payer, checks the reviewer against the close, sends 2 units to the closed till and requests a return. Only the payer and reviewer sign. Keep the refund hash to recover the closed orders and this specific late payment.

An existing direct payer can instead prepare a return without making another payment.

```sh
npm run --silent claim -- CLOSE_HASH DEPOSIT_HASH --desk=NEW_SOCKET
```

The CLI returns a base64 envelope with the reviewer's Soroban authorization. It does not submit it. Inspect the testnet, contract, amount, original payer, fees and expiry in a compatible testnet signing tool. Only the original payer can finish the transaction. The demo discards disposable payer keys, so the command cannot recover those keys.

### Recorded restart test

1. [Close](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) plus [first late return](https://horizon-testnet.stellar.org/transactions/2b666da4a3f5e9e756f5649c730b9093a65534ed72f27605ececc5b3af5199b4) with one generated testnet payer.
2. Both processes exited. A new reviewer process unlocked the encrypted profile. A new payer process sent [2 USDC](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f). An automated harness checked the expected amounts and addresses during this restart exercise.
3. [Refund effects](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) credit the new buyer. The [fixture](tests/horizon-8f0f3e08.json) and [regression test](tests/late.test.ts) check the distinct buyer, unchanged invoice digest and same reviewer. A chain record alone cannot prove a process exited.

```sh
npm run --silent recover -- 8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e
npm run --silent replay -- --restart
```

## CSV rehearsal

```sh
npm run demo
npm run demo -- --usdc
npm run rehearse -- examples/orders.csv examples/payments.csv
```

The default asset is XLM. Add `--usdc` to rehearse in test USDC. A direct strict-receive path caps test XLM spent at three times the requested test units. If liquidity is unavailable, use XLM. The USDC runner creates trustlines for the shop and generated buyers before collection.

- `ref,id,due` uses a short public reference, a unique decimal uint64 route and an amount with up to seven decimal places. Use 1 to 20 rows.
- `buyer,id,amount` uses a local alias, a route or blank field, and a positive amount. Use 2 to 20 payments across at most five aliases and up to 90 units per alias. The runner adds a separate late test deposit. Never use private credentials or real customer identifiers.
- Both files use plain comma-separated fields with headers and no quoting. Import route IDs as text. The sample exercises 0, 9007199254740993 and 18446744073709551615. Exact matches pay 20 XLM. Excess, partial, unknown and untagged payments return 11, 9, 2 and 8 XLM. [See actual credits](https://horizon-testnet.stellar.org/transactions/3744b1059f153df9b0cad666677ae6e97a24696662e898e7f0eea28476d46963/effects).

## Ticket order adapter

[The local adapter](lib/tickets.ts) accepts one [pretix event](https://docs.pretix.eu/en/latest/api/resources/events.html) and complete [order list responses](https://docs.pretix.eu/en/latest/api/resources/orders.html). This is a file interchange rehearsal using synthetic test-mode JSON. It has no pretix credentials and makes no pretix API calls. It uses one test USDC per test USD as an explicit demo assumption.

```sh
npm run --silent tickets
npm run --silent tickets -- plan examples/pretix/event.json examples/pretix/orders.json > orders.csv
npm run rehearse -- orders.csv examples/pretix/payments.csv --usdc
```

Use the new close or refund hash in place of the sample below when verifying a new rehearsal.

```sh
npm run --silent tickets -- check examples/pretix/event.json examples/pretix/orders.json examples/pretix/latest.json fdb78ba47043bb34e1cb44361a297b09e9f0075c9dab55a85e9b2200496cfd25
```

Use one USD event, one complete page of at most 20 pending, unexpired test orders with no special approval, payment or refund history, and a fresh till. Sorting by order code assigns local references deterministically. Keep the exact original order snapshot and the correct close hash together. The public book does not authenticate the private association of attendees to order codes. Never substitute a similar event.

Only reference, route and amount enter the public order CSV. Keep the original, latest and review output private. In the sample, BM4EZ was canceled after payment. QQ99K is unpaid. Both are held. The other two require operator review. Changed totals, other payment activity, missing orders and expiry also halt automatic progression. No ticket issuance, account mutation or post-cancellation refund is performed.

## Build and verify

```sh
npm run check
npm run archive
npm run verify -- proof/run-3744b105.json
cargo test --locked --manifest-path contract/Cargo.toml
cargo clippy --locked --manifest-path contract/Cargo.toml --all-targets -- -D warnings
```

The checked-in Wasm uses Rust 1.99.1, Soroban SDK 30.0.0 and Stellar CLI 30.0.1. Put rustup's toolchain first on PATH. To rebuild use the following commands.

```sh
rustup target add wasm32v1-none
stellar contract build --manifest-path contract/Cargo.toml --out-dir contract/target/rebuilt
cmp public/pigeonhole.wasm contract/target/rebuilt/pigeonhole.wasm
```

Current SHA-256 is `58ac8231f45798f5dda3a28b5970c1453e529e7ee7d14acd63b2e28cf10ffed0`. Historical recovery also recognizes the prior close-only release `d7133ce693143002a060972d23421b59f1624ac252d7d142eeee35e284b81ade`. The reviewer refuses new signatures for that version. The experimental single-signer proofs in `proof/legacy/` predate both and are incompatible.
