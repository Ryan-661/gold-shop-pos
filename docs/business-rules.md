# Business rules — confirmed development rules and open decisions

**TBD/OPEN means the affected rule is blocked for live use.** `shop-rules.md` is the primary source for confirmed real-shop rules. This document distinguishes those rules from implemented calculation contracts, PROVISIONAL proposals and remaining decisions. Earlier blanket TBD or provisional labels are superseded only where the owner has explicitly confirmed the rule; other planning figures do not approve a tariff or contract term.

The unresolved decisions are tracked in `open-questions.md`. The existing engines implement the subsets identified below. Commercial rate entry is confirmed as independent by purity and purpose; automatic 16-to-15 commercial derivation is prohibited. Reusable proportional previews are not the shop's commercial pricing policy. The jewelry gold-based component is confirmed; final checkout charges, discounts, rounding and live workflows remain OPEN or unimplemented. Fractional weight remainders and MMK intermediates stay exact until a signed-off settlement rule exists.

## Exact units and rounding

- **Runtime constructor boundary:** `exactRational` (both arguments), `exactDecimal`, `mmkFromDecimal` and delegating `mmkDecimal` require primitive strings before the existing regex validation or conversion. Non-string values are rejected with the existing constructor error codes, without invoking object conversion hooks/getters. The directly related `mmkToDecimal` and `signedMmkToDecimal` serializers require primitive bigint before creating branded MMK strings; wrong runtime types fail with `invalid_mmk_value` and `invalid_signed_mmk_value`, respectively. Before these guards, they could serialize already-rounded numbers, NaN/Infinity or object-produced text as MMK. Valid strings, existing syntax/sign rules, fraction reduction, exact arithmetic and valid bigint behavior are preserved. An already-rounded JavaScript number cannot establish an exact amount; pass the original exact string to a string constructor. This is technical input validation, not a new formula, precision or rounding policy; financial writes remain disabled.
- **Confirmed:** 1 Kyattha = 16 Pae = 128 Yway = 16.329325 grams; 1 Pae = 8 Yway; 1 ခြမ်း = 0.5 Pae = 4 Yway. `MY-GOLD-16.329325-V1` (version `1`) is defined once in `src/core/gold/weightStandard.ts`. Pae/Yway/half-Pae gram factors are derived exactly. Preserve original entered unit/value and available scale precision separately from conversion results.
- **Confirmed display-only:** the shop gram scale displays steps of 0.001 g. Optional preview physical grams use nearest 0.001 g, exact halves up, with an `≈` prefix and complete exact details. Use physical net gold and its captured standard, excluding all pricing equivalents. The ON-by-default device preference changes presentation only. 11 Yway → exactly 1.4033013671875 g → ≈ 1.403 g; 20 Kyattha → exactly 326.5865 g → ≈ 326.587 g. No stored/input/rate/MMK/snapshot rounding follows from this rule. See `shop-rules.md` for the confirmed examples and limits.
- Keep gross item weight, stone/other material weight, net gold weight and measured precision separately. **CONFIRMED:** physical/net gold excludes stones and non-gold materials. **OPEN:** the detailed measurement/deduction method for stones, solder, impurities and other materials. Pricing-equivalent weights never increase physical net gold.
- Purity is independent from physical weight. The seven nominal grades and their mathematical fractions are confirmed below. An actual assay is a separate measured observation. **TBD:** assay procedures, when an assay replaces nominal purity for valuation, and whether a transaction uses a pure-gold equivalent. No measured assay is inferred from the nominal grade.
- Use integer MMK amounts and exact intermediate calculations. Pawn monthly rates are exact fractions (2% = 1/50; 2.5% = 1/40). **TBD:** rounding stage and direction per operation, minimum settlement unit and allowable discounts.

### Exact weight conversion contract

