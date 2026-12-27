# Pigeonhole

**Stellar USDC ticket payments without memos.**

[Try it in 90 seconds](https://pigeonhole-nu.vercel.app/#judge) · [Public source and setup](https://github.com/Sanchay117/pigeonhole#how-to-run)

Two workshop seats cost 12 USDC each. A buyer sends 14 to seat A and 12 to B. The organizer cancels B. Refunding the wrong seat still balances the books. Try **Cancel A instead**, then **Cancel B**. The reviewer refuses the first proposal before signing.

Pigeonhole gives every invoice a Stellar Protocol 30 W address. The destination carries the seat ID into one Soroban contract. The shop and reviewer check pretix orders before payout. The contract keeps 12 for A and returns [14 to the buyer](https://horizon-testnet.stellar.org/transactions/68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc/effects).

In a separate [testnet checkout](https://github.com/Sanchay117/pigeonhole/blob/main/proof/run-05822e22.json), we stopped both services after A. On restart the buyer only paid for B. After payout, the organizer funded a [12 USDC refund](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32). A repeated import recorded no second refund.

[Classic M addresses](https://pigeonhole-nu.vercel.app/#settlement) support a simpler purchase. Pigeonhole lets the buyer and reviewer [return a late deposit](https://horizon-testnet.stellar.org/transactions/8406efed0598e91f029823b64c603554247b3d5d3d0d803a38e21f80c6cf1799/effects) while the shop is offline.

Across [16 synthetic carts](https://pigeonhole-nu.vercel.app/#trial), Pigeonhole and checked references both confirmed 28 of 31 tickets when all blocked drafts were corrected and four exceptions approved. Pigeonhole left 12 versus 48 test dollars unresolved before merchant refunds and required five reviews versus four. Ordinary bank import confirmed 24 tickets. Two abandoned corrections erase that ticket advantage.

The testnet transfers are public. Ticket states and restarts were observed locally with synthetic pretix orders. One operator ran both signing roles. [Evidence and limitations](https://github.com/Sanchay117/pigeonhole/blob/main/EVIDENCE.md)
