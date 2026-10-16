# Feature scope

The checkboxes and release phases in `../TASKS.md` control implementation order. This document describes intended behavior, not completed functionality.

`shop-rules.md` is the primary source for confirmed real-shop rules. The confirmed components below do not authorize live checkout or settle the OPEN charges, rounding and approval questions in `open-questions.md`.

Current UI status: Sales opens an interactive bilingual Jewelry Price Preview using temporary unsaved rates and item inputs. It displays only the exact confirmed gold-based component, not a checkout total or transaction. Dashboard and Pawn are non-operational overviews; Inventory, Customers and Suppliers have read-only list and detail layouts with no connected data. No count, balance, payment, pawn or sale shown in the preview represents a live shop record.

## Operational modules

| Module           | Intended behavior                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard        | Sales, payments, gold in/out, active pawn principal and due items; identify last update time                                                   |
| Rates            | Independently entered quotes by purity and purpose: REFERENCE, SHOP_SELL or SHOP_BUY; exact MMK/Kyattha, versioned basis and immutable history |
| Inventory        | Shop-owned jewelry, bars, used and scrap gold; weight, purity, category, design, cost, location, barcode/QR, optional photos and counts        |
| Sales            | Scan owned item, price from approved rate/rules, show breakdown, collect payment, issue receipt; return/void via linked reversal               |
| Buy Gold         | Identify customer, assess and weigh item, apply shop buy rules, pay out, receive shop-owned used/scrap stock                                   |
| Exchange         | Link a new sale and customer gold purchase; settle difference, including a shop payout if applicable; record both stock movements              |
| Pawn             | Issue loan against separately stored customer-owned collateral; ticket, payments, due items, extensions, redemption, release and full history  |
| Customers        | Search by permitted identifiers; sales, buyback, exchange, pawn and repair history; restrict sensitive identity fields                         |
| Payments/Cashier | Cash, MMQR, bank, card or credit only where enabled; mixed payments and reconciliation; shifts later                                           |
| Reports          | Sales, gold movement by ownership and purity, outstanding pawn principal, charges actually received, expenses, cash and stock differences      |
| Staff            | Roles, session/device access, approvals, immutable audit history                                                                               |
| Later operations | Suppliers, workshop/goldsmith, repairs, expenses, photo workflow, stock transfers, reminders, analytics                                        |

## Key acceptance scenarios

- The Jewelry Price Preview starts at 15 Pae, supports 16 Pae, retains separate temporary SHOP_SELL entries per purity in component memory, and never derives one from the other. It accepts whole Kyattha/Pae/Yway physical counts and nonnegative exact-decimal making/profit equivalents. It shows physical and selling-equivalent Yway separately and an exact rational MMK gold-based component with no rounding or save action. Validation and English/Burmese labels are visible in the form; this preview does not implement live rate-entry policy or the separately confirmed manual-input precision limits below.
- Numeric preview fields accept Myanmar and Western digits, retaining the original displayed text while normalizing only digits at the model boundary. Exact prices and traditional-unit results use grouped whole values, complete terminating decimals or exact fractions for repeating values; they introduce no approximation or settlement rounding. Visible rate labels say temporary selling rate in each language; the domain still uses the selected purity's independent SHOP_SELL quote. Language switching preserves inputs/results. Implementation review accepted at `eb1e6a4`; the later manual-input decision below does not imply enforcement, and database precision, financial rounding and receipt conventions remain OPEN.
- Optional physical grams: lazy-loaded Display Settings at `/settings` and the preview quick switch share an accessible ON/OFF device preference (ordinary default ON). Only that nonfinancial preference is persisted; draft rates/inputs/results remain unsaved. Toggle changes preserve the current draft, errors, result, independent purity rates and language. Missing/invalid/unavailable storage safely defaults ON; failed writes keep the in-memory switch usable. Converted physical net gold uses its captured standard and displays nearest 0.001 g with exact halves up, prefixed `≈`, with accessible complete exact details. Making/profit/selling equivalents remain separate. 11 Yway shows `≈ 1.403 g` / exact `1.4033013671875 g`; 20 Kyattha shows `≈ 326.587 g` / exact `326.5865 g`. The 15-Pae `937,500 MMK` / 15 selling-equivalent Yway example is unchanged in both toggle states. No gram entry, scale integration, business settings authority, storage precision or settlement rounding is implemented. Implementation review accepted at `59cf724`; financial writes stay disabled.
- Jewelry defaults configurably to 15 Pae, while 16 Pae remains actively supported. The 15-Pae commercial quote is entered independently and is not automatically calculated as 15/16 of the 16-Pae quote. Other configured grades remain possible.
- Physical/net gold excludes stones and non-gold materials. Item-specific workshop and profit Yway equivalents are pricing additions, not global flat charges or physical stock. For the confirmed ring, 11 physical + 3 workshop + 1 profit = 15 selling-equivalent Yway (1 Pae 7 Yway), while inventory remains 11 Yway.
- Customer gold-based pricing uses the SHOP_SELL rate for the item's purity × selling-equivalent Yway / 128. Final stone/other charges, discounts, fees, rounding and checkout/payment rules remain OPEN; a making equivalent must not be counted twice.
- Workshop making equivalent is settled in MMK using the applicable REFERENCE rate × making-equivalent Yway / 128. Preserve the exact used reference snapshot so a later quote change cannot affect the settlement. Matching that reference's purity to job purity remains PROVISIONAL and configurable per job where necessary.
- Pawn defaults are configurably 2% simple interest per month and a six-month initial term. Payments satisfy accrued interest first, then reduce principal; future interest uses reduced principal. Fixed-cycle extension starts from the previous contractual due date. The proposed six-month default extension length remains PROVISIONAL; month-count, rounding, month-end and exception rules remain OPEN.

