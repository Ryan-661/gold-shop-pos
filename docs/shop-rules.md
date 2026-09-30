# Gold Shop Operational Rules

> This document describes the real operating rules of the shop.
>
> Rules marked CONFIRMED may be implemented.
> Rules marked PROVISIONAL may be implemented as configurable defaults,
> but must remain changeable from application settings.
> Rules marked OPEN must not be guessed by developers or AI agents.

---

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

Status: PROVISIONAL DEFAULT

The current shop default is:

Monthly interest rate:
2%

Interest method:
simple interest

Standard pawn term:
6 months

Extension period:
6 months

Extension method:
fixed cycle

Partial principal payment:
allowed

Payment allocation:
interest first, then principal

Future interest:
calculated using remaining outstanding principal

These values must be configurable.

The current defaults must not be treated as permanent source-code constants.

---

# 10. Interest Calculation

Status: CONFIRMED FOR DEVELOPMENT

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

Status: CONFIRMED

The default extension model is FIXED CYCLE.

If the customer pays the required interest for the current pawn period,
the pawn may be extended for another standard period.

The extension must be calculated from the previous contractual due date,
not the date on which payment was actually made.

Example:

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

Final field names, formulas and required printed information remain OPEN.

---

# 24. Gold Weight

Status: CONFIRMED CONVERSIONS; PRECISION/ROUNDING OPEN

The application should support:

- Kyattha / Thar
- Pae
- Yway
- ခြမ်း (half Pae)
- grams

The owner-confirmed factors are documented in **Gold Weight Rules** below. That section supersedes the previous OPEN conversion status. Scale precision, display precision and business rounding remain OPEN; do not infer them from the conversion factors.

---

# 25. Gold Purity

Status: CONFIRMED NOMINAL GRADES; OPERATIONAL VALUATION OPEN

The owner-confirmed grades, fractions and mathematical displays are recorded in **Gold Purity Rules** below. Nominal grade and actual measured assay remain separate. Purity configuration must remain editable; assay applicability and operational pricing policy still require confirmation.

---

# 26. Sale Formula

Status: OPEN

The exact sale calculation is not yet confirmed.

Possible components include:

```text
Gold value
+ making charge
+ stone value
+ other charges
- discount
```

The exact rules, rounding order and worked examples must be confirmed before
checkout is enabled.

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
- rates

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

- scale precision
- weight rounding
- stone deductions
- solder/non-gold deductions
- purity valuation
- gold sale formula
- making charge formula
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

## Operations

- final allowed payment methods
- refund/reversal rules
- receipt numbering
- pawn numbering across offline devices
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

The recommended canonical stored weight is grams using exact decimal
representation.

Do not use unsafe JavaScript floating-point arithmetic for gold weight
calculations.

The system should preserve enough precision to exactly represent the
confirmed conversion standard.

## Display Units

The application must support displaying gold weight as:

- Kyattha (ကျပ်သား)
- Pae (ပဲ)
- Yway (ရွေး)
- ခြမ်း
- grams (ဂရမ်)

The same stored weight may be shown in traditional units or grams.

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

Status: PARTIALLY CONFIRMED

The primary gold-market rate is normally quoted for:

16 Pae pure gold
1 Kyattha
16.329325 grams

The system must support separate:

- shop buy rate
- shop sell rate

Every rate must include:

- rate ID
- base purity
- weight unit
- buy rate
- sell rate
- effective timestamp
- branch
- source
- staff/user
- optional note
- created timestamp

Historical transactions must preserve their rate snapshot.

Changing today's rate must never modify an old transaction.

## Lower-Purity Pricing

The architecture must support configurable pricing policies.

Supported methods should include:

1. Derived from 16-Pae base rate
2. Manually entered purity-specific rate
3. Derived rate with approved override

For proportional derivation:

derived rate =
base 16-Pae rate × exact purity fraction

Example:

15 Pae factor:
15 / 16

15 Pae 2 Yway factor:
122 / 128

This formula must not be forced on the shop until the owner confirms
that this is the pricing method used operationally.

Making charges, stone charges, discounts and other retail charges are
separate from the underlying gold-value calculation.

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

The exact purity-rate derivation policy remains OPEN.
