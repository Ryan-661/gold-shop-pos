# Proposed data model — design, not migrations

Use SQLite for the first workstation. Later mirror the same domain concepts in PostgreSQL through an explicit sync protocol. This list is a starting model to refine with actual workflows, indexes, constraints and migration tests.

No database, tables, or migrations exist in the current foundation. The type-only `LocalPersistencePort` is not a live adapter. Table names below describe domain concepts; names in the development request such as `gold_rates`, `products`, `pawn_items`, `audit_logs`, and `sync_queue` map to the more explicit quote, inventory, collateral, audit-event, and later outbox concepts here. Final schema names should be settled before the first migration.

## Core entities

| Area           | Candidate tables                                                                                         | Key constraints                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Identity       | branches, devices, users, roles, permissions, sessions                                                   | Scope writes to branch/device; active user required                                  |
| People         | customers, customer_identifiers, suppliers, workshops                                                    | Restrict personal data and retention                                                 |
| Configuration  | purity_grades, weight_rules, pricing_policies, gold_rate_quotes                                          | Version rules and rates; never rewrite used versions                                 |
| Shop inventory | inventory_items, inventory_movements, stock_counts, stock_count_lines                                    | Ownership = shop; movement trail preserves original input and exact canonical weight |
| Commerce       | sales, sale_lines, gold_purchases, purchase_lines, exchanges                                             | Link exchange legs; status/corrections; rate and pricing snapshots                   |
| Pawn           | pawn_contracts, pawn_collateral_items, pawn_events, pawn_payments, pawn_extensions, collateral_movements | Ownership = customer; append history and release evidence                            |
| Settlement     | payment_entries, cash_sessions, expenses                                                                 | Link payment to its business source, direction, method and reconciliation            |
| Operations     | repairs, workshop_jobs, stock_transfers                                                                  | Later phase, with custody history                                                    |
| Accountability | approval_events, audit_events, outbox_events                                                             | Actor, approver, reason, device, before/after or linked event                        |

## Transaction invariants

- All IDs are stable opaque IDs; branch-specific human invoice/pawn numbers are separate and unique. Decide the offline number allocation scheme before issuing tickets.
- An inventory item has an explicit owner classification and cannot be both a shop sale item and pawn collateral. Keep contractual custody and shop ownership distinct.
- Gold weight is exact at an agreed precision with original unit/value and conversion rule version; money is integer MMK or an approved exact type. Range checks prevent overflow and negative quantities where invalid.
- Rates and completed transaction snapshots are immutable. Store created-at UTC plus branch local business date/time zone. Model corrections as linked compensating records.
- A command writes its header, item and payment/loan movements, audit record, and later its outbox event inside one SQLite transaction. Enforce foreign keys and unique idempotency/receipt keys.
- Payment entries should make cash in/out explicit; reported pawn principal must not be confused with gold value or fee income.
- Attachments (photos/receipts) require stable references, integrity checking, backup coverage and access controls; avoid unprotected filesystem paths.

## Migration and sync policy

Use sequential, reviewed migrations; never edit an applied migration. Test migration from prior version using non-sensitive fixtures and verify rollback/recovery. A future outbox records durable, uniquely identified changes; server application must be idempotent. Sync conflict resolution and offline device permission expiry are still TBD. Until resolved, use one write-capable workstation per branch.

The first migration should wait for the exact stored weight representation, policy snapshots, ownership boundaries, approved receipt/ticket numbering, and privacy/retention requirements. Those decisions are listed in `open-questions.md`. Do not create placeholder financial tables that would later require rewriting completed records.
