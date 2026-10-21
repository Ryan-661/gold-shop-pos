# Document references — confirmed rules and disconnected formatter

Current scoped implementation: [Jewelry Sale v1](jewelry-sale-v1.md) adds sales-only atomic allocation/retry evidence in an isolated synthetic lab (**technical review accepted at `3c85fb2`, with voucher follow-ups accepted at `3c823fa` and `e97acde`**). [Protected Backup & Restore v1](protected-backup-restore-v1.md) (**review pending**) adds fresh-profile restore and a durable continuity lock requiring owner reconciliation before new numbering or writes proceed. Normal profiles retain disabled financial posting. Pawn issuance and multi-device recovery remain unavailable. Earlier formatter/contract acceptance below is historical and does not certify this new allocator, finalization or deployment. Current absence claims below apply to the historical baseline, superseded only for these isolated capabilities.

[Shop rules](shop-rules.md#document-references--confirmed-direction) are authoritative. This records owner decisions and a disconnected pure formatter, not a numbering allocator, migration or printing implementation. Financial writes remain disabled.

The focused [allocation and retry contract](document-reference-allocation.md) is an **ENGINEERING PROPOSAL, documentation review accepted at `3d032a0`; NOT IMPLEMENTED**. It covers future atomic finalization/number/retry evidence, printing after commit and incomplete-history safeguards; it changes no confirmed shop rule or business-schema prerequisite.

## CONFIRMED subset

The POS should automatically assign unique human reference numbers to **all new sales receipts and pawn tickets**, while preserving an **optional original paper reference** for older or migrated records. Keep these three concepts distinct:

| Concept                           | Meaning                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable opaque internal record ID  | Internal identity and relationships; not the human document number or paper reference.                                                                                     |
| Automatic human reference         | System-assigned unique reference for a new sales receipt or pawn ticket; initial-branch format confirmed below; allocation mechanics remain OPEN.                          |
| Optional original paper reference | Evidence from an older/migrated record, such as a book/page/line or slip note, retained when known; not a newly allocated reference or a substitute for internal identity. |

Do not invent missing paper references or silently assign new historical numbers. Migration behavior is unimplemented. This decision does not extend automatic numbering policy to other document kinds.

## Later owner-confirmed sequence direction

**CONFIRMED after PR #22's documentation acceptance:** sales receipts and pawn tickets use **separate continuous number sequences**. **Neither sequence resets when a new calendar year begins.** This settles document-type separation and continuity across years only. That sequence decision alone selected no branch/device relationships, final uniqueness scopes or gapless policy; the later initial-branch ownership decision is recorded separately below. The three identity/reference concepts above and the protection of unknown historical references remain unchanged.

## Later owner-confirmed assignment timing

**CONFIRMED after PR #23's documentation acceptance:** assign official receipt and pawn ticket numbers **only when a sale or new pawn contract is finalized and saved**. Drafts and price previews receive no official numbers. Drafts may have opaque internal IDs. For pawn, the assignment point is finalizing the new contract, **not waiting until redemption**.

Successful finalization retains the official number with the saved record. Preserve the existing atomic-write requirement: finalized record and official number allocation must commit together, with related business evidence under the existing transaction contract. Do not save the finalized record first and assign its number through a separate post-commit write. This is confirmed business timing and an existing storage invariant, not an implemented allocator or permission to enable writes.

Unused reservation handling, failed attempts, gaps, retries, uncertain commit outcomes, reprints, void authority and restore recovery remain OPEN. The assignment point alone chose no reuse policy; permanent retention of numbers actually attached to finalized, saved records is separately confirmed below. It does not prove that failed attempts never consume counter values or promise gapless numbering. Reservation and commit/recovery mechanics need their own reviewed design.

## Later owner-confirmed official-number retention

**CONFIRMED after PR #24's documentation acceptance:** once an official sales-receipt or pawn-ticket number is attached to a **finalized, saved record**, retain that association **permanently**. Never reassign that official number to a different record. A later reversal or authorized void does **not** release the number for reuse.

This retains completed-record immutability and linked correction/reversal history; it does not grant void/reversal authority or decide numbering for reversal documents or other document kinds. Unused reservations, failed attempts, uncertain commit outcomes, retries, gaps and recovery mechanics remain OPEN. Do not infer gapless numbering or that failed attempts consume no counter values. Final uniqueness scopes remain OPEN; the future implementation must enforce the prohibition within the eventual approved scope, without selecting one here.

Future restore safeguards must respect the association rule, but no recovery strategy or guarantee is implemented. Permanent number association is **not approval of indefinite retention of customer personal data**; privacy/retention decisions and implementation remain OPEN. No allocator, void flow, schema or persistence mechanism is implemented.

## Later owner-approved initial scope and branch ownership

**CONFIRMED after PR #25's documentation acceptance:** the first usable release serves **one shop branch**, retaining the existing plan for **one Windows workstation handling financial writes**, offline local operation and tested backup/restore before live use. That branch owns its separate continuous sales-receipt and pawn-ticket sequences.

Replacing the workstation must preserve branch identity, existing number-to-record associations and sequence history/continuity. A computer replacement does not establish a new branch or authorize restarting its sequences. This approves scope and ownership, not an allocator, operational deployment or implemented handover/recovery. Financial writes remain disabled until all existing operational prerequisites are satisfied.

Actual branch identity/codes and final uniqueness constraints remain OPEN; the later approved document formats, initial starting value and padding are recorded below. Future multi-branch numbering relationships, multiple-device allocation/synchronization, device authority and replacement/handover/recovery mechanics remain OPEN or deferred. No branch prefix, per-device counter, globally shared counter or recovery algorithm is chosen. Restoring a backup alone does not guarantee continuity or prevent reuse.

## Later owner-approved document-reference formats

**CONFIRMED after PR #26's documentation acceptance:** for new finalized, saved sales receipts and new pawn contracts at the initial branch, use **`SALE-000001`** and **`PAWN-000001`**, respectively. Each newly established sequence starts at **1**. The separate continuous decimal counters have a **minimum of six digits**, padded with leading zeros; they grow beyond six digits when necessary and must **never wrap or truncate**. Starting at 1 applies only to initial establishment: year changes, workstation replacement, reinstallation and recovery must not restart an existing branch's sequence.

This decision applies only to these new document types at the initial branch, not other document types or future branches. Preserve atomic assignment with finalization/save, unnumbered drafts/previews, permanent record associations after reversal/authorized void, separate opaque IDs and optional known historical paper references. Do not renumber old records or invent missing references. Earlier illustrative formats are historical, not approved alternatives.

Counter storage/resource limits, actual branch identity/codes, final uniqueness constraints, reservations, gaps, failed/uncertain attempts, retries, reprints, void authority, migration, handover and recovery safeguards remain OPEN. No gapless or unlimited-capacity guarantee, allocator, printing or recovery implementation is approved.

### Synthetic future format examples — NOT EXECUTED

| Counter | Sales receipt | Pawn ticket  |
| ------- | ------------- | ------------ |
| 1       | SALE-000001   | PAWN-000001  |
| 2       | SALE-000002   | PAWN-000002  |
| 999999  | SALE-999999   | PAWN-999999  |
| 1000000 | SALE-1000000  | PAWN-1000000 |

These remain future allocator acceptance examples, not allocated numbers. Pure formatter tests cover the four supplied counters' string outputs separately; they do not execute finalization, uniqueness, retries, sequence continuity or restore acceptance. Future reviewed checks must preserve these formats and reject wrap/truncation without assuming unlimited storage capacity; existing-branch sequences must not restart on year change, replacement, reinstallation or recovery. Failure and capacity-handling mechanics remain OPEN.

## Existing code facts

- [`RecordId`](../src/core/common.ts) is a string type described as a stable opaque ID. [`CompletedSale`](../src/core/gold/sale.ts) separates `id` and `receiptNumber`; [`PawnContract`](../src/core/gold/pawn.ts) separates `id` and `pawnNumber`.
- [`ReceiptViewModel`](../src/core/receipt.ts) separates `sourceRecordId` from required `humanNumber: string`. It describes display data, not allocation or uniqueness enforcement. Its required string must not be used to justify fabricated historical references; representation of missing historical numbers remains OPEN.
- [`AtomicBusinessCommit.humanNumberAllocation`](../src/services/ports.ts) is an optional string in a type-only port. Neither it nor the receipt printer port implements an allocator, counter, durable reservation, migration or printer. These types define no dedicated original-paper-reference contract.

## Pure formatter — technical review accepted

[`formatDocumentReference(kind, counter)`](../src/core/documentReference.ts) is a disconnected pure helper. Its public `DocumentReferenceKind` supports only `"sale"` and `"pawn_ticket"`; the counter must be a primitive `bigint` strictly greater than zero. It returns `SALE-` or `PAWN-` plus the decimal counter, padded to a minimum of six digits and preserving every digit beyond six without passing through JavaScript Number. Invalid runtime arguments fail with the fixed `invalid_document_reference` error, without inspecting/stringifying invalid values or invoking ordinary getters/conversion hooks.

The [focused tests](../src/core/documentReference.test.ts) cover both kinds at 1, 2, 999999 and 1000000, exact counters above Number.MAX_SAFE_INTEGER, repeatable output and runtime rejection, including throwing getters/hooks. Fresh validation passed 69 focused tests and 1,714 repository tests (46 files), typecheck, lint and build on Node 24.20.0 / npm 11.19.0. Repository `format:check` failed on 53 unchanged baseline files proven CRLF-only by a read-only HEAD/Prettier comparison; no unrelated normalization was performed. Scoped formatter/test/document formatting passes. See [TASKS validation evidence](../TASKS.md#current-next-step); technical review accepted at `0720b74`. Formatting is the only implemented capability: callers supply the counter. The helper allocates, reserves and increments nothing, maintains no sequence state, selects no branch, saves/prints nothing and is not connected to application workflows. It adds no parser or storage/recovery mechanism.

Counter storage/resource limits, allocation, final uniqueness constraints, retries, reprints, authority and recovery remain OPEN. Tested finite counters do not promise unlimited capacity or gapless numbering. All future operational cases below remain NOT EXECUTED; existing confirmed business rules and disabled financial writes are unchanged.

## OPEN decisions

Actual branch identity/codes, final uniqueness constraints, counter storage/resource limits, future multi-branch numbering relationships, detailed branch/device allocation, synchronization, device authority, replacement/handover mechanics, unused reservation/allocation handling, failed attempts, uncertain commit outcomes, retries, reprints, void/reversal authority, gaps and restore safeguards remain OPEN. Reassignment of an official number already attached to a finalized, saved record is prohibited; unused reservations remain a distinct unresolved case. Atomic finalization assignment, document-type separation and continuity without annual reset remain confirmed. Initial branch ownership is now confirmed separately above; it does not settle final uniqueness constraints, detailed allocation relationships or a recovery strategy. Earlier branch-scoped schema guidance selects no final schema or allocator. Other recovery/reset questions remain unresolved and cannot permit an annual reset or release an attached number.

For older/migrated records, final fields, import validation/provenance, missing/duplicate references and compatibility with required view-model fields still require review; do not infer behavior from the new-document direction. An original paper reference is not assumed unique. The earlier `PWN-2026-000123` in the pawn-ticket documentation remains a historical illustration, not an approved printed format, prefix, year component, starting value or padding. Its year-like segment does not imply an annual reset.

All examples here are synthetic: an older paper note might read `sample book / page 7 / line 2`; that spelling is not a field format. New initial-branch references follow the approved `SALE-`/`PAWN-` formats above, independently of opaque internal IDs. No personal details or photographs are needed for this contract.

## Future acceptance cases — NOT EXECUTED

1. After allocation mechanics are approved, each successfully finalized-and-saved new sale or pawn contract retains its unique automatic human receipt/ticket reference, distinct in purpose from its stable internal ID.
2. Under a reviewed migration design, preserve a known synthetic paper note separately; an unknown original reference stays unknown, without inventing a paper reference or silently allocating a historical number.
3. Verify the approved formats above, detailed/future branch/device allocation relationships and final uniqueness constraints, plus retry, reprint, void, failure and restore behavior against future approved rules. Unused reservation/failed-attempt handling remains unresolved; annual reset and reassignment of numbers attached to finalized, saved records are prohibited.
4. Verify rendering preserves the distinction between internal IDs, automatic human numbers and paper evidence without treating the current required `humanNumber` field as historical numbering authority.
5. Interleave synthetic new-sale and new-pawn allocations at the confirmed finalization-and-save point using future approved allocation mechanics; verify independent sequence progress rather than a shared document-type counter. Apply the later approved initial-branch formats/start/padding above; this case selects no detailed branch/device allocation mechanism or final uniqueness constraint.
6. For each document type, cross a calendar-year boundary in a future controlled-clock scenario; verify that allocation continues its existing sequence rather than restarting for the new year. Calendar/clock implementation and test instants require the future approved design; this case chooses no timezone, rate-day or pawn-calendar policy.
7. Create, hold and edit synthetic sale/new-pawn-contract drafts and run price previews; verify no official receipt/ticket number is assigned. An opaque internal draft ID may exist without an official number.
8. Successfully finalize and save a synthetic sale and a new pawn contract; verify each saved record retains its assigned official number and that the finalized record/number allocation commit atomically. A separate post-commit number write does not satisfy this case; pawn assignment must not wait for redemption. This supplies no failed-attempt counter-consumption, gap or unused-reservation policy; the retention rule applies to numbers actually attached to the saved records.
9. For each document type, start with a finalized, saved synthetic record and its official number. When a future authorized reversal/void workflow exists, verify the original association remains unchanged and correction/reversal history remains linked. This case grants no authority or numbering rule for the reversal/void document.
10. Under the eventual approved uniqueness scope, attempt to assign that attached official number to a different record, including after the original record's future authorized reversal/void; require rejection and preservation of the original association. No prefix, scope, unused-reservation reuse or recovery algorithm is selected by this case.
11. For the future first usable release, verify one shop branch owns both separate continuous document sequences and only the planned single Windows workstation handles financial writes in offline local operation after existing operational prerequisites, including tested backup/restore, are satisfied. Choose actual branch identity/codes and final allocation constraints only through their future review.
12. Under a future reviewed workstation replacement/handover procedure, verify the same branch identity, existing number-to-record associations and sequence history/continuity survive replacing the computer; reject treating replacement as a new branch or permission to restart either sequence. This case chooses no recovery algorithm and does not assume restoring a backup alone prevents reuse or guarantees continuity.

These cases have not been run. Remaining [business-schema prerequisites](database.md#migration-and-sync-policy), privacy/retention, authorization, operational recovery and legal printing requirements remain unresolved. Approved exact-weight storage and manual-input rules are unchanged. Workshop workflow proposals remain unconfirmed; this decision settles no charges, settlement timing, checkout authority or financial rule. Only the disconnected pure formatter and its focused tests are implemented; no application workflow, allocator, schema, migration, persistence, UI or printing is connected. Historical PR #22/#23/#24 documentation reviews were accepted at `1a8840f`/`b8ae28f`/`fe5b83c`; PR #25's retention-rule documentation review was accepted at `9c7f3bb`. PR #26's initial-scope/branch-ownership documentation review was accepted at `c9549c1`. PR #27's format documentation review was accepted at `f070576c`; those accepted decisions and evidence remain historical. Pure formatter technical review is accepted at `0720b74`; operational allocation, handover and recovery controls remain unimplemented.

## Documentation review acceptance

**Historical PR #22 evidence, before the later sequence-direction decision.** The acceptance and checks below do not establish an implemented allocator or retroactively confirm the new direction at that earlier review.

- Independently reviewed the exact six-document pushed tree at `1a8840fe6cec39555f33f6e01bbda80730d15f7f` against the owner's decision and existing record, receipt and type-only allocation/printer contracts. No allocator or migration is implemented.
- Scoped formatting, working/staged whitespace checks and all 57 local link occurrences, including anchors, passed. Manual-input rules and the approved exact-weight storage contract remain unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #22. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. Future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #23 documentation review acceptance

**Historical evidence before the later assignment-timing decision.** This review accepted sequence direction; it did not establish finalization timing or implement allocation. Its acceptance and validation below are retained unchanged.

- Independently reviewed the exact six-document pushed tree at `b8ae28ff0de94ac49d8623768038ee09b87db770` against the owner's decision for separate continuous sequences with no calendar-year reset. Formats, branch/device relationships, final scopes and allocation/recovery mechanics remain OPEN; no allocator is implemented.
- Scoped formatting, working/staged whitespace checks, 58 local link occurrences and 38 anchor occurrences passed. Manual-input and canonical-storage rules, existing code facts and all three historical PR #22 review bullets are unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #23. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. Future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #24 documentation review acceptance

**Historical evidence before the later official-number retention decision.** Its acceptance and validation below are preserved; they did not confirm the new retention rule at that earlier review or implement an allocator.

- Independently reviewed the exact six-document pushed tree at `fe5b83c03fd37640a5248df8706816261f12f968` against the owner's finalization-and-save assignment decision and the existing atomic-write requirement. Counter mechanics and recovery behavior remain OPEN; no allocator or operational write is implemented.
- Scoped formatting, working/staged whitespace checks, 60 local link occurrences and 40 anchor occurrences passed. Weight rules, identity/reference distinctions, sequence direction, existing code facts and all six historical PR #22/#23 review bullets are unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #24. This closeout changes only TASKS and this document; no application tests, builds, native smokes or audit were rerun. All eight future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #25 documentation review acceptance

- Independently reviewed the exact six-document pushed tree at `9c7f3bb8bac0a0fbc02b8456a47f8ae191b4cc63` against the owner's decision to retain official numbers permanently with finalized, saved records and prohibit reassignment. Unused reservations, recovery, authority and customer-data retention remain OPEN; no allocator or operational write is implemented.
- Scoped formatting, working/staged whitespace checks, 62 local link occurrences and 42 anchor occurrences passed. Weight rules, identity distinctions, sequence direction, confirmed atomic assignment text, existing code facts and all nine historical review bullets are unchanged.
- The owner authorized recording documentation acceptance and a normal merge of PR #25. This closeout changes only TASKS and this document; no application checks, tests, builds, native smokes or audit were rerun. All ten future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #26 documentation review acceptance

- Independently reviewed the exact seven-document pushed tree at `c9549c12934bf4e7d2b0569c450c77b3d5ea5485` against the owner's one-branch initial scope, branch ownership of sequences and workstation-continuity direction. Detailed allocation, identity, uniqueness and recovery remain OPEN; no allocator, deployment or handover/recovery control is implemented.
- Scoped formatting, working/staged whitespace checks, 66 local link occurrences and 45 anchor occurrences passed. Weight rules, identity distinctions, assignment/retention contracts, existing code facts, all four historical review sections and 12 historical review bullets are preserved.
- The owner authorized recording documentation acceptance and a normal merge of PR #26. This closeout changes only TASKS and this document; no application checks, tests, builds, native smokes or audit were rerun. All 12 future acceptance cases remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #27 documentation review acceptance

- Independently reviewed the exact seven-document pushed tree at `f070576c2cdeb445bc97b03f5dafd7122997c40c` against the owner's approved `SALE-`/`PAWN-` formats, initial start at 1, minimum six-digit padding and growth without wrap/truncation or restarting existing sequences. Detailed allocation, identity, uniqueness, resource limits and recovery remain OPEN; no allocator or operational write is implemented.
- Scoped formatting, working/staged whitespace checks, 69 local link occurrences and 48 anchor occurrences passed. Weight rules, identity distinctions, assignment/retention contracts, existing code facts, all five historical review sections and 15 historical review bullets are preserved. The four literal synthetic format rows were checked as documentation, not executed allocator acceptance tests.
- The owner authorized recording documentation acceptance and a normal merge of PR #27. This closeout changes only TASKS and this document; no application checks, tests, builds, native smokes or audit were rerun. All 12 future numbering cases and four future format examples remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no next milestone starts here.

## PR #28 technical review acceptance

- Independently reviewed the exact four-file pushed tree at `0720b74a7ac6369e0a4766c2d58c585a6953c2ab`. The pure helper enforces supported primitive kinds and positive primitive bigint counters, preserves exact decimal digits with minimum six-digit padding and rejects invalid values without ordinary getter/conversion-hook invocation. It remains disconnected and establishes no allocation, uniqueness, sequence, finalization or recovery capability.
- Independent Linux / Node 24.19.0 validation passed 69 focused tests, 1,714 full-suite tests across 46 files, 878 additional exact-format cases and 112 invalid-input cases with zero hook calls, typecheck, lint, build, full formatting in the LF checkout, whitespace and 25 local links / 13 anchors. This runtime evidence is distinct from the author's Node 24.20.0 validation. All 53 reported baseline formatting paths were unchanged; the author's Windows CRLF-only repository-format failure remains recorded, not retroactively passed. All six PR #22-#27 review sections / 18 review bullets, 77 previously checked TASKS entries and confirmed/open contracts were preserved.
- The owner authorized recording technical acceptance and a normal merge of PR #28. This closeout changes only TASKS and this document; scoped documentation formatting, whitespace, link/anchor and preservation checks are repeated, with no application tests, builds, native smokes or audit rerun. All 12 future operational cases and four future allocator examples remain NOT EXECUTED, workshop proposals remain unconfirmed, financial writes remain disabled and no allocator or next milestone starts here.
