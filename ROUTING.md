# A memo or an invoice address?

[Try the comparison](https://pigeonhole-nu.vercel.app/#compare). One wallet owes 12 test USDC on each of two invoices. The buyer intends to pay A, invoice 4101. B is 4102. Keep the payer and amount fixed, then change where the ID appears.

![The memo is missing. A strict importer needs review, while the W address still identifies seat A.](launch/routing.png)

| Instruction for a 12 USDC payment | Classic payment to one G account | Direct USDC contract transfer to one till |
| --- | --- | --- |
| Both identify A | Match A by memo ID | Match A by destination ID |
| Omit the memo, keep A's W address | Review the payment | Match A |
| Keep memo 4101, send to the bare C address | Match A | Return 12 at close |
| Both identify unknown invoice 4199 | Review the payment | Return 12 at close |
| Both identify B | Match B by mistake | Match B by mistake |

**Where the difference matters.** An invoice address removes a separate field the buyer or wallet has to preserve. The last row shows why the [checkout](CHECKOUT.md) also checks the full address against the selected order before signing. The buyer can still select the wrong order. A checkout that validates a memo against the selected order could also catch an altered memo.

## What runs in the browser

The [comparison](lib/routing.ts) builds two alternative, unsigned testnet transactions using the Stellar SDK and decodes each serialized envelope. The two controls vary independently. Open **Inspect unsigned XDR** to examine either envelope.

- **Classic payment.** A shared G account receives USDC. The example importer looks up a numeric memo ID and checks the amount. A missing or unknown ID goes to review. This is one matching policy. Other services can require memos, use muxed accounts or reject payments.
- **Protocol 30.** The USDC Stellar Asset Contract receives a direct `transfer` call. Its destination is a [W address](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) combining the shared contract with an invoice ID, or the bare C address if the ID is absent. The [same decoder used for recovery](lib/book.ts) reads the destination. The result projects the close for one enrolled payer. A separate [checkout check](lib/checkout.ts) reports whether the selected seat permits that destination. The wallet must support [muxed contract destinations](https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos) on this call.

These are examples of routing behavior. No signing, simulation or submission occurs. The browser does not estimate wallet support, error frequency or staff time. The [testnet workshop](proof/run-7515ed0f.json) separately demonstrates a real return to the payer at close. The [spreadsheet and pretix comparison](COMPARISON.md) measures a different set of order and payment outcomes.

## Reproduce all 16 combinations

With Node 24, run `npm ci`, then run the [routing tests](tests/routing.test.ts).

```sh
node --import tsx --test tests/routing.test.ts
```

The tests vary both IDs across A, B, unknown and missing. They check the decoded payment amount, asset, sender, destination, memo, matched invoice and checkout decision. The [browser tests](scripts/check-comparison.ts) cover the presets, manual selection and XDR display.
