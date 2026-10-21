# Gold Shop Operational Rules

> This document describes the real operating rules of the shop.
>
> Rules marked CONFIRMED may be implemented.
> Rules marked PROVISIONAL may be implemented as configurable defaults,
> but must remain changeable from application settings.
> Rules marked OPEN must not be guessed by developers or AI agents.

This is the primary source for confirmed real-shop rules. The owner's latest decisions are reconciled here and summarized in `business-rules.md` and `open-questions.md`. **SUPERSEDED** notes preserve earlier planning context and are not active rules. Confirmation of a rule does not mean a live application workflow has been implemented.

## Protected backup and restore v1 — CONFIRMED direction

The owner authorizes Back up now to a folder/removable drive chosen through the native dialog. Create a new protected archive; never overwrite an existing backup. Keep a dedicated backup passphrase, separate from the owner login and Windows encryption, offline in the shop safe. Losing that key prevents archive recovery; anyone holding both archive and key can decrypt it.

Only the owner may supervise restore into a fresh separate profile, using the backup passphrase and the restored owner's existing passphrase. Keep new writes and numbering locked until complete restored records/retries are reconciled with the latest independently known issued records and the owner explicitly confirms continuity. Incomplete or uncertain history stays locked. The last restored reference alone does not prove completeness; never restart a branch sequence or reassign an issued number. [Implementation proposal/evidence and remaining operational gates](protected-backup-restore-v1.md) do not authorize live posting, credential reset or multiple writers.

Approval provenance: the owner explicitly replied **“Approve this destination policy”**, **“Approve this recovery-key policy”** and **“Approve this restore policy”** to the three grouped policy questions in this implementation conversation. These approvals establish the policies above, not implementation acceptance or a completed recovery drill.

During PR #39 correction, the owner additionally approved **“Approve a separately retained owner-verification fingerprint”**. Record the original owner's public verification fingerprint separately offline during authenticated inspection/backup, and use that independently retained record during supervised restore. Archive-supplied credentials or a fingerprint copied from that same archive cannot establish original-owner identity. Without the independent record, restore stays unavailable. This confirms the separate verification evidence; its hashing/encoding are engineering choices, not a new account/reset/transfer policy.

## Inventory registration v1 — CONFIRMED

The owner confirms that only the owner may finalize inventory entries in v1. Support `EXISTING_STOCK` and `NEW_INTAKE`; registering existing stock implies no new purchase, payment or physical delivery. Stock registration and actual supplier/workshop payment remain separate; this decides no workshop agreement/payment timing.

Gross weight, stone weight and net-gold weight are independently optional. Preserve gross and net when both are known; allow gross-only stone-set stock. Unknown stone/net weights stay null/absent: never assume gross equals net or invent a stone deduction. Unknown historical workshop costs and supplier details stay unknown, never zero. An unknown net-gold weight cannot silently use gross for pricing; totals must identify incomplete measurements. Customer collateral stays separate from shop-owned stock.

Preserve original readings, units/components and entered text. Store known physical measurements as exact rational grams with captured conversion evidence; making/profit equivalents remain separate exact Yway. Existing manual source limits do not quantize converted weights, totals or historical evidence. Stable internal IDs/item lookup codes do not consume official sales/pawn sequences.

These are confirmed rules; [Inventory v1](inventory-v1.md) implements only registration/list/detail/history, with technical review accepted at `f4e9db7` (and `0702094`). Its bounded codec, constraints, limits and manual-registration provenance are engineering choices for that schema, narrowly superseding blanket inventory-storage implementation gates below. Remaining import/reporting/privacy, other business schemas, transitions, deductions, payments, workshop proposals and OPEN/PROVISIONAL decisions are unchanged. Financial posting remains disabled.

---

## Jewelry Sale v1 — CONFIRMED bounded rules

The owner approved the following rules for one registered shop-owned jewelry piece per finalized receipt. Implementation is limited to isolated development/test profiles; this does not authorize live financial posting. [Capability and engineering decisions](jewelry-sale-v1.md).

- Require known net-gold weight, known purity and the applicable explicitly daily-confirmed SHOP_SELL quote for that purity. Gross never substitutes for net. Only the existing enrolled owner finalizes using the existing passphrase boundary. Customer name and address/village are required; phone is optional; no anonymous or partially paid sale.
- Explicitly select either separate known workshop-making/profit Yway equivalents (existing 0.01/0.1 manual steps), or combined retail **အလျော့တွက်** with the internal split unknown. Keep unknown amounts null and actually known item evidence separate. Never infer missing components, manufacture zeros, or add combined allowance and its components twice. This does not approve workshop agreement/payment timing or markup authority beyond the explicitly reviewed sale.
- Gold-based MMK = independent item-purity SHOP_SELL MMK/Kyattha × (physical net Yway + combined retail allowance Yway) ÷ the captured Yway/Kyattha. Separate mode uses making + profit as that allowance. Physical inventory excludes all pricing equivalents; conversions remain exact.
- Optional stone charge and explicitly applicable labor/extra charge, minus discount, produce the exact subtotal. Never automatically charge making twice. Round the subtotal once to nearest 100 MMK, exact halfway ties upward: 996,093.75 → 996,100; 996,050 → 996,100. Alternatively the owner may enter any nonnegative whole-MMK negotiated final amount, without rounding it again. Preserve exact components/subtotal, default rounding difference and negotiated adjustment separately; do not apply discount/negotiation twice. This rounding rule applies only to jewelry checkout, not Preview, buying, pawn or workshop settlement.
- Full payment may combine Cash, MMQR and Bank Transfer. Cash allocation, cash tender, MMQR and bank allocations must be nonnegative whole-MMK values; reject fractions without rounding them. This does not round pricing intermediates or rewrite historical evidence. Cash tender may exceed its cash allocation; preserve tender, allocation and change separately. Electronic allocations must equal the amounts applied to this sale, and require explicit owner attestation that funds arrived. KBZPay/Wave descriptions are not provider integration or independent verification. Total applied allocations must equal payable exactly. No card, electronic overpayment/refund, deposit or credit workflow.
- At finalization, current owner/device/branch authority, item availability, source evidence, current quote/revision/day, exact totals and full payment must pass in the final transaction. Changed/expired rates require refreshed review and payment reconciliation; no silent rebase or earlier-rate override. Committed retries recover original historical outcomes under fresh authorization, not today's pricing.
- Save the immutable completed sale/customer/calculation/rate/payment snapshots, sold association/movement, audit, permanent official receipt association/counter advancement and payload-bound retry together. Intake evidence stays unchanged. Sold items leave available stock/totals but remain in history. Drafts have no official number. Existing SALE format/branch sequence rules apply; pawn issuance is excluded.
- Customer vouchers show combined retail အလျော့တွက်, never the internal split, historical workshop cost or supplier notes. Print the immutable saved snapshot only after commit; cancellation/failure cannot undo the sale, allocate again or repeat stock/payment effects. Sensitive sale history/payment/customer reads and printing require trusted owner authorization.