- A completed sale decreases exactly one shop-owned item, records a rate snapshot, creates payment entries, and prints a reproducible receipt. A retry cannot create a duplicate sale.
- A buyback increases shop-owned used/scrap stock only after the purchase/payment transaction succeeds.
- An exchange writes both legs and the settlement as one linked, atomic operation; a failed leg rolls everything back.
- A pawn creates customer-owned collateral in a physical storage location, records a loan disbursement and ticket, and does not raise shop-owned stock.
- Partial payments and extensions append history. Redemption calculates the amount from the confirmed policy, requires full settlement and authorized release, and records the staff member handing over the item.
- A rate changed at noon has no effect on earlier receipts or pawn valuations. A stock count reports item and weight differences without automatically adjusting ownership.
- Disconnected Windows checkout continues after the local system is ready; a future mobile client only writes offline when its conflict and authorization design is approved.
- Every visible screen and print template supports English/Burmese where specified; Unicode search/input remains usable.

## Confirmed manual source inputs - implementation pending

The owner confirms physical gram readings up to three decimal places, physical Kyattha/Pae/Yway in 0.1-Yway steps, making equivalents in 0.01-Yway steps and profit equivalents in 0.1-Yway steps. [Shop rules](shop-rules.md#manual-weight-input--confirmed) are authoritative and include concise FUTURE examples marked **NOT EXECUTED**. A later separately authorized implementation must reject invalid manual entries without rounding them into compliance, retain original text/unit and exact conversion evidence, and keep converted traditional values/totals/history exact even when they require more precision.

Current Preview still accepts whole physical components, has no gram-entry mode and accepts nonnegative exact-decimal making/profit values without these step checks. General exact constructors and the whole-component conversion API remain unchanged. Making/profit remain pricing weights separate from physical inventory; the grams toggle remains presentation-only. These decisions add no syntax restrictions, range caps, permissions, settings mechanism, automatic scale capture or calibration claims, and choose no database/storage precision, financial rounding or settlement rule. No enforcement, UI, translation or database change is implemented here; financial writes remain disabled.

## Status and labels

Inventory items and pawn collateral have separate lifecycles. Shop inventory states such as in stock, reserved, sold, with goldsmith, under repair, transferred and scrap are examples; transition/approval rules remain OPEN. **PROVISIONAL pawn lifecycle design:** ACTIVE, OVERDUE, REDEEMED and CLOSED, with payment/extension events recorded separately. Append-only payment/extension history is confirmed; the final state machine is not. **SUPERSEDED:** the earlier “closed/defaulted” shorthand must not be read as approving a DEFAULTED state, forfeiture or disposal policy. Those rules remain OPEN. State changes must be explicit and audited.
