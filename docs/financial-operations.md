# Financial operations: what is guaranteed, and what isn't

## Guaranteed by the database, for every role

- **Outstanding exposure is never stored.** It is capital deployed less the sum of the repayment
  entries, worked out each time (`outstanding_principal()`, and the same sum in
  `src/lib/calculations.ts`; a test checks that they agree).
- **Repayments can't be edited or deleted**, even by the database owner. A trigger refuses.
- **Repayments can't add up to more than was deployed**, including when two arrive together.
- **The same form can't record twice**, even if its answer was lost and it was sent again.
- **Each entry is saved with its audit record, or neither is.**

## Correcting a mistake

A wrong repayment is **reversed**, not changed. The reversal is a second entry in the same table:

| | Original | Reversal |
|---|---|---|
| Amount | ₦5,000,000 | -₦5,000,000 |
| Refers to | | The original |
| Who, when | Kept | Who reversed it, and when |
| Reason | | Required, and visible to the transaction's investor and investee |

Exposure goes back up through the ordinary sum. Nothing about it is updated by hand.

- A repayment can be reversed once. A unique index enforces it, so two people reversing at the same
  moment can't both succeed.
- A reversal takes back the whole amount. To correct an amount, reverse it and record the right one.
- A reversal can't be reversed. Record the repayment again instead.

## Limitations

- **It is a record, not a payment system.** No money moves, and nothing is checked against a bank.
- **Entries are dated when they were recorded**, not when the money arrived. There is no field for the
  bank's date or reference.
- **The same transfer can still be entered twice on purpose.** The app refuses a form opened before a
  colleague's entry and asks the user to check. If they then enter it again, it is accepted, because
  two equal repayments can both be real. The correction is a reversal.
- **One person can record or reverse without a second approval.** Every entry names them.
- **Estimated profit isn't an accounting figure.** It assumes all the goods sell at one price, and leaves out tax and
  the cost of finance. It never changes exposure or a repayment.
- **Principal only, in naira.** Interest, fees and other currencies are not modelled.
- **A transaction's capital and parties are fixed once a report is published or a repayment recorded.**
  Before that, Prudent can correct them. After it, a mistake means a new transaction.
- **Successful repayments and reversals have been tested offline only**, against the project's real
  SQL, and with simultaneous requests on a real PostgreSQL. On the live project only refusals and
  reads are tested, so that no permanent test records are left there. Recommendations are the same.
