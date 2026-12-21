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

The local bridge supports `checkout`, `attach VAULT EXPECTED_TREASURY` and `sync CLOSE_HASH`. Only run against the isolated local test shop. A public receipt cannot restore pretix's private customer mapping.

After a successful sync, a pending order held for review stops showing its deposit address. A repeat import keeps it on hold. Until the organizer imports the close, pretix can still show the earlier payment instructions.

To test the provider without sending transactions, use the environment above and run the following command. Django creates a temporary test database. The test uses two pretix orders and simulated settlement rows to check confirmation, an unpaid order, duplicate sync and withdrawal of the closed address.

```sh
.local/pretix-env/bin/python -m pretix test integration.test_checkout
```

The [workflow comparison](../COMPARISON.md) also runs pretix's bank importer on the same 20 synthetic cases. Run `.local/pretix-env/bin/python -m pretix test integration.test_comparison` to verify both providers against the saved results without sending payments.
