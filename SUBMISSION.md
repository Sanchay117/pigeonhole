# Pigeonhole

**Sell two seats with one signature. Prove which seat was refunded.**

[Try the 90-second tour](https://pigeonhole-nu.vercel.app/#judge) · [Run a workshop](https://pigeonhole-nu.vercel.app/#sandbox) · [Watch the demo](https://youtu.be/YEUOo1uoQdQ) · [Source and setup](https://github.com/Sanchay117/pigeonhole#how-to-run)

A workshop sells two 12 USDC seats. A buyer sends 14 to A and 12 to B. The organizer cancels B. Either cancellation would return 14. Only one leaves the right person on the door list.

Try **Cancel A instead**, then **Cancel B**. Pigeonhole gives each pretix order its own Stellar Protocol 30 W address. The reviewer checks the payment history and the shop’s cancellation before signing. The Soroban contract keeps 12 for A and [returns 14](https://horizon-testnet.stellar.org/transactions/68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc/effects), including A’s 2 USDC overpayment.

## Check the evidence without a wallet

- [Verify a purchase](https://pigeonhole-nu.vercel.app/#checkout). One buyer signature covered [two exact transfers](https://horizon-testnet.stellar.org/transactions/b12ac3f7c8f4cade6c4fe6236cef1532e3765abb39b4f4603c8a9faf18f415a9) after wallet setup. Recover the [jointly signed settlement](https://pigeonhole-nu.vercel.app/recover.html#eef092589e9d17bd47e8b645687c297c610400d0ee482c5ac9db9aa52cbd73b6) and check that two local imports confirmed each ticket once.
- [Recover after a crash](https://pigeonhole-nu.vercel.app/#resume). The video shows the earlier separate-payment mode. We stopped both services after A and resumed with only B left to pay. When B was canceled after payout, the organizer funded a [12 USDC refund](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32).
- [Take the shop offline](https://pigeonhole-nu.vercel.app/#settlement). The buyer and reviewer can still [return a late deposit](https://horizon-testnet.stellar.org/transactions/8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799/effects). A cancellation after payout still needs the organizer’s approval and funds.

## When does it help?

In [nine paired scenarios](https://github.com/Sanchay117/pigeonhole/blob/main/SETTLEMENT.md), Classic M and Pigeonhole each confirmed all 14 active seats with nine purchase signatures. Pigeonhole avoided three shop callbacks at the cost of four extra reviews. Classic costs less in our quiet-week model. Change the assumptions to see when that reverses.

Across [16 synthetic carts](https://pigeonhole-nu.vercel.app/#trial), Pigeonhole and checked references both confirmed 28 of 31 tickets when all blocked drafts were corrected and four exceptions approved. Pigeonhole left 12 versus 48 test dollars unresolved before merchant refunds and needed one extra review. Ordinary bank import confirmed 24 tickets. Two abandoned corrections erase the ticket advantage over bank import.

Stellar testnet records the transfers and signatures. Ticket states, service restarts and concurrent buyers were tested locally with synthetic orders. One operator ran the separate signing processes. The contract is unaudited and losing a required key can block returns. [Evidence and limitations](https://github.com/Sanchay117/pigeonhole/blob/main/EVIDENCE.md)
