# One signature, two exact transfers

[Try the cart](https://pigeonhole-nu.vercel.app/#checkout) · [Signed purchase](https://horizon-testnet.stellar.org/transactions/b12ac3f7c8f4cade6c4fe6236cef1532e3765abb39b4f4603c8a9faf18f415a9) · [Recover settlement](https://pigeonhole-nu.vercel.app/recover.html#eef092589e9d17bd47e8b645687c297c610400d0ee482c5ac9db9aa52cbd73b6) · [Local import log](proof/pretix-eef09258.json)

A disposable CLI buyer approved **one purchase** covering routes 19 and 20. Setting up a fresh test USDC trustline required a separate signature. The contract's `buy` call checks the asset and each full W address, amount and position against the committed manifest. Source authorization covers exactly those nested transfers. Failed calls roll back the whole cart. Each till accepts one such purchase. The shared transaction hash and event position distinguish the two credits. The contract checks the complete group at settlement. History verification reconstructs the group from the signed invocation on a pinned build.

We reversed the two events locally and the separate reviewer refused to sign. The corrected close paid 24 test USDC. Two pretix imports left one confirmation for each synthetic order. One operator drove both terminals. Run `npm run replay -- --atomic` for saved data or `npm run verify -- proof/run-eef09258.json` for Horizon. Use `npm run storefront -- --offline --atomic` to sign in a disposable local browser wallet. Add `--atomic` to the [testnet storefront or CLI checkout](integration/README.md) to use this mode. The public Checkout page uses it by default. Only the CLI cart ran on testnet. The existing Varial capture is a separate-payment purchase.

## Separate-payment mode in the video

**[Restart both services after A](https://pigeonhole-nu.vercel.app/#judge)**. This earlier [testnet checkout](proof/run-05822e22.json) killed the shop and reviewer processes, preserved the browser wallet and local order database, then resumed on the same till. After B was paid and both tickets confirmed, the shop canceled B. [A separate signed transfer](https://pigeonhole-nu.vercel.app/recover.html#2344de8ff029eeb5a7026cdc0a4c8485fb09264a1289be0dac5947336a45fd32) returned 12 test USDC from the organizer. The [second import](proof/merchant-05822e22.json) made no additional refund. See the [local reproduction and limits](integration/README.md#restore-a-cart).

[Open the two-seat checkout](https://pigeonhole-nu.vercel.app/#checkout) or run `npm ci && npm run dev` with Node 24 and open **Checkout**. The rehearsal runs offline. The addresses in this preview are synthetic.

Select A and B. Each costs 12 test USDC. **Swap addresses** keeps the total at 24, but each payment now names the other seat. **Combine amounts** assigns 24 to A and zero to B. Both changes block checkout. Choose **Restore exact payments** and **Rehearse checkout** to match both seats.

| Buyer instruction | Amount allocated | Amount returned | Seats matched |
| --- | ---: | ---: | ---: |
| Send 24 to A with the original direct payment | 0 | 24 | 0 |
| Send 12 to A and 12 to B using checkout | 24 | 0 | 2 |

These are synthetic results. The first row replays the original [combined-payment case](examples/comparison.json). The second changes the instructions before payment. The settlement policy and the [20-batch comparison](COMPARISON.md) are unchanged. The buyer still has to choose the intended seats.

![A swapped pair of valid addresses blocks the whole cart even though its total is correct.](launch/checkout.png)

## A wallet, a reviewer and two pretix orders

Open [Checkout](https://pigeonhole-nu.vercel.app/#checkout) and choose **Verify saved signatures**. The browser checks the buyer signatures on both archived envelopes, the expected payment instructions and the reviewer’s signed statement. **Check the receipt** independently fetches the public close from Horizon. These checks are read-only. The site selects the [browser wallet run](#browser-interruption-on-stellar-testnet) for routes 9 and 10. The table below covers the earlier CLI run for routes 7 and 8.

| Step | Stellar CLI evidence |
| --- | --- |
| Buyer | A disposable Stellar CLI identity signed [12 USDC for #7](https://horizon-testnet.stellar.org/transactions/04a5eeef9dae3e14b1995fc15d8ce82c9a3442b809c059eb4a089ec51b1fa17e) and [12 USDC for #8](https://horizon-testnet.stellar.org/transactions/3eeaa969d572e1150f039f946e16dcf29b583171391e39a6480cdeeafab6bda2). |
| Reviewer | A separate terminal read both pending orders directly, scanned Stellar RPC, rejected swapped receipt IDs and checked the corrected book against Horizon. The [signed statement](proof/pretix-578a5577.json) binds one rejection to the accepted digest. |
| Shop | [Horizon effects](https://horizon-testnet.stellar.org/transactions/578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7/effects) show the 24 USDC credit. Both test orders went from pending to paid, with one confirmed payment each after either import. |
| Scope | One operator ran both terminals on one machine. Signatures verify keys and messages. Client software, reviewer decisions and private order status are local evidence. These are synthetic orders and test funds. |

```sh
npm run verify -- proof/run-578a5577.json
npm run --silent replay -- --wallet
node --import tsx --test tests/strict-reviewer.test.ts
```

[How to run both terminals](integration/README.md#external-wallet-and-separate-reviewer) · [Saved testnet data](tests/horizon-578a5577.json) · [Recover the shop credit](https://pigeonhole-nu.vercel.app/recover.html#578a5577b61b228d056fcbb03e215f2d987c0f15d136a0b0249f68f69eed04c7)

## One public testnet checkout

We ran the checkout with two synthetic orders from a local pretix test shop. The same disposable buyer sent [12 test USDC to route 5](https://horizon-testnet.stellar.org/transactions/ef06b2df70ffbc564aeae5ca3c592316877d773680ae47aae96874c3783e252f) and [12 to route 6](https://horizon-testnet.stellar.org/transactions/c52078565d4878fae8b8add2a614bb09138e24c04ba87ebe0c128449bcabb9ad). The [close effects](https://horizon-testnet.stellar.org/transactions/0ee32d47907876432b39d1267be9d5a86e72f6497f4636577294b5fc9246ece3/effects) show 24 credited to the shop. Zero was returned or reserved. The two separate signing keys ran on the same machine.

The [local import record](proof/pretix-0ee32d47.json) shows both orders confirmed at the first sync. Both were already confirmed at the second. Horizon verifies the transfers and settlement. The order statuses come from the local shop.

After `npm ci`, verify the [saved proof](proof/run-0ee32d47.json) against Horizon or recover the two invoices using the close hash alone. The last command replays [saved public responses](tests/horizon-0ee32d47.json) offline. All three commands are read-only. The recovery and replay CSVs matched byte for byte in this run.

```sh
npm run verify -- proof/run-0ee32d47.json
npm run --silent recover -- 0ee32d47907876432b39d1267be9d5a86e72f6497f4636577294b5fc9246ece3
npm run --silent replay -- --checkout
```

## What gets checked

1. **Freeze the selection.** Each order has a unique reference, a route ID and a price in units of 0.0000001. The [buyer checks](lib/checkout.ts) derive a full W address from the till and each route. The browser offers two to four sample seats. The planner accepts 2 to 20 orders totaling at most 90 test units from one buyer.
2. **Check every proposed payment.** All references, destinations and amounts must agree with the selection before preparing the first transfer. A valid address for a different order, a bare till, a wrong till or a difference of one smallest unit stops the cart.
3. **Recheck before signing.** The [testnet path](lib/testnet.ts) reads the open till, its asset, treasury, orders and existing payments. Each expected confirmation must still be present and exact. In a strict checkout, extra credits from that buyer to selected seats trigger review. A credit on an unsent seat stops further charges. The [pretix bridge](integration/bridge.py) also refreshes both test orders, including cancellation, expiry and payment state. The checkout compares the serialized operation with the expected asset transfer and checks its source, network and authorization.
4. **For separate payments, confirm each transfer separately.** A confirmed payment does not roll back if the next one fails. An uncertain broadcast stops the run. Check the displayed transaction hashes and till before taking any further action. The app never retries a seat payment automatically. A payment or cancellation can still arrive between a check and a ledger confirmation.
5. **Close once.** After the payments, the reviewer independently reconstructs the book before signing the close. Save the close hash to recover the settlement. In the local pretix integration, only eligible paid orders become confirmed. The public receipt cannot restore private customer details.

## Reproduce the evidence

Run `npm run checkout` for the checkout tests after installation. The [offline adapter](lib/checkout-preview.ts) builds and decodes unsigned Stellar transaction envelopes with simulated source authorization. It neither signs nor asks an RPC to simulate them.

| Local check | Result |
| --- | ---: |
| All 11 possible seat selections in USDC and XLM | 22 carts matched, 56 transfers |
| Substitutions of another selected seat's valid address | 96 blocked |
| Wrong till, bare till or unassigned route | 56 blocked per case |
| One smallest unit too high or too low | 112 blocked |
| One combined payment for the entire cart | 22 blocked |

The [enumeration](tests/checkout-matrix.test.ts) checks 398 altered drafts. These counts measure the implemented rules. They cannot predict customer error rates, sales or staff time saved.

- [Archived testnet replay](tests/checkout.test.ts) verifies the [earlier two-order pretix run](proof/run-689a9409.json), including its late refund, using [captured Horizon responses](tests/horizon-689a9409.json). Both original transfers pass individually. Swapping the envelopes fails. This run predates the buyer checkout.
- [Django tests](integration/test_checkout.py) exercise real local pretix orders with simulated settlement. They reject combined and swapped payment drafts, confirm both corrected orders once, and check that another import changes neither order. See the [environment setup](integration/README.md).
- [Browser rehearsal](scripts/check-comparison.ts) runs with `npm run compare:browser` after `npx playwright install chromium --only-shell`. It checks the correction flow, currency changes and layout at 28 widths. It stops before creating a public till.

## Optional public testnet

**Run on testnet** in Checkout opens a confirmation before creating any accounts. **Create test till** funds disposable accounts, deploys a contract and displays fresh addresses. Approve the whole cart or cancel. The browser uses synthetic orders and never connects to a live shop. Keep the tab open. Interrupting the exercise can leave test assets on an open till after the disposable keys are gone.

The separate command `npm run checkout:pretix` creates public testnet transactions with the local test shop and runs automatically. It requires the [pretix environment](integration/README.md). Neither path accepts a wallet secret. Use test assets only.

## Interrupted payments

[Try the reload drill](https://pigeonhole-nu.vercel.app/#resume). Reload after A, finish only B, stop with A for review or simulate losing B's response. The drill checks saved buyer signatures and replays the two testnet transfers offline. The early stop is a simulation. It needs an explicit exception decision and a valid close before the shop can confirm A.

The checkout engine records the expected hash before sending. Re-entry checks the open till, order list, payer, routes, amounts and full set of receipt hashes. An unresolved hash, extra deposit or changed draft stops progression. No transaction is retried automatically. A completed cart has no remaining payment actions.

The standalone site's live sandbox keeps only public transaction pointers in tab storage for inspection. Reloading it discards the disposable keys. Use the local storefront for a signer that survives a browser reload. Keep its checkout service running.

## Browser interruption on Stellar testnet

[Replay the interruption](https://pigeonhole-nu.vercel.app/#resume) · [Verify both payments](https://pigeonhole-nu.vercel.app/recover.html#4dfb3bc4d6dc80f60e7e0c82b093babcca11d63ba8b2bae7e41b09dcbe9e6fb6) · [Public close effects](https://horizon-testnet.stellar.org/transactions/4dfb3bc4d6dc80f60e7e0c82b093babcca11d63ba8b2bae7e41b09dcbe9e6fb6/effects)

A [scripted browser](scripts/check-storefront.ts) signed route 9, reloaded and signed route 10. The [shop log](proof/pretix-4dfb3bc4.json) records the reload, both pending orders, and two imports leaving one confirmation each. The [public ledger](proof/run-4dfb3bc4.json) independently shows two distinct payments for 12 and one close for 24 test USDC. The reviewer signed a record of one rejection before approval. The browser reload, rejected proposal contents and order transitions are local observations. One operator ran the shop and signer on the same machine.

Run `node --import tsx --test tests/browser-checkout.test.ts` for offline verification or `npm run verify -- proof/run-4dfb3bc4.json` to query Horizon. See the [two-terminal instructions](integration/README.md#browser-storefront-and-restricted-signer) for the browser wallet and restricted reviewer.

### One-seat exception

A buyer who stops after A can request settlement of that payment alone. The reviewer must accept the incomplete cart and then approve its exact close. The unpaid route stays on hold. With only one payment there is no valid nonempty stale prefix to simulate. The runner skips that demonstration and still requires discovery, order checks, both signers and the contract balance check.

Run `npm run test:storefront` with Playwright Chromium installed to exercise the browser wallet twice offline, once per branch. The Rust test `early_close_releases_only_the_paid_seat_once` checks the single payment and rejects a second close. Only the two-payment browser branch was broadcast in the recorded run.

## Settling a changed cart

[Open the adjusted close](https://pigeonhole-nu.vercel.app/recover.html#68af9ae612b685396437d34925d463a3691b07c9d4bb0a4bfab00d3cfadababc) · [Direct deposits](proof/run-68af9ae6.json) · [Two pretix imports](proof/pretix-68af9ae6.json) · [Saved Horizon evidence](tests/horizon-68af9ae6.json)

The wallet enforces exact payments. For the exception test a disposable account sent **14 to A** and **12 to B** directly. The organizer canceled B before settlement. The reviewer refused a proposed cancellation of A even though that would have left the same amount for the shop. The signed review record covers the digest and refusal count. The [exercise script](scripts/adjust-demo.ts) shows the attempted substitution. The declined proposal stayed off-chain.

| Seat | Received | Shop | Buyer | Local order after two imports |
| --- | ---: | ---: | ---: | --- |
| A, route 15 | 14 | 12 | 2 | Confirmed once |
| B, route 16 | 12 | 0 | 12 | Canceled, zero confirmations |

The shop and reviewer each read the bound orders and observed credits. They sign an adjustment with a sorted list of canceled IDs. The contract requires one payer, caps funded active routes at the committed price, and returns the rest to that payer in one transfer. A short payment never borrows from a different route. The general multi-payer close and historical receipts retain their original rules.

If the cart changes during consent, the reviewer withholds the signature. The shop can prepare one revised proposal for a new decision before broadcast. Refusal, disconnect or an uncertain broadcast stops the run. The final order check and ledger execution span two systems. A later cancellation remains a manual case and never confirms a canceled ticket at import. The timing changes were tested offline after this recorded run.

Run `npm run replay -- --adjust` to reconstruct the CSV offline. Use `npm run settlement` to verify the signatures and import record or `npm run verify -- proof/run-68af9ae6.json` to read Horizon. Public evidence binds the canceled route to a signed payout. Only the local shop knows why the order changed.

## Varial on testnet

[Verify both purchases and the late refund](https://pigeonhole-nu.vercel.app/#settlement) · [Open the 24 USDC close](https://pigeonhole-nu.vercel.app/recover.html#a8e098702664d21f17568ee5f1dd53fbc32ef67694cdae7af373d109f64b39a6) · [View the import log](proof/pretix-a8e09870.json)

We used the [official Varial 5.54.0 build](https://github.com/stellar/freighter/releases/tag/5.54.0) in a temporary Chromium profile with [the Varial SDK](https://github.com/stellar/freighter-developer-docs/blob/main/extension/installation.md) 7.0.0. The extension signed a test USDC trustline, then two separate 12 USDC transfers. After paying route 13 we reloaded the same tab. Only route 14 remained. The reviewer refused the swapped proposal before approving the [corrected payout](https://horizon-testnet.stellar.org/transactions/a8e098702664d21f17568ee5f1dd53fbc32ef67694cdae7af373d109f64b39a6/effects).

The compact confirmation screen showed the network and fee. **Open Transaction details** to see the contract, transfer parameters and XDR. We compared the envelope, payer, complete W address and raw amount of 120000000 base units for each seat. The browser checks the chosen account and network before and after signing. It compares the body with the pinned cart and verifies the returned signature. The shop checks it independently before broadcast. No wallet key is sent to the shop.

Signing runs in the [local loopback storefront](integration/README.md#browser-storefront-and-restricted-signer). The public comparison replays the evidence without requesting a wallet. The local order log records the wallet selection and reload. The ledger verifies payments and authorizations. A signature alone cannot identify the wallet application or prove a reload. One operator drove the browser and the separate reviewer.

Run `npm run replay -- --varial` for the captured close and `npm run audit:checkout -- --live` for a fresh read of all three wallet histories. The [adapter tests](tests/varial.test.ts) use a controlled SDK substitute and real disposable signatures to exercise rejection, account changes, network switches and altered instructions. A fresh unfunded wallet declined the offline trustline for insufficient fees. Offline rehearsal uses the built-in test wallet.
