# Pigeonhole

**Sell two seats with one signature. Prove which seat was refunded.**

A workshop cancels one of two identical tickets. Refunding the wrong seat still balances the books. Pigeonhole gives each pretix order its own Stellar address, checks the cancellation before the shop and reviewer sign, and lets anyone verify the USDC transfers from a public receipt. No memo required.

**[Try the 90-second tour](https://pigeonhole-nu.vercel.app/#judge)** · [Run your own workshop](https://pigeonhole-nu.vercel.app/#sandbox) · [Watch the demo on YouTube](https://youtu.be/YEUOo1uoQdQ) · [Watch the launch on X](https://x.com/eepy_engineer/status/2137103323463663875)

1. **Catch a wrong refund.** Try **Cancel A instead**, then **Cancel B**. Both proposals return 14 USDC. Only B matches the cancellation in pretix. **Verify saved receipts** checks a purchase and three returns from separate orders without a wallet. **Check live Horizon** reads public testnet records.
2. **[Verify a one-signature cart](https://pigeonhole-nu.vercel.app/#checkout).** A buyer signed [two 12 USDC transfers together](https://horizon-testnet.stellar.org/transactions/b12ac3f7c8f4cade6c4fe6236cef1532e3765abb39b4f4603c8a9faf18f415a9). [Recover the 24 USDC settlement](https://pigeonhole-nu.vercel.app/recover.html#eef092589e9d17bd47e8b645687c297c610400d0ee482c5ac9db9aa52cbd73b6) and compare it with [two local imports](proof/pretix-eef09258.json). Each ticket was confirmed once.
3. **[Try to break the merchant sandbox](https://pigeonhole-nu.vercel.app/#sandbox).** Set prices, swap destinations, lose a response, recover after reload and cancel before or after payout. Repeat an import or refund. Download the offline exercise to [replay it in a temporary pretix shop](integration/README.md#replay-your-sandbox-cart).

**About the video** · At [1:20](https://youtu.be/YEUOo1uoQdQ?t=80) the demo compares Classic with our earlier separate-payment mode, still available for the restart drill. [Atomic checkout](CHECKOUT.md) now signs the whole purchase once after wallet setup.

[Open the invoice inbox](https://pigeonhole-nu.vercel.app/#inbox) · [See the testnet evidence](EVIDENCE.md)

## How to run

Use Node 24 and npm. The demo includes the compiled contract and recorded evidence. No environment variables, keys or wallet extension are needed.

```sh
git clone https://github.com/Sanchay117/pigeonhole.git
cd pigeonhole
npm ci
npm run dev
```

Open the local URL printed by Vite. In another terminal, run these checks from the repository root.

| Command | What to look for |
| --- | --- |
| `npm run --silent replay -- --atomic` | Two credits from one purchase and 24 test USDC paid out |
| `npm run settlement` | Verify buyer, shop and reviewer signatures and inspect the paired cases |
| [`npm run buyers -- --buyers=3 --check`](integration/README.md#concurrent-buyers-and-separate-reviewer) | Three simultaneous offline carts with isolated wallets. Requires Playwright Chromium |
| `npm run --silent replay -- --merchant` | The organizer returns 12 test USDC after payout |
| `npm run trial -- --current` | Compare three payment workflows on the same 16 carts |
| `npm run check` | Tests, production build and offline receipt checks |
| [`npm run merchant`](integration/README.md#one-command-check) | Restart both services and repeat local pretix imports. Requires uv and native libraries |

The tour is read-only. Starting a fresh testnet run separately publishes synthetic transactions. Use test assets only.

## Why a workshop would use it

In a [controlled trial](https://pigeonhole-nu.vercel.app/#trial) with synthetic orders and a local pretix shop, seven buyers were modeled as correcting their drafts and four paused carts received approval.

| Workflow | Correct tickets | Carts reviewed | Unresolved test dollars |
| --- | ---: | ---: | ---: |
| Ordinary pretix bank import | 24/31 | 9 | 96 |
| Checked references + pretix | 28/31 | 4 | 48 |
| Pigeonhole + pretix | 28/31 | 5 | 12 |

Against checked references, the organizer had **36 fewer test dollars to reconcile** and one more cart to review. That balance is measured before later refunds. If two buyers abandon the correction, Pigeonhole ties ordinary import at 24 tickets. These [scripted cases](TRIAL.md) measure workflow behavior. Customer demand remains untested.

## Why Stellar

A [Protocol 30 W address](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) pairs a shared Soroban contract with an invoice ID. The destination identifies the seat. A [reviewer](lib/reviewer.ts) checks the payment history and order status before signing with the shop. A [Classic M address](SETTLEMENT.md) also carries an ID. Both designs now require one purchase signature.

In [nine paired cases](https://pigeonhole-nu.vercel.app/#settlement) each design confirmed all 14 active seats without duplicates. Pigeonhole required four extra reviews. It let the payer and reviewer handle three late deposits without calling the shop, leaving 36 versus 40 USDC unresolved at the cutoff. Classic costs less for routine sales in our model. Change the callback time, XLM price and incident assumptions to see when the extra reviews pay off.

| Verify on Stellar testnet | Who approved it |
| --- | --- |
| [14 returned at close](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc), 2 excess on A and 12 for B | Shop and reviewer |
| [12 returned after payout](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) from organizer funds | Shop and reviewer |
| [2 returned after a late deposit](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799) | Original payer and reviewer |

These are separate checkouts. The [restarted checkout](proof/run-05822e22.json) used contract `CDJGUDRZS2IP4I5SYJSODCDKELJBHWNNFPVZQOLOZVBBXLR7H4WBLWTK`. [Public refund effects](https://horizon-testnet.stellar.org/transactions/2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32/effects) show the transfer. The [restart](proof/pretix-05822e22.json) and [ticket imports](proof/merchant-05822e22.json) were observed locally.

## Limits

Testnet prototype for self-controlled wallets using the cart or direct transfers. One operator ran the separate signing processes. The [concurrent buyer drills](integration/README.md#concurrent-buyers-and-separate-reviewer) and [storage restoration test](OPERATIONS.md#storage-expiry-and-signer-loss) ran locally. Signers attest to history. Collusion can misdirect funds and missing keys can block refunds. Public receipts cannot restore private attendee data. The contract is unaudited. [Full limits](EVIDENCE.md#scope-and-limits)

[Contract](contract/src/lib.rs) · [Varial checkout](CHECKOUT.md) · [Crash recovery](RECOVERY.md) · [Build and operations](OPERATIONS.md) · [MIT license](LICENSE)
