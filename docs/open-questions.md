# Open decisions before live transactions

This file tracks missing shop rules. Nothing here is an approved policy. The owner should approve exact written rules and worked examples; legal questions require qualified local advice. Until then, the UI has no checkout, pawn, payment, approval, or database write actions.

## Gold measurements and valuation

- The exact Kyattha/Pae/Yway/ခြမ်း/gram factors are now confirmed in `shop-rules.md` and implemented as `MY-GOLD-16.329325-V1`. What are the actual scale resolution and permitted input/display precision? What exact gram storage representation/precision should the first database use? No database scale is selected by the conversion engine.
- How should fractional Yway from arbitrary gram readings be displayed or entered? May a screen show a fractional remainder, and when should four Yway be shown as one ခြမ်း? What are the rounding stage, direction and increment if rounding is ever required? The engine retains the exact remainder and never discards it.
- How are stones, solder, other materials, and impurities measured or deducted? Which weight is printed and used for each valuation?
- Which inventory status transitions are allowed for reserved, damaged, repair, goldsmith, scrap and transfer items, and which require manager approval? How are count differences corrected?
- The seven nominal purity grades and their exact fractions, percentage and karat equivalents are confirmed. Which assay methods, sampling/evidence and tolerances are accepted? When should actual assay rather than nominal purity drive sale, buyback or pawn valuation, and is a pure-gold-equivalent weight used? A nominal 16-Pae grade does not certify a measured 100% assay.
- The normal base rate is confirmed as nominal 16 Pae per one Kyattha under the 16.329325 g standard, with separate buy/sell amounts. Which sources, effective-time validity/expiry, intraday updates, stale/offline-rate behavior and backdating rules apply by branch? How should the current valid rate be selected and any alternate rate basis approved?
- Which of derived, manual purity-specific, or derived-with-approved-override pricing is used for each grade, branch and business flow (sale, buyback, pawn valuation)? Proportional derivation is available but is not selected automatically. How are manual quotes entered, reviewed and retired, and are any buy/sell spread constraints required?
- Who may create/change rates or pricing policies, and who approves overrides? What limits, separation of duties, reason/evidence and audit rules apply? Override previews retain scoped evidence but cannot verify authorization yet.
- How should percentage/karat displays and fractional MMK derived rates be rounded, if at all? At what stage and unit are rates versus final amounts rounded? Current calculations retain exact fractions; no transaction may inherit an implicit rounding policy.
- The additive jewelry weight components and reference-rate workshop conversion are confirmed below. What are the remaining customer MMK sale, buyback and exchange formulas; stone/other charges; deductions; discounts; offsets; and rounding? Supply full worked examples without counting a making equivalent twice.

## Jewelry pricing and workshop settlement

- Confirmed: physical + item-specific workshop making equivalent + item-specific profit equivalent = selling equivalent. These pricing additions never increase physical inventory. Which staff can set/change each item's equivalents, what approval limits apply, and should future design templates offer suggestions? No fixed design values or global making fee are implemented.
- Lower-purity customer sell-rate selection remains OPEN: which explicit derived/manual/override policy applies per grade and branch? How should assay results affect the chosen rate? The new purpose-specific model accepts the applicable quote; no 15/16 or other derivation is forced into live pricing.
- Confirmed: workshop making equivalent converts to MMK using the REFERENCE rate applicable on the settlement day, independently of SHOP_SELL and SHOP_BUY. What is the approved reference source/purity, rate selection rule for multiple intraday quotes, expiry, offline/stale handling, backdating and local business-day cutoff? The calculator accepts an explicitly selected snapshot and checks branch and not-yet-effective timestamps; it does not select or certify the applicable daily quote.
- At what stage, increment and direction should fractional equivalent weights, quoted rates and final workshop MMK amounts be rounded, if ever? Current calculations retain exact fractions. Permitted input/scale precision is still OPEN; an exact calculation is not a payment instruction.
- How are multiple items/jobs, partial settlements, deposits, adjustments, cancellations, payable balances and corrections handled? Which payment methods, approvals and audit evidence are required? A future completed settlement must retain calculated versus actual paid MMK, method and verified approval where required. This slice only creates immutable calculation evidence; it does not record a payable or payment.

## Pawn and settlement

- What are loan-to-value and minimum/maximum principal limits? Which additional fees apply? Simple monthly interest is confirmed for development; partial-month/day-count, grace, late-interest and fee-allocation rules remain OPEN.
- How are applicable months determined for early payments/redemption and mid-period principal reductions? When does a reduction take effect for a partial month? The engine accepts explicit whole-month counts only and does not derive them from timestamps.
- At what stage, direction and minimum unit is fractional MMK rounded? Exact interest is preserved, but payment allocation is blocked if accrued interest is fractional. What happens when cash received exceeds principal plus interest (change/refund/credit)?
- What is the month-end extension rule, including 31st-to-shorter-month and February-end/leap-year cases? These dates are rejected until confirmed; the 23 March → 23 September example is implemented.
- Which policy/rate applies to a new extension period: the previous contract policy or the current policy? How do effective dates interact with delayed payments and backdated fixed-cycle periods? Each period must retain an explicitly selected snapshot.
- Which staff/manager approvals and custom-term permissions apply to extensions, early/late redemption, default, forfeiture and collateral disposal? Interest-first allocation and fixed-cycle dates are confirmed; these permissions and exceptional cases remain OPEN.
- Which staff member or manager must approve custody release, what proof of recipient identity is required, and what happens if the original pawn ticket is lost?
- `shop-rules.md` provisionally recommends lifecycle status plus append-only payment/extension events. Confirm the final status transition rules before enabling a pawn state machine.
- What are the legal ticket wording, required identity fields, retention, notice, and disposal rules? Obtain local legal review before live use.
- For goldsmith and repair work, how are sent/returned physical weight differences and repair charges handled? The confirmed making-equivalent/reference-rate calculation above does not define physical losses or a repair tariff.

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

The shop gold-weight standard, nominal purity grades, normal rate basis and some pawn rules have now been confirmed in `docs/shop-rules.md`.

Confirmed weight conversions: 1 Kyattha = 16 Pae = 128 Yway = 16.329325 grams, and 1 ခြမ်း = 0.5 Pae = 4 Yway. The conversion tests cover exact factors, normalization, round trips, large values, invalid inputs and historical snapshots. Scale precision, display/rounding and valuation questions above remain unresolved.

Confirmed purity/rate foundations: seven configurable nominal grades, separate actual assays, exact percentage/karat conversions, paired base buy/sell rates per one Kyattha of nominal 16-Pae gold, immutable rate/purity/weight snapshots, and optional exact proportional derivation. Explicit derived/manual/override policy previews are implemented. No operational pricing policy, approval authority or final transaction formula is inferred from this code.

Confirmed jewelry/workshop foundations: independent REFERENCE/SHOP_SELL/SHOP_BUY snapshots, separately typed physical and pricing-equivalent weights, exact additive item breakdowns and REFERENCE-rate workshop calculations. Tests cover the 11 + 3 + 1 = 15 Yway example, physical inventory staying 11, zero/negative/fractional/large values, type and standard mismatches, and immutable history. The remaining decisions above still block live customer pricing and workshop payments.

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

The policy/calculation engine and in-memory append-only payment/extension helpers now implement that confirmed subset. No real pawn/payment operation is enabled. This code does not resolve the remaining rounding, date-count, month-end, approval, late/default, release or legal questions above.
