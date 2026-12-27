# Pigeonhole

**Match Stellar USDC payments to tickets, even when buyers leave the memo blank.**

A workshop sells two seats for 12 USDC each. The same wallet pays for both. When the organizer cancels one seat, the refund can balance perfectly and still cancel the wrong ticket.

**[Try the interactive tour](https://pigeonhole-nu.vercel.app/#judge)** · [Watch the 90-second demo on YouTube](https://youtu.be/YEUOo1uoQdQ) · [Watch the launch video on X](https://x.com/eepy_engineer/status/2137103323463663875)

**[Pay both seats with one signature](https://pigeonhole-nu.vercel.app/#checkout)** · [Verify the 24 USDC settlement](https://pigeonhole-nu.vercel.app/recover.html#eef092589e9d17bd47e8b645687c297c610400d0ee482c5ac9db9aa52cbd73b6). The video at 1:20 shows the earlier separate-payment mode, still available for the restart drill. The new [atomic checkout](CHECKOUT.md) signs both transfers together after wallet setup.

Try **Cancel A instead**, then **Cancel B**. Both proposals return 14 USDC. Only B matches the cancellation in pretix. Select **Verify saved receipts** to check the signatures and transfers without a wallet. **Check live Horizon** reads the public testnet records.

[Open the invoice inbox](https://pigeonhole-nu.vercel.app/#inbox) · [See the testnet evidence](EVIDENCE.md)

[Run your own workshop](https://pigeonhole-nu.vercel.app/#sandbox) and try to refund the wrong seat. Change prices, lose a response, recover after reload, cancel before or after payout and repeat the import. Download your exercise to [replay it in a temporary pretix shop](integration/README.md#replay-your-sandbox-cart).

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

A [Protocol 30 W address](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md) pairs a shared Soroban contract with an invoice ID. The destination identifies the seat. A [reviewer](lib/reviewer.ts) checks the payment history and order status before signing with the shop. A [classic M address](SETTLEMENT.md) also carries an ID and allows a one-signature purchase. Both designs now support one purchase signature. Pigeonhole adds a return path for late deposits while the shop is offline.

| Verify on Stellar testnet | Who approved it |
| --- | --- |
| [14 returned at close](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc), 2 excess on A and 12 for B | Shop and reviewer |
| [12 returned after payout](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) from organizer funds | Shop and reviewer |
| [2 returned after a late deposit](https://pigeonhole-nu.vercel.app/recover.html#8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799) | Original payer and reviewer |

These are separate checkouts. The [restarted checkout](proof/run-05822e22.json) used contract `CDJGUDRZS2IP4I5SYJSODCDKELJBHWNNFPVZQOLOZVBBXLR7H4WBLWTK`. [Public refund effects](https://horizon-testnet.stellar.org/transactions/2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32/effects) show the transfer. The [restart](proof/pretix-05822e22.json) and [ticket imports](proof/merchant-05822e22.json) were observed locally.

## Limits

Testnet prototype for known wallets and direct transfers. One operator ran the separate signing processes. Signers attest to history. Collusion can misdirect funds and missing keys can block refunds. Public receipts cannot restore private attendee data. The contract is unaudited. [Full limits](EVIDENCE.md#scope-and-limits)

[Contract](contract/src/lib.rs) · [Varial checkout](CHECKOUT.md) · [Crash recovery](RECOVERY.md) · [Build and operations](OPERATIONS.md) · [MIT license](LICENSE)
