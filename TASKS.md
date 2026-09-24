# Tasks and decisions

A checkbox means implemented **and verified**, not merely described. Work on one small slice at a time.

## Owner decisions blocking real financial transactions

- [ ] Confirm official shop weight standard and exact kyattha/pae/yway/gram conversions, including how measurements are captured and rounded.
- [ ] Confirm purity grades, assay practice, and how each grade affects sale, buyback, and pawn valuations.
- [ ] Confirm sell/buy rate units, source and validity, pricing formulas, making/stone charges, deductions, discount authority, MMK rounding, and worked examples with expected totals.
- [ ] Confirm pawn loan limits, charge/interest rules, periods, partial payment allocation, extension, redemption, late fees, default/forfeiture procedure, and sample contracts/tickets.
- [ ] Confirm payment methods, split payment rules, refund/reversal rules, cashier cash counts, and who may approve exceptions.
- [ ] Confirm applicable Myanmar business, pawn, tax, identity, receipt, and data retention obligations with a qualified local adviser before live use.
- [ ] Confirm shop name, branch, storage codes, receipt/ticket languages, printer/scanner models, and backup destination/restore owner.

## Phase 1 — project foundation

- [x] Initialize Ionic React + Vite + strict TypeScript, lint, test, and build scripts.
- [x] Add English/Burmese translations, Unicode fonts, a language toggle, and responsive desktop/mobile navigation.
- [x] Add routes for Dashboard, Sales, Buy Gold, Exchange, Pawn, Inventory, Rates, Customers, Reports, Staff, Settings. Clearly label unfinished routes.
- [x] Define domain types and platform adapter interfaces; document how Windows SQLite will be accessed.
- [x] Set up Git, ignore secrets/data files, add sample environment configuration.

The foundation also includes placeholder routes for Suppliers, Workshop, Repairs, Payments, and Expenses. Local preview language persistence is **not** the final per-user preference. A headless Chrome smoke check verified the desktop sidebar, 390 px mobile layout, Burmese rendering, and language switch. No business action is enabled.

## Phase 2 — exact gold and money core

Foundation progress: integer MMK parsing/arithmetic and exact-rational validation have tests; purity, rate snapshots, ownership-separated inventory, and pawn history have typed models. The phase remains open because shop-approved conversions and calculators do not exist.

- [ ] Encode _confirmed_ weight conversion and display rules with worked-example tests.
- [ ] Define purity, rate quote and historical snapshot models; make calculations deterministic.
- [ ] Implement _confirmed_ sale, buyback, exchange and pawn calculators with edge case tests.
- [ ] Check overflow, negative/zero inputs, currency representation, and rounding boundaries.

## Phase 3 — durable local data and access control

- [ ] Add SQLite adapter and migrations for branches, users/roles, customers, rates, owned inventory, transactions, pawn collateral and payments.
- [ ] Add atomic append-only movements/ledger entries, audit events, and reversible correction flows.
- [ ] Add local login/session handling, role checks, manager approvals for enabled sensitive operations.
- [ ] Build encrypted or otherwise adequately protected automated local backup, restore workflow, and restore drill.

## Phase 4 — working single-workstation POS

- [ ] Rates, customers, shop inventory, barcodes/QR, sale and receipt.
- [ ] Buyback and exchange with correct ownership and cash/inventory movements.
- [ ] Pawn issue, collateral storage, payments, extensions, redemption, overdue listing, and tickets.
- [ ] Cash/MMQR/bank and split payments after shop rules are confirmed; basic reconciled reports.
- [ ] End-to-end tests and actual hardware checks for offline use, scanner, printer, power loss, permissions, backup and restore.

## Later releases

- [ ] Supplier, workshop, repairs, expenses, cashier shifts, stock count, photos, richer reports.
- [ ] Design and test sync protocol and conflicts; add API/PostgreSQL, authorized devices, owner dashboard, then mobile apps.
- [ ] Multi-branch stock transfers, advanced analytics, reminders, accounting integrations.

## Current next step

Review the foundation preview and obtain the owner decisions in `docs/open-questions.md`. Then implement one approved calculation slice with signed-off worked-example tests. Keep financial workflows non-operational until authorization, atomic local storage, printer, backup, and restore are verified.
