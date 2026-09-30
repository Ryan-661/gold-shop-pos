# Business rules — confirmed development rules and open decisions

**TBD means blocked for real calculations.** `shop-rules.md` is the authoritative owner document. Its confirmed weight standard, nominal purity grades, normal rate basis, development pawn rules and provisional configurable defaults supersede the earlier blanket TBD statements. Other planning figures do not approve a tariff, conversion standard, or contract term.

The unresolved decisions are tracked in `open-questions.md`. The weight, purity, rate and pawn engines implement the confirmed subsets below. Proportional purity-rate derivation is available as an explicit calculation; the operational pricing method, transaction totals, additional charges and rounding remain open. Fractional weight remainders and MMK intermediates stay exact until a signed-off settlement rule exists.

## Exact units and rounding

- **Confirmed:** 1 Kyattha = 16 Pae = 128 Yway = 16.329325 grams; 1 Pae = 8 Yway; 1 ခြမ်း = 0.5 Pae = 4 Yway. `MY-GOLD-16.329325-V1` (version `1`) is defined once in `src/core/gold/weightStandard.ts`. Pae/Yway/half-Pae gram factors are derived exactly. Preserve original entered unit/value and available scale precision separately from conversion results.
- Keep gross item weight, stone/other material weight, net gold weight, and measured precision separately. Net gold weight = gross minus agreed non-gold weight, subject to validation and the shop's method. **TBD:** treatment of stones, solder, impurities and deductions.
- Purity is independent from physical weight. The seven nominal grades and their mathematical fractions are confirmed below. An actual assay is a separate measured observation. **TBD:** assay procedures, when an assay replaces nominal purity for valuation, and whether a transaction uses a pure-gold equivalent. No measured assay is inferred from the nominal grade.
- Use integer MMK amounts and exact intermediate calculations. Pawn monthly rates are exact fractions (2% = 1/50; 2.5% = 1/40). **TBD:** rounding stage and direction per operation, minimum settlement unit and allowable discounts.

### Exact weight conversion contract

- `src/core/gold/weightConversion.ts` uses BigInt and serializable exact fractions, with no floating-point canonical arithmetic. The unit code `half_pae` means ခြမ်း; it adds no UI or display convention.
- Mixed traditional components are nonnegative integer strings. Pae/Yway/half-Pae overflow is normalized, including 16 Pae → 1 Kyattha and 8 Yway → 1 Pae. Decimal component strings are rejected by this whole-count API; scalar conversion accepts exact decimals/fractions such as 0.5 Pae. This API distinction does not approve a scale precision or a fractional input UI.
- Conversion back from grams returns whole Kyattha/Pae/Yway plus an explicit rational `remainderYway` in [0, 1). This is exact decomposition, not rounding. `traditionalBreakdownToGrams` recombines every component and the remainder using the captured standard. For example, 1 gram is 7 whole Yway plus 547789/653173 Yway; silently discarding that remainder loses weight.
- New measurement conversion snapshots copy the original input, exact output, output unit and full standard ID/version/factors. Traditional breakdowns also carry the full standard. Existing generic converted records are not backfilled or assigned an assumed standard. No completed transaction calculation or migration is changed.
- Exact grams remain the recommended storage direction from `shop-rules.md`; this engine retains rational values without choosing a database decimal scale. **OPEN:** scale resolution, permitted input/display precision, fractional-Yway presentation, rounding stage/direction/unit and deduction rules. Neither pricing nor valuation follows merely from a converted physical weight.

## Rates and pricing

- **Confirmed normal basis:** nominal 16 Pae, one Kyattha under `MY-GOLD-16.329325-V1` (16.329325 grams). Paired daily/base records store separate buy/sell exact MMK amounts, basis quantity/unit/weight-standard snapshot, nominal grade snapshot, rate identity/version, effective/created timestamps, branch, source and staff. No actual rate amount is supplied as an application default.
- Keep a versioned rate quote with buy/sell direction, unit basis, purity applicability, amount, effective time, branch, source, creator, and approver where required.
- Every completed sale, buyback, exchange leg and pawn valuation stores its used rate ID plus the exact quoted numbers, units, formula/rule version, calculation inputs, and final breakdown. Editing a current rate never changes historical records.
- Sale conceptual breakdown: gold value + making + stone value + other charges − discounts. The jewelry equivalent-weight components below are now confirmed; the final customer MMK formula, other charges and discounts remain **TBD**. Do not count an equivalent making component again as an extra flat fee.
- Buyback conceptual breakdown: evaluated customer-gold value − approved deductions. **TBD:** purity adjustment, weight deductions, rates and payout rounding.
- Exchange consists of linked sale and buyback legs; customer settlement = sale total − buyback payout. A negative result means the shop pays the customer. **TBD:** which fees may be offset and applicable receipt/return rules.

### Nominal purity and exact displays

The configured grades are 16 Pae = 128/128, 15 Pae 2 Yway = 122/128, 15 Pae = 120/128, 14 Pae 2 Yway = 114/128, 14 Pae = 112/128, 13 Pae = 104/128 and 12 Pae = 96/128. Defaults live in `src/config/purity-grades.json`; arbitrary validated grades can be configured without changing UI logic. Fractions are reduced exactly for calculations while nominal Pae/Yway is retained. The grade has English/Burmese names, a definition version, active state, sort order and timestamps. Burmese names are configuration data and still need native-speaker review before live display.

