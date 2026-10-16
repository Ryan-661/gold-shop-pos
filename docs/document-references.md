# Document references — confirmed direction, implementation pending

[Shop rules](shop-rules.md#document-references--confirmed-direction) are authoritative. This records an owner decision, not a numbering allocator, migration or printing implementation. Financial writes remain disabled.

## CONFIRMED subset

The POS should automatically assign unique human reference numbers to **all new sales receipts and pawn tickets**, while preserving an **optional original paper reference** for older or migrated records. Keep these three concepts distinct:

| Concept                           | Meaning                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable opaque internal record ID  | Internal identity and relationships; not the human document number or paper reference.                                                                                     |
| Automatic human reference         | System-assigned unique reference for a new sales receipt or pawn ticket; exact format and allocation mechanics remain OPEN.                                                |
| Optional original paper reference | Evidence from an older/migrated record, such as a book/page/line or slip note, retained when known; not a newly allocated reference or a substitute for internal identity. |

Do not invent missing paper references or silently assign new historical numbers. Migration behavior is unimplemented. This decision does not extend automatic numbering policy to other document kinds.

## Existing code facts

- [`RecordId`](../src/core/common.ts) is a string type described as a stable opaque ID. [`CompletedSale`](../src/core/gold/sale.ts) separates `id` and `receiptNumber`; [`PawnContract`](../src/core/gold/pawn.ts) separates `id` and `pawnNumber`.
- [`ReceiptViewModel`](../src/core/receipt.ts) separates `sourceRecordId` from required `humanNumber: string`. It describes display data, not allocation or uniqueness enforcement. Its required string must not be used to justify fabricated historical references; representation of missing historical numbers remains OPEN.
- [`AtomicBusinessCommit.humanNumberAllocation`](../src/services/ports.ts) is an optional string in a type-only port. Neither it nor the receipt printer port implements an allocator, counter, durable reservation, migration or printer. These types define no dedicated original-paper-reference contract.

## OPEN decisions

Exact formats, prefixes, counter/uniqueness scopes (including document-kind, branch and device relationships), resets, allocation timing, retry/reprint/void handling, gaps/reuse rules and restore safeguards remain OPEN. No branch-scoped or shared sequence is selected. Earlier branch-scoped schema guidance was an engineering proposal, not owner approval of allocation scope.

For older/migrated records, final fields, import validation/provenance, missing/duplicate references and compatibility with required view-model fields still require review; do not infer behavior from the new-document direction. An original paper reference is not assumed unique. `PWN-2026-000123` in the pawn-ticket documentation is illustrative only, not an approved format, prefix, year/reset or counter rule.

All examples here are synthetic: an older paper note might read `sample book / page 7 / line 2`; that spelling is not a field format. A new receipt's human reference remains “system-assigned; format OPEN,” independently of its opaque internal ID. No personal details or photographs are needed for this contract.

## Future acceptance cases — NOT EXECUTED

1. After allocation rules are approved, each new sales receipt and pawn ticket receives a unique automatic human reference, distinct in purpose from its stable internal ID.
2. Under a reviewed migration design, preserve a known synthetic paper note separately; an unknown original reference stays unknown, without inventing a paper reference or silently allocating a historical number.
3. Verify formats/scopes/resets and retry, reprint, void, failure and restore behavior against their future approved rules. No expected allocation/reuse behavior is chosen here.
4. Verify rendering preserves the distinction between internal IDs, automatic human numbers and paper evidence without treating the current required `humanNumber` field as historical numbering authority.

These cases have not been run. Remaining [business-schema prerequisites](database.md#migration-and-sync-policy), privacy/retention, authorization, operational recovery and legal printing requirements remain unresolved. Approved exact-weight storage and manual-input rules are unchanged. Workshop workflow proposals remain unconfirmed; this decision settles no charges, settlement timing, checkout authority or financial rule. No application code, schema, migration, persistence, UI or printing changes are implemented. Documentation review accepted at `1a8840f`; allocation and migration implementation remain pending.

## Documentation review acceptance

- Independently reviewed the exact six-document pushed tree at `1a8840fe6cec39555f33f6e01bbda80730d15f7f` against the owner's decision and existing record, receipt and type-only allocation/printer contracts. No allocator or migration is implemented.
- Scoped formatting, working/staged whitespace checks and all 57 local link occurrences, including anchors, passed. Manual-input rules and the approved exact-weight storage contract remain unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #22. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. Future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.
