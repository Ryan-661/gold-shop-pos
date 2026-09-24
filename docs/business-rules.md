# Business rules — draft awaiting shop confirmation

**TBD means blocked for real calculations.** Example figures in a planning discussion are illustrative, not a tariff, conversion standard, or contract term. The shop owner should supply signed-off worked examples for each case, including exact expected receipt amounts.

The unresolved decisions are tracked in `open-questions.md`. The current TypeScript models and exact rational helpers do not approve a conversion, price, charge, payment allocation, or rounding rule. A fractional MMK intermediate must remain exact until a signed-off rule says how to settle it.

## Exact units and rounding

- Support display/input in kyattha (thar), pae, yway and grams. **TBD:** conversion fractions and local trade standard. Store a canonical exact weight (e.g., integer subunits at agreed precision), original entered unit/value, scale precision, and conversion rule version. Never store an approximate `17.xxxxx` as an approved conversion.
- Keep gross item weight, stone/other material weight, net gold weight, and measured precision separately. Net gold weight = gross minus agreed non-gold weight, subject to validation and the shop's method. **TBD:** treatment of stones, solder, impurities and deductions.
- Purity is independent from physical weight. **TBD:** grades, assay/percentage meaning, and whether pricing uses a pure-gold equivalent. Preserve entered grade and approved valuation method.
- Use integer MMK amounts and exact intermediate calculations. **TBD:** rounding stage and direction per operation, minimum unit, fractional rates and allowable discounts.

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
- **TBD:** maximum loan-to-value, minimum/maximum loan, charge basis and periods, compounding if any, due-day handling, late/grace rules, extensions, early redemption, partial payments, fee allocation, default notices, forfeiture/disposal and legal ticket text. Never code a made-up “monthly 3%” or similar placeholder into checkout.
- Loan disbursement is an outgoing payment. Payments may reduce principal or satisfy charges only by the approved allocation order. Outstanding principal, accrued/posted charges, and cash received must be distinct in reports.
- Extension appends an event with old/new due dates, charges paid, approving manager, time and reason; never overwrites its history.
- Redemption requires the exact due amount from the approved policy, successful payment and an authorized custody release. Record who physically released the item, to whom, when, and from which storage bag/vault.
- An overdue label may be calculated from due date and shop local date, but default/forfeiture must be a separately authorized process governed by confirmed policy and law.

## Examples to request from the owner

Provide at least one full worked example each for sale, buyback with stones, exchange with customer payment, exchange with shop payout, pawn issue, partial payment, on-time redemption, late redemption, and extension. Include rate, weights/units, purity, charges, rounding, dates and expected amounts.