The separate purity scale `MY-PURITY-16-PAE-V1` defines 16 Pae × 8 purity Yway as full nominal purity. Percentage = fraction × 100; karat equivalent = fraction × 24. These are mathematical displays, not assay certificates or pricing rules. Conversions work in both directions; arbitrary fractions preserve any fractional purity-Yway remainder. Exact terminating decimals are displayed without rounding; otherwise the numeric display remains a fraction. Display precision/rounding is still OPEN. Physical weight conversions do not define this purity scale.

`PurityObservation.actualAssay` stores its measured fraction, method/sample reference and staff/branch/device/time separately. Creating an assay never changes a grade or its nominal fraction. Grade snapshots independently copy names, nominal terms and definition version.

### Explicit purity-rate policy previews

- **Derived:** `derived rate = full-purity base rate × exact nominal purity fraction`. The calculation retains fractional MMK and the quoted weight basis. Both buy and sell directions are supported.
- **Manual:** use an explicitly entered, matching purity-specific quote. It can differ from proportional derivation; it is not derived again or silently replaced by a base-rate calculation.
- **Derived with approved override:** retain the derived amount, supplied override amount, reason, and scoped approval evidence (source rate/version, grade/version, direction, amount, approver, branch/device/time). The current pure preview marks approval verification as required. A caller-provided reference does not authorize a real override.

Every preview requires an explicit policy ID/version/method and retains independent rate, purity and weight snapshots. There is no default operational pricing method, current-rate picker, live approval service, final valuation/checkout calculator or SQLite write. Source/effective-time validity, stale-rate handling, which policy each transaction uses, assay applicability, rounding, fees and discounts still require owner decisions. Snapshot capture/replay validation does not replace trusted authorization or an atomic audit commit.

### Explicit rate purposes

`REFERENCE`, `SHOP_SELL` and `SHOP_BUY` are separate rate purposes and are never assumed equal. Each purpose-specific record/snapshot retains its rate ID/version/type, full nominal purity snapshot, weight-standard ID/version/factors, exact MMK per one Kyattha, effective/created/captured UTC times, branch, source, creator and optional approver/note. These records coexist with the earlier paired daily/base model; no existing record or transaction is migrated, and no reference quote is inferred from a buy/sell quote.

The supplied quote determines the amount and purity. Lower-purity customer pricing remains OPEN. A 15-Pae quote is not automatically replaced by a 15/16 derivation. The existing configurable policy previews remain available for owner review; they are not selected by the new calculations.

### Jewelry equivalent-weight components

Confirmed from `shop-rules.md`:

```text
sellingEquivalentYway = physicalNetGoldYway
                      + workshopMakingEquivalentYway
                      + shopProfitEquivalentYway
```

Physical net gold, workshop making equivalent, shop profit equivalent and selling equivalent have distinct domain roles. The latter three are pricing components, never physical measurements or additional stock. Workshop/profit amounts are explicitly supplied per item; no design rule, global making charge or default profit is introduced. All values are nonnegative exact fractions and must use the same captured weight standard, including matching factors. Allowing fractional calculation inputs does not approve scale/input precision.

The owner's ring example is 1 Pae 3 Yway = 11 physical Yway, plus 3 workshop Yway equivalent and 1 profit Yway equivalent = 15 selling-equivalent Yway = 1 Pae 7 Yway. Physical inventory remains 11 Yway. A frozen item breakdown retains all four components, item ID and formula version `JEWELRY-EQUIVALENT-SUM-V1`. The inventory extraction boundary accepts only the physical role; inventory/collateral validators also reject pricing-tagged values passed into measurement fields. No inventory write occurs.

### Workshop settlement calculation

The making equivalent is settled in MMK using the **REFERENCE** rate applicable on the settlement day:

```text
workshopSettlementMMK = referenceMmkPerKyattha × workshopMakingEquivalentYway / 128
```

The implementation converts the making equivalent to Kyattha through the existing weight engine, deriving the divisor from the captured standard. For a fictional reference quote of 8,000,000 MMK/Kyattha, 3 Yway equivalent gives exactly 187,500 MMK. Zero making equivalent gives zero. A fractional result stays an exact MMK fraction; no paid amount or rounding is invented.

The caller supplies the applicable reference snapshot and intended settlement timestamp/local business date/time zone. The pure calculation rejects a buy/sell rate, another branch, a rate not yet effective, a negative equivalent or a mismatched standard. It cannot determine intraday selection, expiry, stale-rate validity or business-day cutoffs. Snapshot evidence includes calculation ID, workshop, job and item IDs, making equivalent, reference snapshot, exact output, formula version `WORKSHOP-REFERENCE-YWAY-V1`, actor/branch/device/date/time and optional note. All nested inputs are independently copied and frozen, so changing current rates cannot change an old calculation.

This is calculation evidence, not a completed settlement or accounts-payable record. Actual amount paid, payment method, verified approval, corrections and an atomic payment/audit commit belong to the future authorized settlement workflow. No payment, checkout, buyback, exchange, printing, SQLite or inventory operation is enabled.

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
