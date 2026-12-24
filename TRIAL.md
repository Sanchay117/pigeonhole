# Do checkout checks reduce follow-up?

## Protocol

This second experiment starts with the same two selected $12 seats in each of [16 scripted carts](examples/checkout-trial.json). It tests prevention before payment. The [original 20 batches](COMPARISON.md) instead fix incoming payments, including single-seat purchases and installments. Keep the two studies separate.

Use pretix's bank importer with ordinary references, a reference check before that same importer, and Pigeonhole's guarded checkout with the local pretix provider. The middle control is an experimental check, separate from the standard bank importer. Check the recipient field used by each method and exact amounts in seat order. Change the same field on each side. Draft errors occur before approval. A blocked cart gets one correction to the selected orders. Also score a sensitivity case where the buyer abandons every blocked cart. Never silently fix a received transfer.

Controls include ordinary delivery and reversed arrival. Seven damaged drafts exercise swapping, unknown and absent identifiers, a combined payment, amount errors, a duplicate as listed. After signing, allow a partial checkout, cancellation before import, extra credit, missing and corrupted bank references, and symmetric route failures outside the protected checkout. Both seats are intended except the canceled ticket. The interrupted buyer still wants both seats.

Count correct, wrong and missed tickets, unresolved dollars, carts requiring organizer review, blocked drafts, and carts needing another purchase. An organizer review is one batch with unallocated funds or an incorrect confirmation. Count one repurchase per cart with at least one intended ticket still unpaid, even if a refund has already resolved the money. Also report the union of both queues. Use the ordinary exact settlement policy on delivered credits for the routed comparison. The stricter one-use reviewer demo can stop such a close entirely.

Measure elapsed time around actual local pretix import calls and replay them to check idempotence. Exclude shop creation, ledger I/O, settlement, signature prompts and human decisions. Publish raw observations and a repeatable test. Counts describe this case mix. Timings measure software latency only. Neither is a measurement of human effort or actual demand.
