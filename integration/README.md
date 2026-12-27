# Local pretix payment provider

The [pretix payment provider API](https://docs.pretix.eu/dev/development/api/payment.html) registers Pigeonhole as an event payment method. It only accepts test-mode USD events. The checkout uses a one-to-one test USD to test USDC convention. There is no exchange rate feed.

## One command check

From a clean clone on macOS or Linux, install Node 24, [uv](https://docs.astral.sh/uv/) and the native libraries for Chromium and pretix. On Apple Silicon use Homebrew Pango. The [Linux CI job](../.github/workflows/verify.yml) lists its packages. Run this in the repository root.

```sh
npm run merchant
```

The [launcher](../scripts/merchant.sh) provisions missing project packages and a local Python 3.12 environment. Initial installation may download dependencies. The checks need no API keys, wallet, testnet account or public writes.

1. Chromium signs synthetic transfers in an isolated wallet. The [drill](../scripts/workshop.py) stops both local process groups after A and restores the original origin and reviewer before B. This phase has simulated transfers and no database. For this phase alone use `npm run workshop` after installing Node dependencies and Playwright Chromium.
2. The [saved ledger replay](../tests/merchant-proof.test.ts) verifies two buyer signatures, the joint 24 test USDC payout and the separate 12 test USDC treasury debit. It rejects a changed credit or revived ticket.
3. Django uses temporary local orders and simulated settlements. It tests refund idempotence, both versions of the 16-cart trial and the nine paired cases. Run the compiled Wasm separately with `cargo test --locked --manifest-path contract/Cargo.toml` on Rust 1.99.1.

## Restore a cart

The [recorded live drill](../proof/run-05822e22.json) used one checkout for the whole path. A script acted as both approvers. It killed the shop and the restricted reviewer with SIGKILL after A, restored the same keys, asked for new enrollment, refused swapped receipts and allowed B once. The [local shop](../proof/pretix-05822e22.json) imported the close twice, canceled the paid B order, then [imported the refund twice](../proof/merchant-05822e22.json). The timer in the shop log starts at process restart. It excludes initial setup and seat A.

To operate the two roles manually on a migrated test shop, use `npm run reviewer:isolated -- --profile=desk1` and `npm run storefront -- --session=demo1 --desk=SOCKET`. Replace SOCKET with the printed path. Use different test passphrases. Keep the browser tab and the database. To restore an open cart after a confirmed payment, restart both commands with `--resume` appended, using the new socket path. Compare the original credentials, buyer, orders and deployment before accepting. Reload the original tab when the shop is ready. A fresh enrollment and fresh approval are required.

The private file `.local/shops/demo1/state.json` stores the session URL, order commitments, till details and expected hashes. It contains no signing keys. A pending payment must appear on the correct open till before proceeding. If a closing or refund hash exists, automatic checkout resumption is disabled. Use `npm run resume:imports -- demo1` to verify the hashes against Horizon and repeat local imports only. A missing or uncertain transaction stops this command. Do not resubmit blindly. Losing the browser session, private orders or a required key needs separate investigation.

For an end-to-end **new public testnet run**, migrate the test database as described below, then run `npm run workshop -- --one-public-testnet-checkout` in place of `npm run pretix`. This publishes synthetic order commitments, accounts and test transactions. The harness uses an isolated browser wallet, scripted approvals, and `--cancel-b` to force the paid cancellation in a test shop. Passphrases are disposable by default. Add `--keep-profiles` to choose two passphrases interactively. This option preserves access to the encrypted signing profiles. The harness closes its disposable browser when finished.

## Manual test shop setup

From the repository root use Node 24, Python 3.12 and uv. Use a clean test environment. The local database, keys, caches and event settings stay under the ignored `.local/` directory. The installed pretix distribution has its own license and dependencies. On macOS, WeasyPrint may need Homebrew's Pango and the library path shown below.

```sh
npm ci
uv venv --python 3.12 .local/pretix-env
uv pip install --python .local/pretix-env/bin/python -e integration
export PRETIX_CONFIG_FILE="$PWD/integration/pretix.cfg"
export DATA_DIR="$PWD/.local/pretix-data"
# On Apple Silicon with Homebrew
export DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib
.local/pretix-env/bin/python -m pretix migrate --noinput
npm run pretix
```

The last command creates **new public Stellar testnet transactions** and two fictional orders in a local pretix SQLite database. It calls the real pretix checkout service programmatically. It does not automate the storefront or use a hosted pretix shop. No customers, API tokens or outbound email are required.

1. Two carts each contain one test workshop seat priced at 12. The provider commits each private order to a public digest. The checkout leaves the payment unconfirmed while the till is being prepared.
2. The local bridge verifies the newly deployed till, the treasury and exact order references. It attaches a W address to each pending payment and checks pretix's customer-facing payment instructions before the test buyer sends funds.
3. The observer discovers both transfers. A separate process checks the deposits and signs the 24 USDC settlement. A later 2 USDC transfer returns independently.
4. The harness cancels one synthetic order after payment and before importing the receipt. The bridge independently fetches the verified close, locks the payment and order rows and calls pretix's payment confirmation method only for an unchanged, eligible match. A second sync checks idempotence.
5. The canceled order stays on hold. Its post-sale refund still requires organizer review. Pigeonhole never triggers an automatic cancellation refund or sends a ticket.

[Captured provider outcomes](../proof/pretix-689a9409.json) · [Public transaction references](../proof/run-689a9409.json) · [Check the shop credit](https://horizon-testnet.stellar.org/transactions/689a94094d32b98ba7b49d0658d56d45f3c04f0e3b75983989886aa161022d71/effects)

The local bridge supports `checkout`, `attach VAULT EXPECTED_TREASURY`, `drafts VAULT EXPECTED_TREASURY PAYMENT_ID PAYMENT_ID …` and `sync CLOSE_HASH`. Only run against the isolated local test shop. A public receipt cannot restore pretix's private customer mapping.

After a successful sync, a pending order held for review stops showing its deposit address. A repeat import keeps it on hold. Until the organizer imports the close, pretix can still show the earlier payment instructions.

To test the provider without sending transactions, install the dependencies and set the environment variables above. Skip `npm run pretix`. Django creates a temporary test database. The tests use two pretix orders, reject swapped destinations and a single combined transfer, then run the corrected drafts through the offline Stellar rehearsal. They check repeated imports, a closed address, a canceled second seat and changed instructions.

```sh
.local/pretix-env/bin/python -m pretix test integration.test_checkout
```

For a new **public testnet** run, migrate the local database and run `npm run checkout:pretix`. This creates two local test orders and a new till. The CLI reads the attached instructions from pretix before the first payment and checks both orders again before each signature. It uses disposable accounts and sends one transfer per order. It imports the verified close twice and expects both orders to be confirmed only once. This path skips the separate cancellation and late payment exercises. See [checkout limits and interruption handling](../CHECKOUT.md).

[Recorded multi-seat checkout](../CHECKOUT.md#one-public-testnet-checkout) · [Two local pretix imports](../proof/pretix-0ee32d47.json) · [Public close effects](https://horizon-testnet.stellar.org/transactions/0ee32d47907876432b39d1267be9d5a86e72f6497f4636577294b5fc9246ece3/effects)

The [workflow comparison](../COMPARISON.md) also runs pretix's bank importer on the same 20 synthetic cases. Run `.local/pretix-env/bin/python -m pretix test integration.test_comparison` to verify both providers against the saved results without sending payments.

## External wallet and separate reviewer

To check an existing run, use the archived evidence in [CHECKOUT.md](../CHECKOUT.md). The following two-terminal procedure creates a **new public testnet checkout**. It uses a new disposable buyer in Stellar CLI 30.0.1, a disposable shop and a separately launched reviewer. Both terminals need access to the local pretix test database. Install the environment above, skip `npm run pretix`, and put `stellar` on PATH or set `STELLAR_CLI` to its absolute path.

1. In the reviewer terminal run `npm run reviewer -- --strict`. Keep its private Unix socket path local.
2. Run the printed `npm run checkout:wallet -- --desk=...` command in the shop terminal. The CLI generates a fresh buyer in a temporary configuration directory and signs the trustline and each transfer separately. The shop checks the complete returned transaction hash and buyer signature before sending. The directory is removed on normal exit, including handled errors. Never use a personal identity here.
3. Check the reviewer terminal before approving enrollment. The reviewer rereads both test orders, checks their commitments and amounts, then pins one payer, treasury, USDC contract and seat list. A second enrollment is refused.
4. The shop deliberately submits a swapped pair of receipt IDs to the reviewer over the socket. No invalid transaction is sent to Stellar. Look for a refusal followed by a fresh prompt for the corrected book. Verify the till, shop and amounts before approving the close. The reviewer independently checks the current pretix instructions and scans the till using RPC, then reconstructs transfers from Horizon and checks Soroban authorizations. It signs one close only. This strict mode halts on unexpected funds or incomplete payments.
5. Inspect the two files in `proof/` and stop the reviewer. A successful run captures pretix state before import, after confirmation and after the repeat import. It also saves a reviewer signature binding the book, till and count of rejected receipt sets. This is a signed statement by the reviewer. Only the payments and close are public ledger events.

The separate processes still share one host and operator. A host administrator controls the environment and database. This demonstrates a separate decision and signing path, without establishing independent organizational custody. If a broadcast is uncertain, check its hash before acting. Do not rerun the whole checkout as a retry.

## Before settlement

The `drafts` command refuses canceled orders for new payments. The read-only `settlement` command can also report a canceled order on its previously bound till. It checks the reference, price, test event, provider, destination and earlier payment activity. A canceled route stays excluded on repeat import. A cancellation after release still requires organizer action. The [recorded example](../CHECKOUT.md#settling-a-changed-cart) uses a single enrolled payer and direct testnet transfers.

To replay with no public writes, run `npm run settlement` and the Django test `integration.test_settlement`. A fresh run of `node --import tsx scripts/adjust-demo.ts --one-public-testnet-checkout --desk=PATH` **creates permanent public testnet transactions**. It requires a fresh isolated reviewer socket and migrated local shop. Expect a refusal for the swapped cancellation, then an exception review showing 12 released and 14 returned.

## Browser storefront and restricted signer

Install and migrate the local test shop as above. Use Node 24 with a current Chromium browser. Run the following from the project root.

1. In the reviewer terminal, run `npm run reviewer:isolated`. Its read service pins the first two local test payment IDs, returning only references, amounts, destinations and a cancellation flag for bound orders at settlement. The signer starts under Node permissions with a reduced environment, no child process permission and no direct pretix database access. It has network access to independently discover the till and reconstruct receipts. This separates processes on one machine. The operator and host are shared.
2. In the shop terminal run the printed `npm run storefront -- --desk=…` command. Keep both terminals open. Only the randomly generated loopback URL can access this session. Keep that link private. Use a disposable browser profile.
3. Either choice starts a **public testnet checkout**. **Connect Varial** uses the extension with a new, unfunded disposable account on **Test Net**. The shop funds it with free test assets. Never use an existing personal account. **Reserve two seats** uses the built-in non-exportable WebCrypto test key. The reviewer checks the two synthetic orders before approving enrollment. Approve only the test USDC trustline for issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. Review A, then open **Transaction details** in Varial. Confirm the USDC contract, your address, the entire W destination and 120000000 base units. Cancel on a mismatch. The shop independently validates the body and signature and rechecks both orders.
4. Reload at **Seat A confirmed**. The local service retains the original till and receipt list. Keep the same tab and profile. The browser retains the selected wallet and cart in session storage. Varial must still have the original test account selected. The built-in wallet retrieves its non-exportable key from IndexedDB. Sign only B or request an early close with A alone. The latter requires separate exception consent. A stopped service, expired order or missing key requires manual investigation. Do not open a replacement cart for an uncertain payment.
5. For a full cart the reviewer should reject the deliberately swapped receipts before approving the corrected close. Check the treasury, digest and amount. The shop imports the verified close twice. Inspect the sanitized records under `proof/`. Only the built-in wallet requests key deletion after closure. Disconnect the loopback site in Varial when finished. Dispose of the test profile after the drill.

For a rehearsal without public writes, run `npm run storefront -- --offline` instead of starting either terminal above. Only the wallet, browser and simulated receipts run. Use `node --import tsx scripts/check-storefront.ts LOCAL_URL` with Playwright Chromium installed for a scripted reload. The script defaults to offline and requires an explicit `--live` for a live session. Offline mode uses the built-in signer. See the [recorded extension run](../CHECKOUT.md#varial-on-testnet) to verify the real Varial purchase without new transactions.

For an eligible late credit, keep the original reviewer process open after checkout. The [claim command](../OPERATIONS.md) can request a return with the original close and late deposit hashes. The restricted signer checks the committed vault, digest and reviewer against its own approval and verifies the late payment before requesting fresh consent. The original payer must sign the prepared return. The checkout UI does not submit a claim. A fresh strict reviewer process has no prior close approval.

## Replay your sandbox cart

[Create two practice orders](https://pigeonhole-nu.vercel.app/#sandbox). Choose prices, sign the cart locally, cancel either seat before or after payout, and import twice. **Lose payment response** reloads the page and recovers the original signed envelope from this tab. The browser models settlement and ticket state without network calls. The purchase signature covers the prices, routes and synthetic manifest. Decisions in the exercise are editable.

After **Approve payout**, download the exercise. With the dependencies for `npm run merchant` installed, run the following from the project root, adjusting the path to your download.

```sh
PH_EXERCISE="$HOME/Downloads/workshop-practice.json" npm run merchant
```

The [test adapter](test_sandbox.py) checks the original signature and replays the same prices and decisions against fresh pretix test orders with new IDs and a fresh practice key. It checks the final ticket states, repeats the import and counts completed refunds. Django destroys the test database at the end. No exercise file authorizes a real order or a transfer. Without a file the suite covers early and late cancellation, different prices and a repeated refund.

## Concurrent buyers and separate reviewer

`npm run buyers -- --buyers=3 --check` launches three isolated local storefronts and Chromium wallets. Each signs a two-seat cart. The runner checks for distinct accounts, tills, hashes and order IDs. Leave off `--check` to open the printed URLs yourself. These default commands are offline. `npm run test:station` exercises two concurrent clients, a separate fixture order socket, manual prompts driven by a test and refusal of a crossed enrollment. The Django sandbox suite creates ten orders for five buyers at **one** event, rejects a crossed import and repeats the valid imports in reverse checkout order.

### Optional public group checkout

Use a migrated synthetic shop. These commands prepare separate roles. Opening and confirming a testnet storefront creates new public transfers. Choose two to five buyers and match the count across all three commands.

1. The shop data operator runs `npm run orders -- --buyers=2`. This process serves a limited order feed and never opens the signing profile.
2. A reviewer in their own trusted checkout runs `npm run reviewer:isolated -- --profile=review1 --buyers=2 --feed=ORDER_SOCKET`. They control their own encrypted key and consent terminal. Supply the path to the private Unix socket as seen from that environment. With no external feed, the station starts a local read service for single-machine testing.
3. The checkout operator verifies the public reviewer address directly with the reviewer, then runs `npm run buyers -- --buyers=2 --testnet --desk=DESK_SOCKET --reviewer=PUBLIC_G_ADDRESS`. Each buyer uses a different printed URL and an unfunded disposable wallet. Keep every process running through both imports.

The two Unix sockets require private access. On separate machines use an authenticated private socket forward managed by the operators. Never publish a socket or a wallet URL. Restrict each operator's access to their own files. Node's restricted child process alone cannot protect against the machine owner or a compromised order source.

Each cart uses a separate one-payer till, two unique orders and an independent policy. One reviewer key can approve several carts. The station reserves orders and buyers while enrollment is pending and serializes human approvals. It rejects overlapping orders and extra enrollments. A reconnect for a return must resolve to the original approved till and pass fresh checks. Group enrollment state lasts for the station process. Use the named single-cart flow for process restart drills. The multi-buyer tests are local. The public atomic checkout used one buyer and one operator.
