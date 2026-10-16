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

## Later owner-confirmed sequence direction

**CONFIRMED after PR #22's documentation acceptance:** sales receipts and pawn tickets use **separate continuous number sequences**. **Neither sequence resets when a new calendar year begins.** This settles document-type separation and continuity across years only. It does not select branch/device relationships, final uniqueness scopes or a gapless numbering policy. The three identity/reference concepts above and the protection of unknown historical references remain unchanged.

## Existing code facts

- [`RecordId`](../src/core/common.ts) is a string type described as a stable opaque ID. [`CompletedSale`](../src/core/gold/sale.ts) separates `id` and `receiptNumber`; [`PawnContract`](../src/core/gold/pawn.ts) separates `id` and `pawnNumber`.
- [`ReceiptViewModel`](../src/core/receipt.ts) separates `sourceRecordId` from required `humanNumber: string`. It describes display data, not allocation or uniqueness enforcement. Its required string must not be used to justify fabricated historical references; representation of missing historical numbers remains OPEN.
- [`AtomicBusinessCommit.humanNumberAllocation`](../src/services/ports.ts) is an optional string in a type-only port. Neither it nor the receipt printer port implements an allocator, counter, durable reservation, migration or printer. These types define no dedicated original-paper-reference contract.

## OPEN decisions

Exact prefixes, printed formats, starting values, padding, branch/device relationships, final counter/uniqueness scopes, allocation timing, retry/reprint/void behavior, gaps/reuse and restore safeguards remain OPEN. Document-type separation is now confirmed, not a choice of branch/device scope. Earlier branch-scoped schema guidance was an engineering proposal, not owner approval of allocation scope. Continuity across years does not resolve other recovery/reset questions or permit an annual reset.

For older/migrated records, final fields, import validation/provenance, missing/duplicate references and compatibility with required view-model fields still require review; do not infer behavior from the new-document direction. An original paper reference is not assumed unique. `PWN-2026-000123` in the pawn-ticket documentation remains illustrative, not an approved printed format, prefix, year component, starting value or padding. Its year-like segment does not imply an annual reset.

All examples here are synthetic: an older paper note might read `sample book / page 7 / line 2`; that spelling is not a field format. A new receipt's human reference remains “system-assigned; format OPEN,” independently of its opaque internal ID. No personal details or photographs are needed for this contract.

## Future acceptance cases — NOT EXECUTED

1. After allocation rules are approved, each new sales receipt and pawn ticket receives a unique automatic human reference, distinct in purpose from its stable internal ID.
2. Under a reviewed migration design, preserve a known synthetic paper note separately; an unknown original reference stays unknown, without inventing a paper reference or silently allocating a historical number.
3. Verify the remaining formats, branch/device scopes and retry, reprint, void, failure and restore behavior against their future approved rules. No additional allocation/gap/reuse behavior is chosen here; an annual reset is prohibited by the confirmed direction.
4. Verify rendering preserves the distinction between internal IDs, automatic human numbers and paper evidence without treating the current required `humanNumber` field as historical numbering authority.
5. Interleave synthetic new-sale and new-pawn allocations under the future approved allocation timing; verify independent sequence progress rather than a shared document-type counter. No starting value, padding, printed format or branch/device scope is selected by this case.
6. For each document type, cross a calendar-year boundary in a future controlled-clock scenario; verify that allocation continues its existing sequence rather than restarting for the new year. Calendar/clock implementation and test instants require the future approved design; this case chooses no timezone, rate-day or pawn-calendar policy.

These cases have not been run. Remaining [business-schema prerequisites](database.md#migration-and-sync-policy), privacy/retention, authorization, operational recovery and legal printing requirements remain unresolved. Approved exact-weight storage and manual-input rules are unchanged. Workshop workflow proposals remain unconfirmed; this decision settles no charges, settlement timing, checkout authority or financial rule. No application code, schema, migration, persistence, UI or printing changes are implemented. PR #22's documentation review was accepted at `1a8840f`; this later sequence-direction documentation review is accepted at `b8ae28f`, and allocation/migration implementation remains absent.

## Documentation review acceptance

**Historical PR #22 evidence, before the later sequence-direction decision.** The acceptance and checks below do not establish an implemented allocator or retroactively confirm the new direction at that earlier review.

- Independently reviewed the exact six-document pushed tree at `1a8840fe6cec39555f33f6e01bbda80730d15f7f` against the owner's decision and existing record, receipt and type-only allocation/printer contracts. No allocator or migration is implemented.
- Scoped formatting, working/staged whitespace checks and all 57 local link occurrences, including anchors, passed. Manual-input rules and the approved exact-weight storage contract remain unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #22. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. Future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #23 documentation review acceptance

- Independently reviewed the exact six-document pushed tree at `b8ae28ff0de94ac49d8623768038ee09b87db770` against the owner's decision for separate continuous sequences with no calendar-year reset. Formats, branch/device relationships, final scopes and allocation/recovery mechanics remain OPEN; no allocator is implemented.
- Scoped formatting, working/staged whitespace checks, 58 local link occurrences and 38 anchor occurrences passed. Manual-input and canonical-storage rules, existing code facts and all three historical PR #22 review bullets are unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #23. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. Future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.
