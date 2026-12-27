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

### Paid cancellation

A paid cancellation is a separate `cancel(close, route, digest)` call. The root authorizations come from the treasury and reviewer. The treasury also authorizes the exact nested asset transfer. The contract stores the payer of each eligible matched route and removes the entitlement on success. It will not use a reserve, another deposit or an unrelated buyer. Mixed-payer routes need manual allocation. If funds are missing the invocation rolls back. The reviewer checks the closed book and re-reads the canceled test order after consent. The hash links the receipt off chain and the contract checks its stored digest. The signers attest the external order status.

A close receipt covers the original payout. A merchant refund receipt includes the close plus the later debit and credit. Run `npm run --silent replay -- --merchant` for the [saved checkout](proof/merchant-05822e22.json). The separate CSV row records returned money without counting a second incoming payment. This path requires the current build. Earlier contracts remain readable for audit.

### Restricted reviewer failure drill

Run `npm run test:station` with Node 24 and Python 3 on macOS or Linux. It starts the [restricted signer](scripts/station.ts) with a new encrypted test profile, checks its permissions, requests a close without enrollment, verifies refusal and terminates the dedicated test process group. It starts a second process, unlocks the same identity and verifies that the old approval state is absent. No Stellar requests or test payments are needed.

The browser shop checks for its enrolled reviewer before preparing each buyer signature and again after wallet approval. If the reviewer disconnects, it stops. Keep the till address and any transaction hashes, then inspect the ledger. Restarting the reviewer restores the identity if an encrypted profile was used. An ordinary reviewer restart discards approvals. The [durable storefront](integration/README.md#restore-a-cart) can re-enroll its original open cart after an observed transfer. It needs a fresh order read, deployment check, receipt scan and explicit consent. A restarted reviewer can separately review a late return on a closed till as shown below. The permission restrictions reduce the signer’s access to the local test shop. The same computer and operator are still trusted.

### Recorded restart test

1. [Close](https://horizon-testnet.stellar.org/transactions/f131543ad99299a3a7229281003d5fe3b8a3e99e4364dde8a962985aa6805244) plus [first late return](https://horizon-testnet.stellar.org/transactions/2b666da4a3f5e9e756f5649c730b9093a65534ed72f27605ececc5b3af5199b4) with one generated testnet payer.
2. Both processes exited. A new reviewer process unlocked the encrypted profile. A new payer process sent [2 USDC](https://horizon-testnet.stellar.org/transactions/dd5b6530ce7aba88f59bb1dab6aa99f2e62911960612cb82655d5157c05d484f). An automated harness checked the expected amounts and addresses during this restart exercise.
3. [Refund effects](https://horizon-testnet.stellar.org/transactions/8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e/effects) credit the new buyer. The [fixture](tests/horizon-8f0f3e08.json) and [regression test](tests/late.test.ts) check the distinct buyer, unchanged invoice digest and same reviewer. A chain record alone cannot prove a process exited.

```sh
npm run --silent recover -- 8f0f3e08d83017569dd21e3ae4fa6d2cbb0743116cd0857ef3de693d65bcc23e
npm run --silent replay -- --restart
```

## Discover payments and isolate unapproved credits

```sh
npm run discover -- CBRGKGS62MOBA3LI47HNGEKDUU4T3LUT27EO7DL4BJHK3AZAMBKVSNSN
npm run demo -- --usdc --unexpected
npm run verify -- proof/run-d625e4ba.json
npm run --silent recover -- f17d5b36dfdff38cc2335d3e2ec9c3f25a0249eeed1953ca1160840bb9beb989
```

The first command only reads testnet. Add `--watch` to keep scanning. The [observer](lib/discovery.ts) reads the contract instance, validates the Wasm version and filters [RPC events](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents) by the selected SAC and destination. It follows cursors, deduplicates transaction hashes and reloads receipts. The first scan covers up to 10,000 recent ledgers, bounded by RPC retention. Older open deposits may be missing. For a closed till, the observer fetches all original hashes recorded on the contract, rejects a digest mismatch, and separates other observed transfers. Open totals remain provisional. Additional payments outside a closed book are not necessarily still owed.

The second command publishes a fresh demonstration. A new account sends 1 test USDC to a valid invoice route. Its transfer stays outside the approved invoice book. The independent reviewer verifies each excluded record, sender, destination, asset, amount and timing against the deployment. Only the exact sum may be set aside. The contract requires the balance to equal approved payments plus reserve. It enforces the reserve after payouts. A stale pre-sign simulation can trigger one rescan. Already-submitted transactions are never retried automatically.

Both `reclaim` for reserved deposits and `late` for later deposits need the original payer and reviewer. Both draw from separate balances and share a replay marker. The claim command selects the method from the verified ledger order. The signer still attests historical attribution. The till cannot itself read transaction history. Continuous new payments, indirect SAC calls or an unavailable signer can prevent settlement. Use a new test till per batch.

### Reading a recovered CSV

The final column of a settled export shows the amount returned for each row. A close hash covers the original batch. The `Reserved at close` row records the combined amount set aside for unenrolled senders and links to the close hash. A reclaim hash adds a return against that reserve without recording a second deposit. A late refund hash adds both a new deposit and its return. Each refund receipt covers only that particular claim.

For the example above, the close accounts for 55 received, 42 released, 12 returned and 1 reserved. The reclaim export shows 55 received and 13 returned. It excludes the separate late payment. Local timings and rejected simulations in a proof file are observations from the runner. The ledger check covers the supplied receipts, settlement and associated payouts.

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

## pretix checkout and ticket files

For the installed payment provider, follow the [local integration guide](integration/README.md). It creates test orders using pretix's own checkout service, renders the two pending addresses, imports a verified receipt and exercises cancellation and a repeated import. The file-only option below can run without Python.

[The local adapter](lib/tickets.ts) accepts one [pretix event](https://docs.pretix.eu/en/latest/api/resources/events.html) and complete [order list responses](https://docs.pretix.eu/en/latest/api/resources/orders.html). This is a file interchange rehearsal using synthetic test-mode JSON. It has no pretix credentials and makes no pretix API calls. It uses one test USDC per test USD as an explicit demo assumption.

```sh
npm run --silent tickets
npm run --silent tickets -- plan examples/pretix/event.json examples/pretix/orders.json > orders.csv
npm run rehearse -- orders.csv examples/pretix/payments.csv --usdc
```

Use the new close or refund hash in place of the sample below when verifying a new rehearsal.

```sh
npm run --silent tickets -- check examples/pretix/event.json examples/pretix/orders.json examples/pretix/latest.json 32f88080cbf324c5d79c3134b902e997796c7f24c0f0c3dd54820ae01bfe8e85
```

Use one USD event, one complete page of at most 20 pending, unexpired test orders with no special approval, payment or refund history, and a fresh till. Sorting by order code assigns numeric routes. The PH reference is a SHA-256 commitment over the version, test asset, event slug, order code, private order secret, route and integer amount. The installed provider uses its payment ID for the route. The file workflow requires the original order secret in the private snapshot. The public reference can verify the supplied association but cannot recover a missing private order. Identical prices in another event and changed order secrets fail the check. The repository includes only fictional example secrets. Never publish actual order exports.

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

Current SHA-256 is `7227996822269e305483f5a6db0a6fc7adb862f84306ff63e78a5ca1787ae2c5`. Recovery still accepts the previous merchant refund build `5fe19be53eb9501b4342be4096b330f82a1ce7a924c5f54994fcdb0d6ffe7a6f`. The prior single-buyer adjustment contract `dc06fd96c4e203915ef97b9a8486e29ccf96207eec4a5aa1418aa0ae56ad5120` remains readable. Historical recovery also recognizes the previous reserve build `8eb977cfb7994137b2af5eb810457137940db96ea1666193fdcb33758496a0d8`, the earlier late-return release `58ac8231f45798f5dda3a28b5970c1453e529e7ee7d14acd63b2e28cf10ffed0` and close-only release `d7133ce693143002a060972d23421b59f1624ac252d7d142eeee35e284b81ade`. The reviewer refuses new signatures for earlier versions. The experimental single-signer proofs in `proof/legacy/` predate both and are incompatible.

[Verify on GitHub Actions](https://github.com/Sanchay117/pigeonhole/actions/workflows/verify.yml) runs offline receipt replay, a disposable CLI signature test, Chromium, the pretix integration suites and Rust contract tests. Run `bash scripts/check-wasm.sh` with the pinned tools above to rebuild in a new directory, compare the distributed bytes and check the release checksum. The workflow verifies the Linux CLI archive checksum before use. CI sends no transactions.

## Storage expiry and signer loss

The organizer should keep the close hash, any late or reserved refund hashes, original private orders, and the two independently recorded public signing addresses. Assign upkeep to a funded operator and retain a separate encrypted backup for each test identity. Keep each passphrase outside its backup. An on-chain receipt cannot recreate an encrypted key or missing private orders.

Run `npm run upkeep` for the new recorded cart, or `npm run upkeep -- CLOSE_HASH REFUND_HASH ...` for a current-build till with up to 20 distinct return receipts. The command recovers the close, rejects unrelated returns, reads the instance, code and replay-marker lifetimes, and simulates `maintain` on testnet. It has no signing or broadcast step. A missing entry can indicate archival, a reset or a bad input. Check the original deployment and the restore simulation before proceeding. Monitoring alone pays no rent. Check before half the target lifetime remains and after each new return.

The contract targets the smaller of 518,400 ledgers and the host maximum. Any rent payer can call `maintain` with the original **deposit** hashes from verified return receipts, or an empty vector for instance and code. It extends existing entries below half the target. Simulation must include the relevant archived records and any required restoration. Recheck lifetimes after confirmation. Preserve the original till and its refund markers. Deploying a replacement would lose the replay protection.

The [compiled Wasm test](contract/src/parity.rs) advances an SDK ledger snapshot past all recorded lifetimes, opens a fresh host, restores storage and attempts to repeat a cancellation and a late refund. A different valid claim still succeeds. Run `cargo test --locked --manifest-path contract/Cargo.toml expired_wasm`. This tests SDK host restoration. The live check only simulated rent on an active till.

### Recover a lost test profile

The operator backs up their own encrypted PEM from `.local/reviewers/` or `.local/merchant-keys/` outside the checkout machine. To restore an absent profile, run the following with the original public G address from the independent record.

```sh
node scripts/restore-profile.ts reviewer demo1 /path/to/reviewer.pem ORIGINAL_REVIEWER_ADDRESS
node scripts/restore-profile.ts shop demo1 /path/to/shop.pem ORIGINAL_TREASURY_ADDRESS
node --import tsx --test tests/profile.test.ts
```

The command prompts for the passphrase, checks the derived identity before writing and refuses to overwrite an existing file. Resume only from the original checkpoint after rechecking the public addresses. Fresh approval is required. The drill deletes a disposable test profile, refuses a substitute and a wrong passphrase, then restores the matching encrypted file. If the backup or the passphrase is also gone, the role remains unavailable. There is no admin override.
