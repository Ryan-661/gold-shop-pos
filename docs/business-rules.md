# Business rules — confirmed development rules and open decisions

**TBD means blocked for real calculations.** `shop-rules.md` is the authoritative owner document. Its confirmed development pawn rules and provisional configurable defaults supersede this document's earlier blanket pawn TBD statements. Other planning figures do not approve a tariff, conversion standard, or contract term.

The unresolved decisions are tracked in `open-questions.md`. The pawn engine implements only the confirmed subset below; gold conversion/pricing, additional charges and rounding remain open. A fractional MMK intermediate stays exact, and settlement is blocked until a signed-off rounding rule exists.

## Exact units and rounding

- Support display/input in kyattha (thar), pae, yway and grams. **TBD:** conversion fractions and local trade standard. Store a canonical exact weight (e.g., integer subunits at agreed precision), original entered unit/value, scale precision, and conversion rule version. Never store an approximate `17.xxxxx` as an approved conversion.
- Keep gross item weight, stone/other material weight, net gold weight, and measured precision separately. Net gold weight = gross minus agreed non-gold weight, subject to validation and the shop's method. **TBD:** treatment of stones, solder, impurities and deductions.
- Purity is independent from physical weight. **TBD:** grades, assay/percentage meaning, and whether pricing uses a pure-gold equivalent. Preserve entered grade and approved valuation method.
- Use integer MMK amounts and exact intermediate calculations. Pawn monthly rates are exact fractions (2% = 1/50; 2.5% = 1/40). **TBD:** rounding stage and direction per operation, minimum settlement unit and allowable discounts.

## Rates and pricing

- Keep a versioned rate quote with buy/sell direction, unit basis, purity applicability, amount, effective time, branch, source, creator, and approver where required.
- Every completed sale, buyback, exchange leg and pawn valuation stores its used rate ID plus the exact quoted numbers, units, formula/rule version, calculation inputs, and final breakdown. Editing a current rate never changes historical records.
- Sale conceptual breakdown: gold value + making + stone value + other charges − discounts. **TBD:** gold value formula and each charge/discount rule.
- Buyback conceptual breakdown: evaluated customer-gold value − approved deductions. **TBD:** purity adjustment, weight deductions, rates and payout rounding.
- Exchange consists of linked sale and buyback legs; customer settlement = sale total − buyback payout. A negative result means the shop pays the customer. **TBD:** which fees may be offset and applicable receipt/return rules.

## Ownership and inventory

- Shop-owned stock and pawned customer-owned collateral must have separate ownership types and separate movements/totals. Physical gold on site can be reported as both totals plus other entrusted items, without counting pawn as business stock.
- Completed sale, buyback, exchange, pawn issue, redemption and return are atomic with corresponding money and item movements. Do not hard-delete or quietly edit completed entries; use linked reversal/correction entries.
- Record source, destination, staff member, weight, purity, time, branch and location for each movement. Reconciled physical stock differences require review.

## Pawn contract and settlement

- Store contract/ticket number, customer and identity verification reference where necessary; item description and photos; measured weights and purity; original rate and value snapshot; principal disbursed; charge policy/version; start and due dates; storage location; custody history; payments and approvals.
- **Confirmed for development:** configurable simple monthly interest; interest first, then principal; future interest uses the reduced principal; fixed-cycle extensions use the previous contractual due date. The provisional defaults are 2% per month, a six-month term and a six-month extension. Values are configuration data, not constants in calculation functions.
- **TBD:** maximum loan-to-value, minimum/maximum loan, additional fees, partial-month/day-count and early-redemption rules, rounding, month-end handling, late/grace rules, custom-term approval, default notices, forfeiture/disposal and legal ticket text. No unconfirmed rule is supplied by the engine.
- Loan disbursement is an outgoing payment. Payments may reduce principal or satisfy charges only by the approved allocation order. Outstanding principal, accrued/posted charges, and cash received must be distinct in reports.
- Extension appends an event with old/new due dates, charges paid, approving manager, time and reason; never overwrites its history.
- Redemption requires the exact due amount from the approved policy, successful payment and an authorized custody release. Record who physically released the item, to whom, when, and from which storage bag/vault.
- An overdue label may be calculated from due date and shop local date, but default/forfeiture must be a separately authorized process governed by confirmed policy and law.

### Implemented calculation subset

- Simple interest = outstanding principal × snapshot monthly rate × explicitly supplied applicable whole months. BigInt and exact rational helpers retain fractions without floating-point money arithmetic. Accrued interest adds unpaid interest without compounding it. Future interest is a forecast using the supplied remaining principal and snapshot.
- A payment satisfies accrued interest first; its remainder reduces principal. Payments greater than principal plus accrued interest are rejected pending an overpayment/refund rule. Fractional accrued MMK blocks payment allocation instead of silently rounding. Zero payments and negative values are rejected; zero principal has zero future interest.
- `PawnPolicySnapshot` copies the exact terms, policy identity/version, effective date, capture evidence and optional custom-term reason/approval. Original contract principal, due date and snapshot are immutable facts. Each extension records its explicitly supplied new-period snapshot. Selecting the old or current policy for renewal remains a service/owner decision; current defaults are never read during historical calculation.
- The in-memory ledger uses cumulative applicable whole months within each contractual period. Only the increase since the last payment accrues new interest, using the then-outstanding principal. Unpaid interest carries forward separately. It does not infer elapsed months from dates, apply day-count rules, or accrue beyond the agreed term. Supplying a month count is not authorization for early/late settlement.
- Extension requires the current period's interest to have been evaluated and paid, a linked payment from that period, outstanding principal, a reason and an approval reference. It appends old/new dates from the previous contractual due date and starts a new accrual period using the selected extension length. The reference is not verified authorization; no live extension command exists.
- Due-date arithmetic rejects a source date that is a month end, or a target month lacking the contractual day. It never clamps or rolls such dates. The owner must confirm that rule before these cases can proceed.
- Payment/extension events include pawn ID, append sequence, staff/branch/device/time, allocation inputs/outputs, policy snapshots, method lines and relevant notes/approval references. Pure append functions return new frozen histories. Replay checks allocation and date-chain consistency. Durable append-only enforcement, trusted input parsing, authorization and audit commits still require the future storage/service layer.

### Owner examples implemented in tests

| Case                                                                           | Expected result                                                                   |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 4,000,000 MMK × 2% × 6 months                                                  | 480,000 MMK interest; principal plus interest 4,480,000 MMK, excluding other fees |
| Pay 1,000,000 MMK against 480,000 interest and 4,000,000 principal             | 480,000 interest paid; 520,000 principal paid; 3,480,000 principal remaining      |
| Future one-month interest on 3,480,000 MMK at 2%                               | 69,600 MMK                                                                        |
| Contract due 23 March 2027, period interest paid 28 March, six-month extension | New due date 23 September 2027                                                    |

## Examples to request from the owner

The pawn examples above are approved for development. Still provide full worked examples for sale, buyback with stones, both exchange settlement directions, pawn issue/valuation, partial-month payments, rounding, early/late redemption, month-end extensions and any additional fees. Include weights/units, purity, dates and expected receipt amounts.