Buybacks, exchanges, returns/refunds, void/reversal authority, other stock transitions, synchronization, multiple writers/branches, historical import, operational key/clock/backup/restore/power-loss/number recovery and remaining privacy decisions are **OPEN or unavailable**. Unconfirmed workshop workflow proposals remain unconfirmed. Technical schema/resource/retry choices are engineering decisions, not new shop rules. No gapless-number or unlimited-capacity guarantee follows.

# 1. General Design Principle

The POS must be configuration-driven.

Business values must not be hard-coded into TypeScript source code when
they may change during normal business operation.

Examples include:

- pawn interest rate
- pawn term
- pawn extension policy
- gold purity definitions
- gold rates
- making charges
- discount limits
- approval thresholds
- receipt numbering rules
- branch-specific configuration

Changes to current business settings must never silently alter completed
historical transactions.

Financial transactions and contracts must preserve snapshots of the rules
used at the time they were created.

---

# 2. Languages

Status: CONFIRMED

The application must support:

- Burmese
- English

Burmese must use Unicode.

All user-visible application text must use the localization system.

Do not hard-code Burmese or English text directly inside React components.

The application should support:

- Burmese UI
- English UI
- Burmese receipt
- English receipt
- bilingual Burmese + English receipt

Default receipt language remains configurable.

Western digits such as:

1,250,000

may be used initially for monetary values even when the interface is Burmese.

Final Burmese wording should be reviewed by a native speaker before live use.

---

# 3. Existing Traditional Pawn Workflow

Status: CONFIRMED

The existing shop uses:

1. a pawn voucher given to the customer
2. a retained shop copy
3. a handwritten pawn ledger/book

The customer normally brings the pawn voucher back when returning.

The customer may return to:

- pay interest only
- pay interest and part of principal
- redeem the pawn completely

Interest payments and other activity may currently be written onto the
paper record or pawn ledger.

The new POS should preserve this workflow conceptually while replacing the
handwritten ledger with a searchable digital record.

---

# 4. New Digital Pawn Workflow

Status: CONFIRMED

When a new pawn is created, the system must create a unique pawn record.

The pawn record should contain at minimum:

## Customer

- customer ID
- customer name
- phone
- address
- identity information where required
- notes

## Pawn Item

- item description
- gold category/type
- gross weight
- stone weight where applicable
- other non-gold weight where applicable
- net gold weight
- purity
- photographs
- notes
- physical storage location

## Financial Information

- original principal
- outstanding principal
- interest rate snapshot
- interest method
- term
- pawn date
- contractual due date
- interest accrued
- interest paid
- principal paid

## Audit Information

- staff member
- branch
- created timestamp
- policy snapshot
- history/events

---

# 5. Pawn Ticket

Status: CONFIRMED

The system should print a customer pawn ticket.

The ticket should contain at minimum:

- pawn number
- customer name
- date
- item description
- weight
- principal/loan amount
- pawn date
- due date

The ticket should preferably include a QR code.

The QR code should normally contain only a pawn identifier, such as:

PWN-2026-000123

