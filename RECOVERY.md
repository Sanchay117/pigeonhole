# Disaster recovery drill

[Start with an empty payment ledger](https://pigeonhole-nu.vercel.app/#disaster). A workshop keeps the private ticket orders and a single [late refund hash](https://horizon-testnet.stellar.org/transactions/8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799). The original payment index is unavailable. The drill creates a fresh database and leaves the original shop intact.

1. Choose **Rebuild from refund** for archived testnet data or **Use live Horizon** for fresh reads. The verifier follows the refund to the original close, reconstructs the deployment and payment instructions and checks payout effects. It also verifies that the late transfer went back to its sender.
2. Look for five transactions. Two seat payments of 12 funded a 24 USDC shop payout. A separate late payment of 2 was returned. That return did not refund a ticket.
3. Choose **Check surviving orders**. Route 3 has one confirmed payment. Route 4 was canceled and stays on hold despite the payment. Its cancellation refund is a separate organizer decision.
4. Choose **Import again** and download the CSV. The unique transaction IDs keep the five records intact. The CSV groups transfers by invoice and return, so row count differs from transaction count.

## Reproduce

The [recorded drill](proof/disaster.json) used live testnet Horizon, a new in-memory SQLite database and read-only access to the original local pretix test shop. The first pass inserted five transactions. The second inserted zero. Customer secrets and order codes stay local. The browser uses a temporary IndexedDB database and a sanitized snapshot of the same order checks.

```sh
npm ci
npm run disaster
npm run disaster -- --live
```

The default command uses [saved Horizon responses](tests/horizon-689a9409.json). Add `--live` for public network reads. Only on the machine retaining the original private test shop, add `--shop` to recompute the commitments from the original pretix orders with SQLite writes disabled. Another shop with the same numeric IDs will fail the commitment check.

Recovery depends on available ledger history, the pinned verifier and the starting receipt. A refund identifies one late payment. It does not enumerate later unrelated activity. The shop must retain its order secrets and current booking state. This drill neither issues tickets nor writes to pretix.