- `src/core/gold/weightConversion.ts` uses BigInt and serializable exact fractions, with no floating-point canonical arithmetic. The unit code `half_pae` means ခြမ်း; it adds no UI or display convention.
- Mixed traditional components are nonnegative integer strings. Pae/Yway/half-Pae overflow is normalized, including 16 Pae → 1 Kyattha and 8 Yway → 1 Pae. Decimal component strings are rejected by this whole-count API; scalar conversion accepts exact decimals/fractions such as 0.5 Pae. This API distinction does not approve a scale precision or a fractional input UI.
- Conversion back from grams returns whole Kyattha/Pae/Yway plus an explicit rational `remainderYway` in [0, 1). This is exact decomposition, not rounding. `traditionalBreakdownToGrams` recombines every component and the remainder using the captured standard. For example, 1 gram is 7 whole Yway plus 547789/653173 Yway; silently discarding that remainder loses weight.
- New measurement conversion snapshots copy the original input, exact output, output unit and full standard ID/version/factors. Traditional breakdowns also carry the full standard. Existing generic converted records are not backfilled or assigned an assumed standard. No completed transaction calculation or migration is changed.
- Exact grams remain the recommended storage direction from `shop-rules.md`; this engine retains rational values without choosing a database decimal scale. Only the scale's 0.001 g displayed step and the optional preview physical-grams presentation above are confirmed. **OPEN:** scale capture, permitted input/storage precision, fractional-Yway presentation, other displays, business rounding stage/direction/unit and deduction rules. Neither pricing nor valuation follows merely from a converted physical weight.

## Rates and pricing

