# Feature scope

The checkboxes and release phases in `../TASKS.md` control implementation order. This document describes intended behavior, not completed functionality.

Current UI status: Dashboard and Pawn are non-operational overviews; Inventory, Customers and Suppliers have read-only list and detail layouts with no connected data. No count, balance, payment, pawn or sale shown in the preview represents a live shop record.

## Operational modules

| Module           | Intended behavior                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard        | Sales, payments, gold in/out, active pawn principal and due items; identify last update time                                                  |
| Rates            | Separate shop buy/sell quotes by purity and unit; history and immutable transaction snapshots                                                 |
| Inventory        | Shop-owned jewelry, bars, used and scrap gold; weight, purity, category, design, cost, location, barcode/QR, optional photos and counts       |
| Sales            | Scan owned item, price from approved rate/rules, show breakdown, collect payment, issue receipt; return/void via linked reversal              |
| Buy Gold         | Identify customer, assess and weigh item, apply shop buy rules, pay out, receive shop-owned used/scrap stock                                  |
| Exchange         | Link a new sale and customer gold purchase; settle difference, including a shop payout if applicable; record both stock movements             |
| Pawn             | Issue loan against separately stored customer-owned collateral; ticket, payments, due items, extensions, redemption, release and full history |
| Customers        | Search by permitted identifiers; sales, buyback, exchange, pawn and repair history; restrict sensitive identity fields                        |
| Payments/Cashier | Cash, MMQR, bank, card or credit only where enabled; mixed payments and reconciliation; shifts later                                          |
| Reports          | Sales, gold movement by ownership and purity, outstanding pawn principal, charges actually received, expenses, cash and stock differences     |
| Staff            | Roles, session/device access, approvals, immutable audit history                                                                              |
| Later operations | Suppliers, workshop/goldsmith, repairs, expenses, photo workflow, stock transfers, reminders, analytics                                       |

## Key acceptance scenarios

- A completed sale decreases exactly one shop-owned item, records a rate snapshot, creates payment entries, and prints a reproducible receipt. A retry cannot create a duplicate sale.
- A buyback increases shop-owned used/scrap stock only after the purchase/payment transaction succeeds.
- An exchange writes both legs and the settlement as one linked, atomic operation; a failed leg rolls everything back.
- A pawn creates customer-owned collateral in a physical storage location, records a loan disbursement and ticket, and does not raise shop-owned stock.
- Partial payments and extensions append history. Redemption calculates the amount from the confirmed policy, requires full settlement and authorized release, and records the staff member handing over the item.
- A rate changed at noon has no effect on earlier receipts or pawn valuations. A stock count reports item and weight differences without automatically adjusting ownership.
- Disconnected Windows checkout continues after the local system is ready; a future mobile client only writes offline when its conflict and authorization design is approved.
- Every visible screen and print template supports English/Burmese where specified; Unicode search/input remains usable.

## Status and labels

Inventory items and pawn collateral have separate lifecycles. Example shop statuses: in stock, reserved, sold, with goldsmith, under repair, transferred, scrap. Pawn contract states: active, overdue, redeemed, closed/defaulted subject to confirmed policy. “Partially paid” and “extended” describe history; they do not replace the active/overdue/terminal contract status. State changes must be explicit and audited.
