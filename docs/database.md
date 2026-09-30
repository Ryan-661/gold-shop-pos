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

## Proposed keys and relationships

Every table should use a stable opaque primary key; human invoice and pawn numbers are separate branch-scoped unique values. The following are design relationships, not implemented migrations:

| Records                                                                                                  | Important foreign keys and retained evidence                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| users, roles, permissions, sessions, devices                                                             | User/role grants are branch scoped; session and device must be recorded with sensitive commands. Device revocation needs an offline policy.                                    |
| customers, customer_identifiers, suppliers, workshops                                                    | Customer identifiers are protected separately from list/search summaries; deletion and retention require legal review.                                                         |
| purity_grades, weight_rules, pricing_policies, gold_rate_quotes                                          | Referenced versions remain immutable. Quotes link branch, creator, optional approver, direction, purity and exact unit/amount.                                                 |
| inventory_items, inventory_movements                                                                     | Shop owner classification, branch/location and immutable movement source/target; movements link a transaction and actor. Pawn collateral is excluded.                          |
| sales, sale_lines, gold_purchases, purchase_lines, exchanges                                             | Lines link item and transaction; exchanges link one sale and one purchase. Each completed line retains exact rate, policy, inputs, breakdown, output and original measurement. |
| pawn_contracts, pawn_collateral_items, pawn_events, pawn_payments, pawn_extensions, collateral_movements | Customer ownership, custody location, original valuation and charge policy; payments/extensions/redemption/release append events. No overwriting due dates or balances.        |
| payment_entries, cash_sessions, expenses                                                                 | Direction, method, exact amount, source record, branch and staff; sensitive corrections require linked compensating entries.                                                   |
| repairs, workshop_jobs, stock_counts                                                                     | Related item/customer/workshop and branch; custody movements and count differences need review before adjustment.                                                              |
| approval_events, audit_events, outbox_events                                                             | Actor, approver, reason, branch, device, time and linked record; protected before/after references. Outbox is for the later sync release.                                      |

Apply foreign keys, uniqueness and idempotency constraints in SQLite transactions. Financial and custody records must not have a general hard-delete path. A void or reversal links to the original and retains both snapshots. No schema or migration has been created yet.

## Jewelry and workshop calculation records now represented in the domain

These are domain snapshots and schema guidance only; no tables, migrations or writes are added:

- Purpose-specific gold rates retain ID/version, `REFERENCE`/`SHOP_SELL`/`SHOP_BUY`, nominal purity definition snapshot, weight-standard ID/version/factors, exact MMK per one Kyattha, effective/created/captured timestamps, branch, source and staff. Keep purposes independently quoted; never fill a reference price from buy/sell by assumption. Earlier paired rate records remain unchanged.
- An item pricing breakdown retains item ID, formula version and separate physical-net, workshop-making-equivalent, shop-profit-equivalent and selling-equivalent weights. Each component carries its role, exact Yway fraction and standard. Physical inventory totals must read the physical component only. Pricing equivalents do not create inventory movements. Original scale measurements remain separate; no storage precision is chosen here.
- A workshop settlement calculation retains its ID, workshop/job/item IDs, making equivalent, complete reference-rate snapshot, formula version, exact calculated MMK, intended settlement UTC/business date/time zone and actor/branch/device context. It is not a posted payable or completed payment.
- Eventual completed settlements must additionally retain actual paid integer MMK, payment method, verified approval where required, and linked payment/audit/correction records. Fractional calculated MMK needs an approved rounding policy before a payment amount can be created. Multi-item settlement and partial-payment allocation remain open.

Exact fractions currently serialize as numerator/denominator strings. The future adapter must preserve those inputs and output losslessly with immutable referenced versions and atomic authorized writes. No current-rate update may recalculate a historical item breakdown or settlement. Existing generic measurement and completed transaction contracts are not migrated by this slice.

## Pawn calculation records now represented in the domain

`PawnContract.principalMmk` and `dueDate` represent original contract facts; `policySnapshot` contains the full original policy instead of only a charge-policy reference. Current principal and due date are derived from append-only events. Payments retain exact amounts, interest/principal allocations, before/after balances, cumulative/additional applicable months, policy snapshot, method lines and actor metadata. Extensions retain old/new due dates, linked payment, new-period snapshot, reason and approval reference. The current implementation is a pure in-memory ledger; the eventual adapter must enforce immutable events, unique IDs/sequences, protected updates and atomic audit/payment commits in SQLite. No actual writes or migration are part of this calculation slice.
