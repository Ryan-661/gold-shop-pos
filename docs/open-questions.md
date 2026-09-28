# Open decisions before live transactions

This file tracks missing shop rules. Nothing here is an approved policy. The owner should approve exact written rules and worked examples; legal questions require qualified local advice. Until then, the UI has no checkout, pawn, payment, approval, or database write actions.

## Gold measurements and valuation

- What exact trade standard and fractions convert kyattha, pae, yway, and grams? What is the canonical stored unit and precision? How are scale readings captured and rounded?
- How are stones, solder, other materials, and impurities measured or deducted? Which weight is printed and used for each valuation?
- Which inventory status transitions are allowed for reserved, damaged, repair, goldsmith, scrap and transfer items, and which require manager approval? How are count differences corrected?
- Which purity grades and assay methods are used? Does a grade represent a percentage, and does valuation use a pure-gold equivalent?
- What are the buy/sell rate unit, validity, source, approval, and override rules by branch and purity?
- What are the sale, buyback, and exchange formulas; making and stone charges; deductions; discounts; offset rules; and rounding stage, direction, and unit? Supply expected totals for each worked example in `business-rules.md`.

## Pawn and settlement

- What are loan-to-value and principal limits? What charges apply, over which periods, with what compounding, day-count, grace, and late rules?
- What is the exact allocation order for partial payments? How are extensions, early or late redemption, default, forfeiture, and collateral disposal approved and recorded?
- Which staff member or manager must approve custody release, and what proof of recipient identity is required?
- Should “partially paid” and “extended” be reporting labels only? `features.md` treats them as history while the development request calls them status concepts. The current model follows the documented lifecycle status plus append-only payment/extension events. Confirm before implementing a state machine.
- What are the legal ticket wording, required identity fields, retention, notice, and disposal rules? Obtain local legal review before live use.
- For goldsmith and repair work, how are sent/returned weight differences, making fees, deposits, cancellations and final settlement handled? No weight-loss or repair charge formula is implemented.

## Operations and deployment

- Which payment methods and split payments are allowed? What are the refund, reversal, cash-count, and exception approval rules?
- Which barcode/QR formats and uniqueness scopes should identify shop items, pawn bags and repairs? What information may a code expose?
- Which expense categories and approval requirements should be configured? How are cashier expected cash and discrepancies calculated and approved?
- What is the final action-by-role permission matrix, branch scope, approval threshold, and separation-of-duties rule? Until confirmed, no sensitive action is enabled.
- How are branch-specific receipt and pawn numbers allocated offline without reuse, including after restore?
- What is the shop's default language, receipt language policy, Burmese/Western digit convention, unit spelling, number separators, and native-speaker-approved Burmese wording?
- What are the branch time zone and business-day cutoff, shop/branch identity, storage codes, printer/scanner models, backup destination, key custodian, and restore owner?
- Which Myanmar business, pawn, tax, customer identity, receipt, and data-retention obligations apply? Confirm with a qualified local adviser.
- Before additional write-capable devices are added, who owns each branch's data while offline, how do devices learn revocations, and how are conflicts resolved without last-write-wins?

# Decision Status

Some pawn rules have now been confirmed in `docs/shop-rules.md`.

Confirmed/provisional development rules include:

- configurable pawn policies
- current default interest of 2% per month
- simple interest
- standard six-month pawn period
- six-month extension
- fixed-cycle extension from the previous contractual due date
- partial payments allowed
- accrued interest paid before principal
- excess payment reduces outstanding principal
- future interest calculated from reduced principal
- append-only payment history
- append-only extension history
- historical policy snapshots
- support for approved custom pawn terms

Refer to `docs/shop-rules.md` as the current owner-approved operational
source for these rules.

Remaining questions in this file must not be guessed.