This is a historical illustrative identifier only, **not an approved reference-number format**, prefix, printed year component or counter rule. Its year-like segment does not imply an annual reset; separate continuous sales/pawn sequences with no calendar-year reset are confirmed in [Document References](#document-references--confirmed-direction).

It should not expose sensitive customer information directly.

Exact legal wording and mandatory fields remain OPEN pending local legal review.

---

# 6. Pawn Search

Status: CONFIRMED

Staff should be able to locate a pawn using:

- pawn number
- QR/barcode
- customer name
- phone number
- pawn date

The normal process expects the customer to bring the pawn ticket.

Rules for releasing collateral when the customer has lost the original
ticket remain OPEN and may require manager approval and identity verification.

---

# 7. Pawn Ledger

Status: CONFIRMED

The application must provide a searchable digital pawn ledger.

The ledger should display at minimum:

- pawn number
- customer
- original principal
- outstanding principal
- pawn date
- due date
- status

Opening a pawn record should show its complete event history.

The digital ledger becomes the main operational record.

Optional paper shop copies may still be printed.

---

# 8. Pawn Policy System

Status: CONFIRMED

Pawn financial rules must be configuration-driven.

Do not hard-code the current interest rate or term directly into business logic.

The system should support configurable pawn policies.

A pawn policy may contain:

- policy ID
- policy name
- monthly interest rate
- interest method
- standard term
- extension period
- extension method
- payment allocation method
- grace period
- minimum principal
- maximum principal
- loan-to-value rule
- approval requirements
- effective date
- active/inactive state

Not all fields are currently defined.

Undefined fields must remain optional or blocked until confirmed.

---

# 9. Current Default Pawn Policy

Status: CONFIRMED DEFAULTS; EXTENSION LENGTH PROVISIONAL

| Setting                    | Current rule                                       | Status                    |
| -------------------------- | -------------------------------------------------- | ------------------------- |
| Monthly interest rate      | 2%                                                 | CONFIRMED; configurable   |
| Interest method            | Simple interest                                    | CONFIRMED                 |
| Standard initial pawn term | 6 months                                           | CONFIRMED; configurable   |
| Default extension length   | 6 months proposed                                  | PROVISIONAL; configurable |
| Extension method           | Fixed cycle from the previous contractual due date | CONFIRMED                 |
| Partial principal payment  | Allowed                                            | CONFIRMED                 |
| Payment allocation         | Accrued interest first, then principal             | CONFIRMED                 |
| Future interest            | Based on remaining principal after payment         | CONFIRMED                 |

**SUPERSEDED:** the earlier blanket PROVISIONAL DEFAULT label included the 2% monthly rate and six-month initial term. The owner has now confirmed those defaults. The default extension length and the lifecycle design in section 18 remain PROVISIONAL.

These values must be configurable.

The current defaults must not be treated as permanent source-code constants.

---

# 10. Interest Calculation

Status: CONFIRMED METHOD; APPLICABLE-MONTH COUNTING AND ROUNDING OPEN

The current intended interest model is simple monthly interest.

Formula:

interest =
outstanding principal
× monthly interest rate
× applicable number of months

Example:

Original principal:
4,000,000 MMK

Monthly interest rate:
2%

Monthly interest:
80,000 MMK

Six-month interest:
480,000 MMK

Amount required for full redemption after six months,
assuming no other charges or payments:

4,480,000 MMK

The application must use exact arithmetic.

Do not use unsafe floating-point money calculations.

---

# 11. Interest Rate Changes

Status: CONFIRMED

The shop may change interest rates depending on economic conditions,
inflation, or business decisions.

Example:

Current default:
2%

Future default:
2.5%

Changing the shop's current default rate must not change existing pawn
periods retroactively.

Every pawn contract must store the exact rate used.

Every extension/renewal period should also preserve the rate applicable
to that period.

Historical calculations must use stored snapshots.

---

# 12. Pawn Policy Snapshot

Status: CONFIRMED

Every pawn contract must preserve a policy snapshot.

The snapshot should contain at minimum:

- monthly interest rate
- interest method
- term length
- extension length
- extension method
- payment allocation rule
- rounding rule once confirmed
- applicable grace rule once confirmed

Changing the default policy must not mutate existing contract snapshots.

---

# 13. Partial Payments

Status: CONFIRMED

Partial payments are allowed.

Payment allocation order is:

1. accrued interest
2. outstanding principal

Any payment amount remaining after accrued interest is satisfied reduces
the outstanding principal.

Future interest must be calculated using the reduced outstanding principal.

Example:

Original principal:
4,000,000 MMK

Monthly rate:
2%

Six-month accrued interest:
480,000 MMK

Customer payment:
1,000,000 MMK

Allocation:

Interest:
480,000 MMK

Principal:
520,000 MMK

New outstanding principal:

3,480,000 MMK

Future monthly interest:

3,480,000 × 2%
= 69,600 MMK

The original principal must still remain stored for historical purposes.

Store separately:

- original principal
- outstanding principal
- total interest paid
- total principal paid

---

# 14. Payment Events

Status: CONFIRMED

Payments must be append-only history events.

Do not overwrite the original pawn record when a payment occurs.

Every pawn payment event should contain:

- payment ID
- pawn ID
- payment timestamp
- total amount received
- interest portion
- principal portion
- principal before payment
- principal after payment
- accrued interest before payment
- staff member
- branch
- payment method
- note
- approval reference where applicable

Example:

Total received:
1,000,000 MMK

Interest allocation:
480,000 MMK

Principal allocation:
520,000 MMK

Principal before:
4,000,000 MMK

Principal after:
3,480,000 MMK

---

# 15. Pawn Extension

Status: CONFIRMED FIXED-CYCLE METHOD; DEFAULT EXTENSION LENGTH PROVISIONAL

The default extension model is FIXED CYCLE.

If the customer pays the required interest for the current pawn period,
the pawn may be extended using the extension length explicitly recorded in
the applicable policy snapshot. The proposed six-month default extension
length remains PROVISIONAL; it is separate from the confirmed six-month
initial pawn term.

The extension must be calculated from the previous contractual due date,
not the date on which payment was actually made.

Example with an explicitly selected six-month extension (this confirms the
date arithmetic, not every extension's length):

Original due date:
23 March 2027

Customer pays required interest:
28 March 2027

Extension:
6 months

New due date:
23 September 2027

NOT:

28 September 2027

An extension must never overwrite the previous due date.

Create an append-only extension event.

---

# 16. Extension Event

Status: CONFIRMED

Each extension should record:

- extension ID
- pawn ID
- previous due date
- new due date
- extension date
- payment associated with extension
- interest rate snapshot for the new period
- policy snapshot where appropriate
- staff member
- branch
- approval
- notes

---

# 17. Custom Pawn Terms

Status: CONFIRMED ARCHITECTURAL REQUIREMENT

The application should support customer-specific/custom terms without
requiring source-code modification.

Examples may include:

- different interest rate
- different term
- different extension period
- other approved policy values

Custom terms must:

- be explicit
- record the reason
- record who entered the custom terms
- record approval where required
- be stored in the pawn's policy snapshot
- appear in the audit history

Custom terms must never silently alter other customers' policies.

The exact permission level required to create custom terms remains OPEN.

---

# 18. Pawn Lifecycle Status

Status: PROVISIONAL DESIGN

Recommended primary lifecycle statuses:

- ACTIVE
- OVERDUE
- REDEEMED
- CLOSED

Events such as:

- partial payment
- interest payment
- extension

should normally be represented as history/events instead of replacing the
primary lifecycle status.

For example:

Status:
ACTIVE

History:

Pawn created
Interest paid
Extended
Principal partially paid

This design should be confirmed before the final pawn state machine is enabled.

---

# 19. Pawn Redemption

Status: CONFIRMED WORKFLOW, CALCULATION PARTIALLY OPEN

When a customer fully redeems a pawn:

1. locate the pawn
2. calculate the amount required
3. receive and record payment
4. verify the permitted recipient
5. identify the correct physical pawn item
6. record physical release
7. mark the pawn REDEEMED
8. preserve complete history

The pawn contract and events must never be deleted after redemption.

Exact release authorization and identity requirements remain OPEN.

---

# 20. Pawn Storage

Status: CONFIRMED ARCHITECTURAL REQUIREMENT

Pawned customer gold must be kept logically separate from shop-owned inventory.

Example:

Shop-owned gold:
48 Kyattha

Customer pawn gold:
27 Kyattha

Total physically held:
75 Kyattha

These must not be treated as the same ownership category.

A pawn item should support physical storage identifiers such as:

- vault
- tray
- bag number

Example:

Vault A
Tray 04
Bag 0187

The pawn bag may have a QR or barcode identifying the pawn record.

---

# 21. Pawn Item Photographs

Status: CONFIRMED

The system should support photographs when a pawn is accepted.

Suggested photo categories:

- complete item
- close-up
- hallmark
- stones
- existing damage/scratches

Photos should be associated with the pawn item.

Cloud storage rules remain OPEN.

---

# 22. Audit History

Status: CONFIRMED

Important pawn changes must be auditable.

Do not hard-delete:

- contracts
- payments
- extensions
- redemptions
- corrections

Audit/history should be able to record:

- who
- what
- previous value
- new value
- timestamp
- branch
- device
- reason
- manager approval where applicable

---

# 23. Traditional Gold Sale Voucher

Status: PARTIALLY CONFIRMED

The existing shop uses a handwritten gold jewelry sale voucher.

The digital sale voucher should preserve the familiar structure while
improving data consistency.

The sale should support fields such as:

- invoice number
- date
- customer
- item description
- gold weight
- purity
- gold rate
- gold value
- making charge
- stone charge
- other charge
- discount
- total
- cashier

Final voucher field names, required printed information and the complete checkout breakdown remain OPEN. The confirmed gold-based component and item-purity SHOP_SELL selection are specified in section 26 and Jewelry Sale Rate below; those decisions are not reopened by the remaining receipt questions.

## Document References — CONFIRMED DIRECTION

The owner confirms: **the POS should automatically assign unique reference numbers to all new sales receipts and pawn tickets, while preserving an optional original paper reference (such as book/page/line or slip note) for older or migrated records.**

Keep stable opaque internal record IDs, automatically assigned human document references and optional original paper references distinct. Preserve known original paper evidence; do not invent missing references or silently assign new historical numbers. Migration behavior remains unimplemented. The direction applies to new sales receipts and pawn tickets, not automatically to every other document kind.

**Later owner-confirmed sequence direction:** sales receipts and pawn tickets use **separate continuous number sequences**. **Neither sequence resets when a new calendar year begins.** That sequence decision alone confirmed document-type separation and continuity across years, not gaplessness or final uniqueness scopes; initial branch ownership is confirmed separately below.

**Later owner-confirmed assignment timing:** assign official receipt and pawn ticket numbers **only when a sale or new pawn contract is finalized and saved**. Drafts and price previews receive no official numbers; drafts may have opaque internal IDs. For pawn, this is finalization of the new contract, not redemption. Successful finalization must retain the official number with the saved record, with the finalized record and its number allocation saved **atomically**, never through a separate number write after the record commits.

**Later owner-confirmed official-number retention:** once an official sales-receipt or pawn-ticket number is attached to a **finalized, saved record**, retain that association **permanently**. Never reassign that official number to a different record. A later reversal or authorized void does **not** release it for reuse. Preserve completed-record immutability and linked correction/reversal history; this grants no permission to void or reverse and decides no numbering for reversal documents or other document kinds.

**Later owner-approved first-release scope and sequence ownership:** the first usable release serves **one shop branch**, retaining the plan for **one Windows workstation handling financial writes**, offline local operation and tested backup/restore before live use. That branch owns its separate continuous sales-receipt and pawn-ticket sequences. Replacing the workstation must preserve branch identity, existing number-to-record associations and sequence history/continuity. A computer replacement does not establish a new branch or authorize restarting either sequence. This confirms direction, not an allocator or operational deployment.

**Later owner-approved document-reference formats - CONFIRMED:** for new finalized, saved sales receipts and new pawn contracts at the initial branch, use **`SALE-000001`** and **`PAWN-000001`**, respectively. Each newly established sequence starts at **1**. The separate continuous decimal counters have a **minimum of six digits**, padded with leading zeros; they grow beyond six digits when necessary and must **never wrap or truncate**. Starting at 1 applies only to initial establishment: year changes, workstation replacement, reinstallation and recovery must not restart an existing branch's sequence. This applies to these two document types at the initial branch only, not other document kinds or future branches; it does not renumber old records or invent missing paper references.

Actual branch identity/codes, final uniqueness constraints, counter storage and resource limits remain **OPEN**. Growth beyond six digits does not promise unlimited counter capacity. Future multi-branch numbering relationships, multiple-device allocation, synchronization, device authority, replacement/handover and recovery mechanics remain OPEN or deferred. No branch prefix, per-device counter, globally shared counter or recovery algorithm is selected. Restoring a backup alone does not guarantee continuity or prevent reuse. Unused reservations, failed attempts, uncertain commit outcomes, retries, gaps, reprints, void authority and recovery mechanics remain **OPEN**, including handling of reservations not attached to finalized, saved records. Do not infer gapless numbering or that failed attempts consume no counter values. Future restore safeguards must respect permanent number-to-record association, but no strategy or guarantee is implemented here. Permanent number association is not approval of indefinite customer-personal-data retention; privacy/retention decisions remain OPEN. The earlier `PWN-2026-000123` example is not an approved format. See [the short document-reference contract](document-references.md) for future **NOT EXECUTED** cases. No allocator, schema, migration or printing implementation is added, no remaining business-schema prerequisite is cleared, and financial writes remain disabled until all existing operational prerequisites are satisfied.

---

# 24. Gold Weight

Status: CONFIRMED CONVERSIONS, MANUAL INPUT PRECISION AND STORAGE DIRECTION; STORAGE IMPLEMENTATION DETAILS/BUSINESS ROUNDING OPEN

The application should support:

- Kyattha / Thar
- Pae
- Yway
- ခြမ်း (half Pae)
- grams

The owner-confirmed factors are documented in **Gold Weight Rules** below. That section supersedes the previous OPEN conversion status. The gram scale's displayed step, preview converted-grams display, specific manual source-input limits and exact-weight storage direction are confirmed below. Final codec/envelope, columns, constraints, resource limits, provenance/import handling, reporting projections, automatic scale capture, other display conventions and business rounding remain OPEN. Storage-direction confirmation does not implement persistence.

---

# 25. Gold Purity

Status: CONFIRMED NOMINAL GRADES AND COMMERCIAL RATE ENTRY; ASSAY VALUATION OPEN

The owner-confirmed grades, fractions and mathematical displays are recorded in **Gold Purity Rules** below. Nominal grade and actual measured assay remain separate. The shop primarily sells 15-Pae jewelry and uses 15 Pae as the configurable jewelry default; 16 Pae is also actively supported. Commercial rates are entered independently by purity and purpose. Do not automatically derive 15-Pae commercial rates from 16 Pae. Assay applicability and detailed valuation/deduction procedures remain OPEN.

---

# 26. Sale Formula

Status: CONFIRMED GOLD-BASED COMPONENT; BOUNDED JEWELRY CHECKOUT RULES CONFIRMED ABOVE; OTHER WORKFLOWS OPEN

Physical/net gold excludes stones and non-gold materials. Workshop making
and shop profit may add item-specific Yway-equivalent pricing weights;
neither increases physical inventory. The confirmed calculation is:

```text
sellingEquivalentYway = physicalNetGoldYway
                      + workshopMakingEquivalentYway
                      + shopProfitEquivalentYway

customerGoldBasedPriceMMK = itemPurityShopSellRatePerKyattha
                         × sellingEquivalentYway / 128
```

Use the independently entered SHOP_SELL rate for the item's purity.
Workshop/profit equivalents vary by item/design; they are not flat global
rates. The 11 + 3 + 1 = 15 Yway example below keeps physical stock at 11 Yway.

The [bounded Jewelry Sale v1 rules](#jewelry-sale-v1--confirmed-bounded-rules) now confirm its explicit charges, discount, rounding/negotiated amount, owner finalization and full-payment handling. Other workflows, wider approval limits and detailed measurement/deduction procedures remain **OPEN**. Do not count a making equivalent a second time as an additional making fee. Earlier blanket checkout-OPEN wording is superseded only for that bounded scope.

**SUPERSEDED:** the earlier statement that the entire sale formula was OPEN
and the generic "gold value + making + stone + other charges − discount"
sketch predated the confirmed equivalent-weight component. That sketch is
historical context, not an approved final checkout formula.

---

# 27. Gold Buyback

Status: OPEN

The exact customer gold buyback formula is not yet confirmed.

Possible inputs may include:

- gross weight
- non-gold deduction
- net gold weight
- purity
- buy rate
- deductions

Do not implement a final payout formula until real shop examples are supplied.

---

# 28. Gold Exchange

Status: OPEN

Gold exchange should conceptually contain:

1. new gold sale
2. old gold purchase
3. settlement difference

Do not implement final settlement calculations until sale and buyback formulas
are confirmed.

---

# 29. Payment Methods

Status: PARTIALLY OPEN

The architecture should support configurable payment methods.

Expected possibilities include:

- cash
- MMQR
- bank transfer
- card
- mixed payment

Final enabled methods require owner confirmation.

Mixed payment should be represented as multiple payment lines.

Example:

Transaction total:
10,000,000 MMK

Cash:
4,000,000 MMK

MMQR:
6,000,000 MMK

---

# 30. Transaction Deletion

Status: CONFIRMED

Completed financial transactions must never be hard-deleted.

Use concepts such as:

- completed
- voided
- reversed

A reversal should reference the original transaction.

Historical information must remain available.

---

# 31. Configurable Business Settings

Status: CONFIRMED ARCHITECTURAL REQUIREMENT

The application should eventually expose controlled business configuration
through owner/manager settings.

Potential areas include:

## Gold

- weight configuration
- purity definitions
- rounding
- rates (official publication is owner-only; draft-entry permissions remain OPEN)

## Sales

- making-charge rules
- discount rules
- approval thresholds

## Buyback

- valuation configuration
- deductions

## Pawn

- policies
- interest
- term
- extension method
- payment allocation
- grace
- limits

## Payments

- allowed payment methods

## Receipt

- language
- numbering
- printed fields

## Security

- roles
- permissions
- approval thresholds

Configuration changes must be audited.

---

# 32. Rules Still Requiring Owner Confirmation

The following remain OPEN:

## Gold

- automatic scale capture, accuracy/calibration and final storage codec/envelope, columns, constraints, resource limits, provenance/import handling and reporting projections; exact-weight storage direction and manual source-input limits are confirmed below
- business weight rounding and broader fractional-Yway presentation; converted values remain exact and are not restricted by manual input increments
- stone deductions
- solder/non-gold deductions
- assay applicability and valuation/deduction procedures
- remaining final checkout charges, discounts, rounding and worked totals
- authority to set item-specific workshop/profit equivalents and any additional charge rules
- discount rules
- buyback formula
- exchange formula

## Pawn

- loan-to-value limits
- minimum/maximum loan
- grace period
- late-interest handling
- overdue/default handling
- collateral disposal rules
- release without original ticket
- recipient identity requirements
- custom-term approval level
- exact rounding rules

The proposed six-month default extension length and lifecycle design remain
PROVISIONAL. The confirmed 2% monthly default, six-month initial term,
interest-first allocation and fixed-cycle method are not open decisions.
Workshop reference-purity matching also remains PROVISIONAL as detailed below.

## Operations

- final allowed payment methods
- refund/reversal rules
- sales receipt/pawn ticket actual branch identity/codes, final uniqueness constraints, counter storage/resource limits and future branch/device allocation relationships; approved `SALE-`/`PAWN-` formats, initial start at 1 and minimum six-digit padding, initial branch ownership, automatic unique assignment only at finalized-and-saved sale/new-pawn-contract completion, separate continuous sequences and no calendar-year reset are confirmed above
- unused reservation/allocation mechanics, failed attempts, retries, uncertain commit outcomes, reprints, void authority, gaps and offline/restore numbering safeguards; numbers attached to finalized, saved records are permanently retained and never released for reassignment
- barcode/QR numbering format
- branch IDs
- storage codes
- cashier shift rules
- expense categories
- role/permission matrix
- manager approval thresholds
- printer model
- barcode scanner model
- backup destination
- restore authorization
- cloud synchronization policy

## Compliance

Qualified local review is still required for:

- pawn legal requirements
- required ticket wording
- identity information
- retention periods
- notices
- collateral disposal
- receipts
- taxation
- customer data protection

# Gold Weight Rules

Status: CONFIRMED

The shop uses the following traditional Myanmar gold-weight system.

## Base Conversions

1 Kyattha (ကျပ်သား) = 16 Pae (ပဲ)

1 Pae (ပဲ) = 8 Yway (ရွေး)

Therefore:

1 Kyattha = 128 Yway

## Gram Conversion

1 Kyattha (ကျပ်သား) = 16.329325 grams (ဂရမ်)

Derived values:

1 Pae = 1.0205828125 grams

1 Yway = 0.1275728515625 grams

## Half-Pae Unit

1 ခြမ်း = 0.5 Pae

Therefore:

1 ခြမ်း = 4 Yway

1 ခြမ်း = 0.51029140625 grams

## Canonical Storage

Status: **CONFIRMED STORAGE DIRECTION; IMPLEMENTATION DETAILS OPEN**

After the documentation review of PR #20, the owner explicitly approved:

1. Preserve the original reading and unit/components exactly as entered, alongside the normalized value. Retain original traditional component text rather than reconstructing it from converted totals.
2. Store normalized physical weight as **exact grams**, using the reviewed exact rational numerator/denominator string representation, including fractions where needed, alongside the **captured conversion standard** (identity, version and factors). Do not impose a fixed decimal scale, round converted values or substitute current defaults for captured evidence.
3. Store **workshop-making and shop-profit equivalents separately in exact Yway** using the same exact rational representation. Pricing equivalents, including the derived selling equivalent, never increase physical inventory.

Preserve existing calculation snapshots losslessly, including their exact Yway values and captured standards; gram normalization must not replace or reinterpret them. Do not use unsafe JavaScript floating-point arithmetic for authoritative gold weight. Manual-source limits never quantize conversions, calculated totals or historical snapshots.

**SUPERSEDED recommendation:** the earlier recommendation for grams using exact decimal representation was not a fixed-scale decision. The later owner approval above confirms exact grams with rational strings where needed; a repeating value must not be forced into a finite decimal.

**OPEN:** final codec/envelope and versioning, columns, constraints, resource limits, provenance/import handling, reporting projections and implementation. This confirms only the three directions above, not every ENGINEERING PROPOSAL in [the reviewed storage document](exact-weight-storage.md). Remaining snapshot/schema, receipt/ticket numbering mechanics, privacy/retention, authorization and recovery prerequisites still block business-schema implementation. No codec, migration or persistence is implemented; financial writes remain disabled.

## Display Units

The application must support displaying gold weight as:

- Kyattha (ကျပ်သား)
- Pae (ပဲ)
- Yway (ရွေး)
- ခြမ်း
- grams (ဂရမ်)

The same stored weight may be shown in traditional units or grams.

### Gram Scale and Preview Display — CONFIRMED

The shop's gram scale has a smallest displayed step of **0.001 g**. That display-resolution decision alone does not set input increments, stored weight precision, measurement accuracy or a scale-driver interface. Manual source-input limits are separately owner-confirmed in the section below.

Jewelry Price Preview may show converted physical net gold weight beside its traditional-unit result. The device-local ON/OFF display preference ordinarily defaults ON and is shared by `/settings` and the preview's quick switch.

The compact converted-grams readout uses **nearest 0.001 g, with exact halfway values rounded up**, for display only. Prefix it with **≈** and keep the complete exact converted value accessible. Conversion uses the physical weight's captured standard. It is derived from entered physical net gold weight, not a direct scale reading; workshop making, profit and selling-equivalent weights must not supply this row.

- 1 Pae 3 Yway = 11 physical Yway = exactly 1.4033013671875 g → **≈ 1.403 g**.
- 20 Kyattha = exactly 326.5865 g → **≈ 326.587 g**, including the exact halfway case.
- At the independent 15-Pae selling rate of 8000000, 11 physical + 3 making + 1 profit remains 15 selling-equivalent Yway and **937,500 MMK**, whether grams are ON or OFF.

Never feed this rounded display into inputs, calculations, storage or financial snapshots. This does not authorize rounding stored weights, pricing inputs, rates or MMK. Storage direction is separately confirmed above; the display/manual-input decisions do not settle its codec/envelope, columns, constraints, resource limits, provenance/import handling or reporting projections. Those details, broader fractional-Yway presentation, other weight displays and business/settlement rounding remain **OPEN**. This display preference grants no business settings authority; production financial writes remain disabled.

### Manual Weight Input — CONFIRMED

These owner-confirmed limits apply to **manually entered source values only**:

| Manual source                    | Confirmed precision                                                  |
| -------------------------------- | -------------------------------------------------------------------- |
| Physical gram reading            | Up to **three decimal places**, matching the **0.001 g** scale step. |
| Physical Kyattha/Pae/Yway weight | Minimum step **0.1 Yway**.                                           |
| Workshop-making equivalent       | Minimum step **0.01 Yway**.                                          |
| Shop-profit equivalent           | Minimum step **0.1 Yway**.                                           |

The Yway steps are value increments, not a new syntax rule for each Kyattha/Pae component. Do not round an invalid manual entry into compliance. Preserve the original entered text/unit and exact conversion evidence, including the captured weight standard. **Converted Kyattha/Pae/Yway values remain exact**, including fractional remainders; these limits do not constrain converted values, calculated totals or historical snapshots. Making/profit equivalents remain pricing weights, never physical inventory.

This does not narrow general exact arithmetic constructors or change the existing whole-component conversion API. The manual-source decisions alone select no storage implementation, financial rounding/final settlement, scale accuracy/calibration, automatic scale capture, additional syntax restrictions, range caps, permissions or settings mechanism. Storage direction is separately confirmed above; remaining implementation details stay OPEN. The grams-display switch remains presentation-only and never rounds an authoritative source or snapshot.

**Current preview implementation (technical review accepted at `595b1d5`):** traditional mode starts by default, with whole Kyattha/Pae and 0.1-step Yway controls; manual grams accept up to three decimal places. Separate unsaved drafts survive mode changes, while only the selected source calculates. Making/profit enforce the confirmed 0.01/0.1 steps through exact checks outside React. Successful in-memory results retain active source text/unit, policy identity/version and captured exact conversion basis. Input/mode changes clear results; language and display toggles preserve them. The exact scalar/whole-component APIs are unchanged. This UI arrangement chooses no additional component-syntax policy or operational enforcement. Technical implementation review accepted at `595b1d5`; personal Burmese wording/IME/hardware checks remain pending; financial writes stay disabled.

**Unsaved-preview precision regression examples — automated checks and technical review accepted:** these illustrate the confirmed precision only, without changing other validation. They are not operational acceptance or a scale accuracy claim; see [the validation report](validation/preview-manual-weight-input.md).

| Source            | Precision-permitted | Precision-rejected |
| ----------------- | ------------------- | ------------------ |
| Physical grams    | `1.403 g`           | `1.4031 g`         |
| Physical Yway     | `11.1 Yway`         | `11.05 Yway`       |
| Making equivalent | `3.25 Yway`         | `3.251 Yway`       |
| Profit equivalent | `1.2 Yway`          | `1.25 Yway`        |

A valid manual source may convert to greater precision: `11 Yway` converts to exactly `1.4033013671875 g`, and `1 g` converts to `7` whole Yway plus exactly `547789/653173` Yway. Retain those converted values exactly; do not apply the source decimal limit or Yway step to them. The compact grams display may still use its separate `≈` rule while keeping complete exact details available.

## Conversion Rules

Traditional-to-gram conversion should use:

```text
totalPae =
(kyattha × 16)
+ pae
+ (yway / 8)

grams =
totalPae × 1.0205828125
```

Equivalent conversion through Kyattha is also acceptable if exact
arithmetic is preserved.

Gram-to-traditional conversion should produce:

Kyattha
Pae
Yway

using the confirmed factors:

16 Pae per Kyattha
8 Yway per Pae

## Half-Pae Input

The UI may support ခြမ်း as a convenience input.

Internally:

1 ခြမ်း = 0.5 Pae = 4 Yway

The system should normalize it before calculation.

## Examples

### Example 1

1 Kyattha

= 16 Pae
= 128 Yway
= 16.329325 g

### Example 2

1 Pae

= 8 Yway
= 1.0205828125 g

### Example 3

1 ခြမ်း

= 0.5 Pae
= 4 Yway
= 0.51029140625 g

### Example 4

1 Kyattha 2 Pae 4 Yway

Traditional total in Pae:

16 + 2 + 4/8
= 18.5 Pae

The implementation must calculate the corresponding gram value using exact
arithmetic.

## Historical Consistency

These conversion rules are business configuration and should not be duplicated
throughout UI components.

All gold-weight conversion logic must live in the shared gold domain layer.

If the shop ever adopts another weight standard, the system architecture should
support versioned weight standards rather than silently changing old records.

Completed transactions must preserve the weight standard/version used at the
time of the transaction.

The implemented definition is `MY-GOLD-16.329325-V1`, version `1`, in `src/core/gold/weightStandard.ts`. Derived factors are calculated from that definition. This conversion engine does not choose scale precision or business rounding and does not migrate completed records. An arbitrary gram amount may contain a fractional Yway remainder; preserve it exactly until an explicit rounding/display rule is approved.

# Gold Purity Rules

Status: CONFIRMED FOR DOMAIN MODEL

Myanmar gold purity is represented using Pae and Yway.

1 Pae = 8 Yway.

A full 16-Pae purity corresponds to 128 purity Yway.

Purity should therefore be represented exactly as a fraction of 128
where practical.

## Confirmed Grades

16 Pae:
128 / 128
Nominal mathematical purity: 100%
Nominal karat equivalent: 24K

15 Pae 2 Yway:
122 / 128
95.3125%
22.875K

15 Pae:
120 / 128
93.75%
22.5K

14 Pae 2 Yway:
114 / 128
89.0625%
21.375K

14 Pae:
112 / 128
87.5%
21K

13 Pae:
104 / 128
81.25%
19.5K

12 Pae:
96 / 128
75%
18K

## Nominal Grade vs Actual Assay

Nominal purity grade and actual measured assay must be separate concepts.

For example:

Nominal grade:
15 Pae

Nominal mathematical purity:
93.75%

Actual assay:
optional measured result

The application must not silently treat an assay result as identical
to the nominal grade.

## Configurability

Purity grades must be configurable.

A grade should support:

- ID
- English name
- Burmese name
- Pae
- Yway
- exact purity numerator
- exact purity denominator
- optional karat display
- optional fineness display
- active/inactive status
- sort order

Do not hard-code UI logic around a fixed list of purity grades.

# Gold Rate Rules

Status: CONFIRMED PURITY/PURPOSE MATRIX, OWNER-ONLY PUBLICATION, IMMEDIATE SHOP_BUY/SHOP_SELL ACTIVATION AND DAILY CONFIRMATION; REMAINING VALIDITY/AUTHORITY OPEN

The primary gold-market rate is normally quoted for:

16 Pae pure gold
1 Kyattha
16.329325 grams

That normal market quotation is separate from the configurable 15-Pae
jewelry default. Commercial rates are entered independently for each
applicable purity and purpose: REFERENCE, SHOP_SELL or SHOP_BUY. The system
must not derive the 15-Pae commercial rate from the 16-Pae rate.

Each purpose-specific quote must preserve:

- rate ID
- purity
- rate purpose (REFERENCE, SHOP_SELL or SHOP_BUY)
- weight unit and standard/version
- one exact MMK-per-Kyattha amount for that purity/purpose
- effective timestamp
- branch
- source
- staff/user
- optional note
- created timestamp

Historical transactions must preserve their rate snapshot.

Changing today's rate must never modify an old transaction.

**SUPERSEDED:** the older wording that "every rate" contains both buy and
sell amounts described the earlier paired daily/base model. A paired view
can group independently entered SHOP_BUY and SHOP_SELL quotes for one
purity; it does not define a REFERENCE quote or another purity's price.
Existing paired domain records remain historical/compatibility models;
this documentation change does not migrate them or choose a database schema.

## Official Publication and Daily Confirmation

Status: CONFIRMED BUSINESS RULES; PURE DAILY-CONDITION HELPER ONLY, OPERATIONAL PUBLICATION NOT BUILT

Only the owner may publish official shop rates. SHOP_BUY and SHOP_SELL require owner confirmation each business day, using the calendar date in Myanmar in **Asia/Yangon with a midnight boundary**, independent of the laptop's timezone. Confirmation happens whenever the owner opens; opening can be at 7 AM, 8 AM or another time and does not move the midnight boundary.

**CONFIRMED immediate activation:** newly published SHOP_BUY and SHOP_SELL rates take effect immediately upon successful publication. This does not make saving a draft or clicking a button a successful publication, nor automatically confirm a rate for the current day. Future scheduling is deferred from this scope; backdating remains **OPEN and unavailable**. No REFERENCE activation or validity policy is inferred.

Unchanged amounts may be explicitly reconfirmed without retyping. Previous-day rates remain historical but are not automatically current on the new date. Publication/reconfirmation must never rewrite completed transaction or settlement snapshots. Independently entered purity/purpose quotes, REFERENCE/SHOP_BUY/SHOP_SELL separation and exact arithmetic remain unchanged.

**CONFIRMED intraday rate basis:** after an intraday change, unfinished selling **and customer-gold buying** transactions use the new applicable rate unless the owner approves using the earlier quoted rate. This settles only the rate basis, not selling totals, buying deductions or payouts. Earlier-rate approval does not waive daily owner confirmation. Completed historical snapshots remain unchanged. Trusted owner approval is not implemented, so these exceptions remain unavailable operationally; no override flag is authorized as a substitute.

Owner-only publication does not approve the entire permission matrix. The later v1 draft-entry/authentication decisions below resolve only that bounded access policy. REFERENCE validity/source selection, UI refresh/draft handling details, approval scope/expiry/revocation, backdating, withdrawal authority, other exceptions and operational clock/recovery safeguards remain **OPEN**. Immediate activation is confirmed. The original reference/order/retry proposal is now implemented for the isolated local rate capability described below; this is engineering implementation, not additional shop policy or authority for financial posting. No “latest timestamp wins,” multi-device or cross-midnight exception policy is chosen. The confirmed SHOP_BUY/SHOP_SELL rate day does not decide pawn calendars, workshop settlement cutoffs or a universal branch business day. No exception granting non-owner publication is authorized by these confirmed rules.

See [Gold Rate Publication and Daily Validity](gold-rate-management.md) for the accepted pure helpers and historical contracts. The standalone helpers still validate supplied evidence only; the later [local v1 service](gold-rate-v1.md) authenticates the owner and atomically persists publication/current/day/audit/retry evidence, with technical review accepted at `2e8df25`. Earlier-rate approvals and financial posting remain disabled; the rate-only schema allowance resolves no other business schema.

## Local Owner and Rate Entry — CONFIRMED v1

The owner approved one local passphrase account, enrolled through an explicit supervised setup command on the owner-controlled Windows account. Publication and reconfirmation require the passphrase on every attempt; v1 provides no remembered privileged login, password reset or owner transfer. Anyone using the workstation may view published rates/Preview and enter an unsaved proposal. Proposals are not persisted and confer no authority; only owner verification permits official writes. These decisions do not approve general staff permissions, earlier-rate exceptions or financial posting.

[Gold Rate Management v1](gold-rate-v1.md) implements the bounded local owner/rate/Preview capability, with technical review accepted at `2e8df25`. REFERENCE management, withdrawal, earlier-rate approvals, clock/recovery deployment safeguards and all other OPEN/PROVISIONAL rules remain unchanged.

## Lower-Purity Pricing

Status: CONFIRMED INDEPENDENT COMMERCIAL ENTRY

Use the independently entered commercial quote for the required purity and
purpose. Jewelry sales use the item's SHOP_SELL quote. Mathematical purity
ratios must not silently determine commercial rates.

**SUPERSEDED as an unresolved operational choice:** earlier planning
described the following generic calculation-preview methods:

1. Derived from 16-Pae base rate
2. Manually entered purity-specific rate
3. Derived rate with approved override

The reusable proportional-preview calculation was:

derived rate =
base 16-Pae rate × exact purity fraction

Example:

15 Pae factor:
15 / 16

15 Pae 2 Yway factor:
122 / 128

These ratios remain exact purity information and the preview capabilities
remain useful historical context. They do not authorize automatic 16-to-15
commercial conversion. Manual independent entry is the confirmed rule.
Authority to edit or override entered quotes remains OPEN.

Workshop/profit equivalents contribute to the confirmed selling-equivalent
component. Stone/other charges, discounts and final rounding remain OPEN;
do not add the same making component twice.

# Jewelry Pricing and Workshop Rules

## Physical Gold Weight

Status: CONFIRMED

Jewelry physical/net gold weight represents only the actual gold contained
in the item after excluding stones and other non-gold materials.

Physical inventory must always use this real net gold weight.

Making charges and shop profit must never increase physical inventory weight.

---

## Workshop / Goldsmith Making Cost

Status: CONFIRMED

The goldsmith/workshop may quote the making cost as a Yway-equivalent amount.

This is a PRICING EQUIVALENT and not additional physical gold.

Example:

Ring physical gold weight:

1 Pae 3 Yway

Since:

1 Pae = 8 Yway

physical gold weight:

11 Yway

Workshop making cost:

3 Yway equivalent

Therefore the workshop-cost-equivalent pricing weight is:

11 + 3
= 14 Yway
= 1 Pae 6 Yway

The ring still physically contains only 11 Yway of gold.

---

## Shop Profit

Status: CONFIRMED

The shop may add a Yway-equivalent profit amount to an individual jewelry item.

This profit amount is not a fixed global value.

It may vary according to:

- jewelry design
- complexity
- item weight
- workshop/goldsmith
- current business conditions
- shop pricing decision

Example:

Physical gold:
11 Yway

Workshop making equivalent:
3 Yway

Shop profit equivalent:
1 Yway

Customer selling equivalent:

11 + 3 + 1
= 15 Yway
= 1 Pae 7 Yway

---

## Selling Equivalent Weight

Status: CONFIRMED

Formula:

```text
sellingEquivalentYway = physicalNetGoldYway
                      + workshopMakingEquivalentYway
                      + shopProfitEquivalentYway
```

These values must be stored separately.

Recommended fields:

- physicalNetGoldWeight
- workshopMakingEquivalentWeight
- shopProfitEquivalentWeight
- sellingEquivalentWeight

Do not use sellingEquivalentWeight as physical inventory weight.

---

## Item-Specific Pricing

Status: CONFIRMED

Workshop making equivalent and shop profit equivalent are item-specific.

They must not be hard-coded as flat rates.

Different jewelry may have different values based on design, complexity,
weight, workshop and shop pricing decisions.

Optional design templates may provide suggested values, but an individual
item must be able to override them.

Historical transactions must preserve the exact values used.

---

## Workshop Settlement

Status: CONFIRMED

The shop pays the goldsmith/workshop in MMK.

The workshop making cost may originally be quoted as a Yway-equivalent amount.

Example:

Workshop making equivalent:
3 Yway

The shop converts this equivalent to MMK when settling with the workshop.

The workshop is not normally paid by transferring 3 Yway of physical gold.

---

## Workshop Settlement Rate

Status: CONFIRMED

Workshop/goldsmith settlement uses the REFERENCE GOLD PRICE applicable on
the settlement day.

Do not automatically use the shop sell rate or shop buy rate.

Since:

1 Kyattha = 128 Yway

the conceptual settlement formula is:

workshopSettlementMMK =
referenceRatePerKyattha
× workshopMakingEquivalentYway
÷ 128

All calculations must use exact arithmetic.

Example:

Workshop making equivalent:
3 Yway

Reference rate:
R MMK per Kyattha

Settlement:

R × 3 / 128

---

## Rate Types

Status: CONFIRMED

The system must treat different gold-rate purposes separately.

At minimum:

REFERENCE

Used for workshop/goldsmith settlement.

SHOP_SELL

Used when pricing sales to customers.

SHOP_BUY

Used when buying gold from customers.

The application must not assume these rates are identical.

Each rate should preserve:

- rate ID
- rate type
- purity
- weight standard
- MMK per Kyattha
- effective date/time
- branch
- source
- entered by
- note

Completed transactions and settlements must store immutable rate snapshots.

---

## Workshop Settlement Snapshot

Status: CONFIRMED

When a workshop payment is settled, preserve:

- workshop/goldsmith ID
- related job/item
- making-equivalent Yway
- reference-rate snapshot
- settlement date/time
- calculated MMK amount
- actual MMK amount paid
- payment method
- branch
- staff member
- note
- approval reference where applicable

Changing the current reference rate must never alter an existing settlement.

---

## Jewelry Example

Status: CONFIRMED EXAMPLE

Gold Ring

Physical gold weight:

1 Pae 3 Yway

Equivalent:

11 Yway

Workshop making cost:

3 Yway equivalent

Workshop-equivalent total:

14 Yway
= 1 Pae 6 Yway

Shop profit:

1 Yway equivalent

Customer selling equivalent:

15 Yway
= 1 Pae 7 Yway

The customer MMK selling amount is calculated using the applicable customer
selling rate.

The item-purity SHOP_SELL rate is entered independently. **SUPERSEDED:** this
example previously said the purity-rate derivation policy remained OPEN;
Commercial Gold Rates by Purity below records the confirmed decision.

## Commercial Gold Rates by Purity

Status: CONFIRMED

The shop uses independently entered commercial rates for different purity
grades.

The application must NOT automatically derive the 15-Pae commercial rate
from the 16-Pae rate using the mathematical purity fraction.

The mathematical purity fraction describes gold purity but does not define
the shop's daily commercial price.

## Current Shop Purities

Status: CONFIRMED

The shop currently uses primarily:

- 15 Pae
- 16 Pae

Most jewelry sold by the shop is 15-Pae jewelry.

15 Pae should therefore be configurable as the default jewelry purity.

16 Pae is also actively supported for pure-gold and other applicable transactions.

Additional purity grades may exist in the system but may be inactive until
needed.

## Rate Matrix

Status: CONFIRMED

Gold rates are identified by both:

1. purity
2. rate purpose

Supported purposes include:

- REFERENCE
- SHOP_SELL
- SHOP_BUY

Examples:

15 Pae / REFERENCE
15 Pae / SHOP_SELL
15 Pae / SHOP_BUY

16 Pae / REFERENCE
16 Pae / SHOP_SELL
16 Pae / SHOP_BUY

Each combination may have its own independently entered MMK-per-Kyattha rate.

## No Automatic 16-to-15 Commercial Conversion

The application must not assume:

15-Pae commercial rate =
16-Pae commercial rate × 15/16

The exact mathematical purity ratio may still be stored and displayed as
purity information.

It must not silently determine the commercial rate.

## Jewelry Sale Rate

Status: CONFIRMED GOLD-BASED COMPONENT; FINAL CHECKOUT RULES OPEN

When selling jewelry, use the SHOP_SELL rate corresponding to the item's
purity.

Example:

Item purity:
15 Pae

Selling-equivalent weight:
15 Yway

Use:

15-Pae SHOP_SELL rate

Customer gold-based price:

15-Pae SHOP_SELL rate per Kyattha
× 15 Yway
÷ 128 Yway per Kyattha

All calculations must use exact arithmetic.

## Default Jewelry Purity

Status: CONFIRMED CONFIGURABLE DEFAULT

The application's configurable default jewelry purity should initially be:

15 Pae

This is a configuration default only.

It must not prevent 16-Pae or other configured-purity items from being
created.

## Workshop Settlement Purity

Status: PROVISIONAL

The shop currently expects workshop/goldsmith settlement to use the
REFERENCE rate corresponding to the purity of the jewelry/workshop job.

Examples:

15-Pae jewelry:
use the 15-Pae REFERENCE rate.

16-Pae jewelry:
use the 16-Pae REFERENCE rate.

Formula:

workshopSettlementMMK =
applicablePurityReferenceRatePerKyattha
× workshopMakingEquivalentYway
÷ 128

The applicable reference-rate purity must be stored in the workshop
settlement snapshot.

Do not hard-code all workshop settlements to 15 Pae or 16 Pae.

The selected reference-rate purity should be configurable for an
individual workshop job where necessary.

Because this rule is not yet fully confirmed by the owner, treat it as
PROVISIONAL rather than a permanent business constant.
