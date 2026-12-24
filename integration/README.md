# Local pretix payment provider

The [pretix payment provider API](https://docs.pretix.eu/dev/development/api/payment.html) registers Pigeonhole as an event payment method. It only accepts test-mode USD events. The checkout uses a one-to-one test USD to test USDC convention. There is no exchange rate feed.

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
