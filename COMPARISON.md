# Reconciliation comparison

## Test plan

Twenty synthetic batches each contain two 12 USD workshop seats. Every method sees the same incoming payments in the same order. The [fixture](examples/comparison.json) fixes the organizer's intended ticket list before any matcher runs. Only the scorer reads that list. A test USDC represents one USD in this exercise.

The question is which tickets should be marked paid at import. The organizer accepts active orders fully funded by an enrolled buyer. An overpayment can cover one seat with the balance owed back. A combined payment can cover two seats. A canceled order or an unrelated sender cannot authorize a ticket. These are the test organizer's choices. A merchant with different policies might score a different result.

- The spreadsheet sums payments by normalized event and order reference, including installments. It requires an exact total on an active order. It never guesses from price.
- The pretix bank transfer plugin receives the reference, amount, date and payer and applies its own order matching.
- Pigeonhole receives the corresponding route, amount and sender, partitions unenrolled credits and runs its reconciliation logic. The test provider checks the order at import. Returns are calculated under the exact settlement policy. No test payment is sent.

A correct confirmation marks an intended ticket paid. A wrong confirmation marks a different ticket paid. A missed ticket is an intended ticket that stays unconfirmed. An order can only count once per measure. The scorer also tracks funds applied to confirmed tickets, automatic returns and unresolved funds. Applied money is capped at face value, including on a mistaken confirmation. The three amounts must sum to gross receipts for every workflow and batch.

Count a batch with unresolved funds once as a proxy for manual follow-up. This includes reserves, partial payments left pending, unallocated funds, overages and cancellation reviews. A full reversal can leave the intended ticket unpaid and require another payment. Silent errors, buyer retries, setup, fees and time spent are outside this workload measure. Report misses and wrong confirmations alongside it.

The three reference faults have matching route faults. Keep these groups separate when interpreting results. The mix deliberately tests edge cases and cannot estimate their prevalence or operator time saved.