- **CONFIRMED normal market basis:** nominal 16 Pae per one Kyattha under `MY-GOLD-16.329325-V1` (16.329325 grams). This does not set the jewelry purity default or another purity's commercial price. The shop primarily uses 15-Pae jewelry with a configurable 15-Pae default; 16 Pae is actively supported.
- **CONFIRMED rate matrix:** independently entered commercial quotes are identified by purity plus purpose (`REFERENCE`, `SHOP_SELL`, `SHOP_BUY`). Each quote retains its own exact MMK-per-Kyattha amount, rate identity/version, purity/weight-standard snapshots, effective/created timestamps, branch, source, creator and approver where required. Do not automatically derive 15-Pae commercial rates as 15/16 of 16-Pae rates. No live rate amount is supplied as an application default.
- **CONFIRMED publication/rate day:** only the owner may publish official shop rates. Newly published SHOP_BUY and SHOP_SELL rates take effect immediately upon successful publication. Explicit owner confirmation remains required each business day, defined for this policy by the Asia/Yangon calendar date with a midnight boundary, independent of the laptop timezone. Confirmation occurs whenever the owner opens (7 AM or 8 AM are both valid examples); unchanged amounts can be explicitly reconfirmed without retyping. Prior-day rates stay historical and do not automatically become current. Completed snapshots remain unchanged. Future scheduling is deferred from this scope; backdating remains OPEN and unavailable. This resolves neither REFERENCE activation/validity/source selection nor pawn calendars/workshop cutoffs. Draft authority, UI refresh, approval scope/expiry/revocation, withdrawal, other exceptions and clock/recovery safeguards remain OPEN. See [the focused specification](gold-rate-management.md); no operational publication or daily-validity mechanism exists yet.
- **ENGINEERING PROPOSAL, not implementation:** define successful publication as an authorized trusted atomic action binding the exact immutable revision, explicit owner current-day confirmation, publication/audit evidence and current-revision reference. Use one authoritative successful-publication order for the existing single-write-workstation scope, expected-current-revision checks and payload-bound retry identity, rather than sorting caller timestamps. Daily reconfirmation appends evidence for the unchanged current revision without reactivating a superseded quote; snapshot capture is a separate action. A retained reference at midnight cannot establish daily validity or justify historical fallback. These proposals select no database schema, permission keys, clock-trust mechanism or multi-device protocol.
- Every completed sale, buyback, exchange leg and pawn valuation stores its used rate ID plus the exact quoted numbers, units, formula/rule version, calculation inputs, and final breakdown. Editing a current rate never changes historical records.
- **CONFIRMED intraday basis:** unfinished selling and customer-gold buying transactions use the new applicable rate after a change unless the owner approves using the earlier quoted rate. Immediate activation upon successful SHOP_BUY/SHOP_SELL publication is confirmed; its current-revision mechanics are proposed above. This changes neither the jewelry gold-based formula nor final charges, buying deductions/payout formulas or rounding. Daily confirmation remains required; completed snapshots do not change. Approval scope/expiry/revocation, UI refresh details and cross-midnight exceptions remain OPEN. No trusted approval or operational earlier-rate exception is implemented.
- **Implemented pure condition only:** `src/core/gold/shopRateDay.ts` derives the Asia/Yangon date from an explicit UTC instant and checks one supplied SHOP_BUY/SHOP_SELL revision against copied synthetic confirmation evidence. It validates timestamp calendars/types, confirmation date/time and the full normalized exact quote content, including purity and standard factors. The returned `date_and_quote_binding_only` result is not official/current-rate status or posting authority. REFERENCE is rejected. It reads no ambient clock, selects no revision and evaluates no approval or effective-time applicability. See [the API and limits](gold-rate-management.md#implemented-daily-condition-helper).
- **Implemented disconnected reference binding only:** `resolveCurrentShopRate` in `src/core/gold/shopRateCurrent.ts` binds one supplied synthetic reference to its exact publication, requested branch/purity-definition/purpose slot and explicit publication-linked confirmation. It rejects future publication, pre-publication/future confirmation and invalid daily evidence using `checkShopRateDay`, with exact fractional-second comparison and copied immutable results. It scans no history and returns only `current_reference_and_day_binding_only`, not proof that the reference is actually current, official, authorized or usable for posting. Publication time is separate from quote effective/created and snapshot-capture metadata; their relative chronology/applicability is not established. No existing effective-time semantics, publication/order/retry/approval service or financial rule is changed. See [the API and remaining limits](gold-rate-management.md#implemented-current-reference-binding-helper).
- **CONFIRMED jewelry component:** selling-equivalent weight uses the item's independently entered SHOP_SELL quote, as detailed below. **OPEN:** stone/other charges, additional fees, discounts, rounding and the complete checkout/payment rules. The earlier generic sale breakdown is superseded as an active formula; do not count a making equivalent again as a separate making fee.
- Buyback conceptual breakdown: evaluated customer-gold value − approved deductions. **TBD:** purity adjustment, weight deductions, rates and payout rounding.
- Exchange consists of linked sale and buyback legs; customer settlement = sale total − buyback payout. A negative result means the shop pays the customer. **TBD:** which fees may be offset and applicable receipt/return rules.

### Nominal purity and exact displays

The configured grades are 16 Pae = 128/128, 15 Pae 2 Yway = 122/128, 15 Pae = 120/128, 14 Pae 2 Yway = 114/128, 14 Pae = 112/128, 13 Pae = 104/128 and 12 Pae = 96/128. Defaults live in `src/config/purity-grades.json`; arbitrary validated grades can be configured without changing UI logic. Fractions are reduced exactly for calculations while nominal Pae/Yway is retained. The grade has English/Burmese names, a definition version, active state, sort order and timestamps. Burmese names are configuration data and still need native-speaker review before live display.

The separate purity scale `MY-PURITY-16-PAE-V1` defines 16 Pae × 8 purity Yway as full nominal purity. Percentage = fraction × 100; karat equivalent = fraction × 24. These are mathematical displays, not assay certificates or pricing rules. Conversions work in both directions; arbitrary fractions preserve any fractional purity-Yway remainder. Exact terminating decimals are displayed without rounding; otherwise the numeric display remains a fraction. Display precision/rounding is still OPEN. Physical weight conversions do not define this purity scale.

`PurityObservation.actualAssay` stores its measured fraction, method/sample reference and staff/branch/device/time separately. Creating an assay never changes a grade or its nominal fraction. Grade snapshots independently copy names, nominal terms and definition version.

### Explicit purity-rate policy previews

**Historical implementation context:** these generic preview capabilities predate the confirmed independent commercial-rate policy. The former suggestion that operational 15-Pae pricing still requires a choice between derived/manual/override methods is **SUPERSEDED**. The functions and tests remain calculation tools; their existence does not authorize deriving shop commercial quotes from purity fractions.

- **Derived:** `derived rate = full-purity base rate × exact nominal purity fraction`. The calculation retains fractional MMK and the quoted weight basis. Both buy and sell directions are supported.
- **Manual:** use an explicitly entered, matching purity-specific quote. It can differ from proportional derivation; it is not derived again or silently replaced by a base-rate calculation.
- **Derived with approved override:** retain the derived amount, supplied override amount, reason, and scoped approval evidence (source rate/version, grade/version, direction, amount, approver, branch/device/time). The current pure preview marks approval verification as required. A caller-provided reference does not authorize a real override.

Every preview requires an explicit policy ID/version/method and retains independent rate, purity and weight snapshots. The confirmed commercial method is independent entry by purity/purpose; operational integration of that rule is not claimed by these previews. No current-rate picker, live approval service, final valuation/checkout calculator or SQLite write exists. Owner-only publication, daily confirmation and the new default intraday basis above are confirmed but not enforced operationally; the standalone helper checks only supplied date/binding evidence. Source/REFERENCE validity, revision selection, approval scope/expiry/revocation, stale/offline safeguards, assay applicability, draft/withdrawal/other-exception authority, rounding, fees and discounts still require decisions. Snapshot validation does not replace trusted authorization or an atomic audit commit.

### Explicit rate purposes

`REFERENCE`, `SHOP_SELL` and `SHOP_BUY` are separate rate purposes and are never assumed equal. Each purpose-specific record/snapshot retains its rate ID/version/type, full nominal purity snapshot, weight-standard ID/version/factors, exact MMK per one Kyattha, effective/created/captured UTC times, branch, source, creator and optional approver/note. These records coexist with the earlier paired daily/base model. **SUPERSEDED as a universal requirement:** every quote need not carry both buy and sell amounts. A paired record/view groups independent SHOP_BUY and SHOP_SELL amounts for one purity; it does not determine a REFERENCE quote or another purity's price. Existing records and completed transactions are not migrated by this documentation reconciliation.

The supplied quote determines the amount and purity. Independent 15-Pae/16-Pae commercial entry and use of the item's SHOP_SELL rate for jewelry are **CONFIRMED**. A 15-Pae quote must not be automatically replaced by a 15/16 derivation. The earlier blanket OPEN status for this commercial-rate choice is **SUPERSEDED**. Remaining quote validity, permissions and final checkout questions are tracked separately.

### Jewelry equivalent-weight components

Confirmed from `shop-rules.md`:

```text
sellingEquivalentYway = physicalNetGoldYway
                      + workshopMakingEquivalentYway
                      + shopProfitEquivalentYway
```

Physical net gold excludes stones and non-gold materials. Physical net, workshop making equivalent, shop profit equivalent and selling equivalent have distinct domain roles. The latter three are pricing components, never physical measurements or additional stock. Workshop/profit equivalents may vary by item/design and are explicitly supplied per item; no flat global making charge or fixed design/profit value is introduced. The existing calculator accepts nonnegative exact fractions using matching captured weight standards. Allowing fractional calculation inputs does not approve scale/input precision.

The owner's ring example is 1 Pae 3 Yway = 11 physical Yway, plus 3 workshop Yway equivalent and 1 profit Yway equivalent = 15 selling-equivalent Yway = 1 Pae 7 Yway. Physical inventory remains 11 Yway. A frozen item breakdown retains all four components, item ID and formula version `JEWELRY-EQUIVALENT-SUM-V1`. The inventory extraction boundary accepts only the physical role; inventory/collateral validators also reject pricing-tagged values passed into measurement fields. No inventory write occurs.

### Customer gold-based component

**CONFIRMED business rule:**

```text
customerGoldBasedPriceMMK = itemPurityShopSellRatePerKyattha
                         × sellingEquivalentYway / 128
```

For the 15-Pae ring with 15 selling-equivalent Yway, use the independently entered 15-Pae SHOP_SELL rate. This component includes the workshop/profit equivalents in the selling weight; it does not approve final stone/other charges, discounts, rounding or payment rules. The pure `rateMatrix.ts` and `jewelrySalePricing.ts` modules select an explicitly supplied matching quote and calculate this exact component with immutable snapshots. They do not choose the current valid quote or implement checkout.

### Workshop settlement calculation

The making equivalent is settled in MMK using the **REFERENCE** rate applicable on the settlement day:

```text
workshopSettlementMMK = referenceMmkPerKyattha × workshopMakingEquivalentYway / 128
```

The implementation converts the making equivalent to Kyattha through the existing weight engine, deriving the divisor from the captured standard. For a fictional reference quote of 8,000,000 MMK/Kyattha, 3 Yway equivalent gives exactly 187,500 MMK. Zero making equivalent gives zero. A fractional result stays an exact MMK fraction; no paid amount or rounding is invented.

The caller supplies the applicable reference snapshot and intended settlement timestamp/local business date/time zone. The pure calculation rejects a buy/sell rate, another branch, a rate not yet effective, a negative equivalent or a mismatched standard. It cannot determine intraday selection, expiry, stale-rate validity or business-day cutoffs. Snapshot evidence includes calculation ID, workshop, job and item IDs, making equivalent, reference snapshot, exact output, formula version `WORKSHOP-REFERENCE-YWAY-V1`, actor/branch/device/date/time and optional note. All nested inputs are independently copied and frozen, so changing current rates cannot change an old calculation.

This is calculation evidence, not a completed settlement or accounts-payable record. Actual amount paid, payment method, verified approval, corrections and an atomic payment/audit commit belong to the future authorized settlement workflow. No payment, checkout, buyback, exchange, printing, SQLite or inventory operation is enabled.

**PROVISIONAL — reference-rate purity:** the current expectation is that a 15-Pae job uses the 15-Pae REFERENCE rate and a 16-Pae job uses the 16-Pae REFERENCE rate. Keep the selection configurable per job where necessary and preserve the selected purity in the snapshot. This is not a permanently confirmed matching requirement or a fixed global purity. Final confirmation and exception/approval rules remain OPEN; existing calculation snapshots do not establish that a matching policy is enforced.

## Ownership and inventory

- Shop-owned stock and pawned customer-owned collateral must have separate ownership types and separate movements/totals. Physical gold on site can be reported as both totals plus other entrusted items, without counting pawn as business stock.
- Completed sale, buyback, exchange, pawn issue, redemption and return are atomic with corresponding money and item movements. Do not hard-delete or quietly edit completed entries; use linked reversal/correction entries.
- Record source, destination, staff member, weight, purity, time, branch and location for each movement. Reconciled physical stock differences require review.

## Pawn contract and settlement

- Store contract/ticket number, customer and identity verification reference where necessary; item description and photos; measured weights and purity; original rate and value snapshot; principal disbursed; charge policy/version; start and due dates; storage location; custody history; payments and approvals.
- **CONFIRMED:** configurable default interest of 2% per month, simple interest and a six-month standard initial term. Payments satisfy accrued interest first; the remainder reduces principal, and future interest uses the reduced principal. Fixed-cycle extensions use the previous contractual due date. **SUPERSEDED:** the earlier provisional labels for the 2% default and six-month initial term. These remain configurable values, not permanent calculation constants.
- **PROVISIONAL:** the proposed default extension length is six months, and the primary lifecycle design is ACTIVE/OVERDUE/REDEEMED/CLOSED. The fixed-cycle method and append-only history are confirmed; final extension-length, lifecycle/transition and exception decisions remain pending. The six-month extension example confirms arithmetic for that supplied length, not a permanent default.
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
