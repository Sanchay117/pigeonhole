# Pigeonhole

## One line

A workshop organizer can lose the invoice spreadsheet and still recover every order, payment and refund from one Stellar transaction hash.

## The problem

Ink & Fold billed 54 XLM. One wallet sent exactly 54 XLM. Should the shop issue every ticket?

There are 24 ways to assign those five payments to four invoices by amount alone. Every assignment marks ticket INK-044 paid. No transfer actually identified that ticket.

## How it works

The shop commits each order and amount to a Soroban contract before collecting. Each invoice gets a Protocol 30 W address that routes funds to one shared till. A reviewer reconstructs the proposed payments from Stellar Horizon before co-signing. Swapping two equal receipts preserves the total and fails the review.

At close, the contract calculates the exact matches and sends both the shop payout and the returns in one transaction. A separate recovery page needs only the closing hash as user input. It retrieves the original invoice list and payment references, checks the contract code, authorizations and actual payouts, and produces a CSV.

## Testnet evidence

- [Workshop close](https://horizon-testnet.stellar.org/transactions/358ed8bdb687fb0a6886391f15c7e097f1668523a124268e033a8cc9b6c02293/effects) paid 42 XLM to the shop and returned the untagged 12 XLM to the sender.
- [Three-buyer close](https://horizon-testnet.stellar.org/transactions/4485a09c1a87cc72d56f34ba998688be1074920acd1870c0f33685e39e82fb1d/effects) paid 20 XLM and returned 30 XLM across four exceptions. Reproduce it with `npm run rehearse` or edit the included CSV files.
- [Another browser settlement](https://horizon-testnet.stellar.org/transactions/7e1cb9b104cc7c72a518c6f968f120ac548a910f187eaebbca8b425d1964c276/effects) used a fresh till and disposable accounts.

The examples use fictional orders and test XLM. The two keys share a demo process. Soroban cannot read historical deposits, so both signers attest to them. Each till accepts one close. Late transfers, exchange deposits, private invoice data and production custody are outside the prototype's scope.

## Try it

Run `npm ci && npm run dev` with Node 24. Select **Hide route IDs**, **Reveal actual routes**, then **Rebuild from one hash**. In **Evidence**, select **Swap two receipts**. Use **Run live demo** to make a new batch with free test XLM. No login required.

## 60-second video outline

| Time | Screen | Voice |
| --- | --- | --- |
| 0-9s | Hide route IDs, Try another match | We billed 54. We received 54. Here are 24 ways to balance the spreadsheet and still issue a ticket without proof of payment. |
| 9-19s | Reveal actual routes | Two transfers bought the kit. No transfer identified the last ticket. Stellar lets us give each order its own address on one contract. |
| 19-31s | Evidence, Swap two receipts | Now I swap two payments of exactly the same size. The numbers still agree. The second signer checks the original transfers and catches the swap. |
| 31-41s | Show Horizon effects | The contract paid the shop 42 and sent the unassigned 12 straight back. Both transfers happened together. |
| 41-55s | Open recover.html in a fresh tab and paste only the close hash | Suppose I lose the invoice file. With just this hash, we can reconstruct the orders, verify the settlement and export the books again. |
| 55-60s | Recover the three-buyer batch | Different buyers, seven transfers, four returns. Try it with your own sample CSV. |
