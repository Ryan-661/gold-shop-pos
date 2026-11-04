# Stocktaking v1

One capability implementation PR, including requirements and validation; review pending. No live activation, opening-data entry or cutover.

## CONFIRMED rules and approval source

The owner supplied the six approved rules in the current Codex conversation handoff. The owner reports the earlier reply was “approve but…”; that qualification concerned repetitive passphrase entry, subsequently resolved by Owner Session v1. **This conversation handoff is the recorded source**, not wording independently recovered from a repository file.

1. Existing owner only, through the later trusted active owner-session boundary for routine counting/finalization; no per-action passphrase field.
2. Count available registered retail pieces, excluding customer pawn collateral and shop-owned used-gold holding.
3. Capture the complete expected list at start. Relevant intervening stock changes preserve old observations but require a fresh count before finalization. Never refresh its baseline silently.
4. Record found, missing, unexpected and duplicate scans by code. Unknown pieces remain unidentified until verified; scanning never registers inventory and duplicates never add found pieces.
5. Save an immutable discrepancy report with no automatic write-offs, additions, weight/ownership changes or cash adjustments. Counting grants no correction authority.
6. Include bilingual history/report printing and protected backup/recovery in this capability.

These are also recorded in [authoritative shop rules](shop-rules.md#stocktaking-v1--confirmed).

## Engineering implementation

`/stocktaking` reuses the enrolled owner, main-process session, database and narrow main-frame/origin-bound IPC. Commands are bounded own-data copies before asynchronous work. Final synchronous transactions check trusted identity/session/device/membership, clock and restore-write state, then revalidate before commit. Counting is nonfinancial: it cannot enable posting or invoke financial finalization. Restore continuity still blocks new count writes. Printing shares saved-document security and the session-lock guard.

Start captures all eligible `InventoryStore.availableItems(tx)` records, not a paginated screen, with immutable exact registration/conversion evidence. Known net grams use exact sums; unknown readings are separately counted, never replaced by gross, zero or pricing equivalents. This is item-presence counting against registered readings, not reweighing/assay or a weight-adjustment workflow.

The baseline captures append-only registration, sale-movement and stock-return row counts. Supported operations cannot shrink these journals; sale followed by return invalidates the old count even when availability looks identical. Registration/sale/return activity is relevant; rate/cash/pawn/used-holding activity does not alter this population. Final comparison is transaction-scoped, not caller timestamp selection. Later movements do not alter finalized reports.

Original scan text is retained; matching trims outer whitespace and normalizes case. Expected `ITEM-…` codes identify pieces. Known pawn references/contract IDs and used-gold BUY references/holding IDs are outside scope; unrecognized purported references remain unidentified. Duplicate observations remain recorded without increasing found pieces; missing is the expected population minus distinct found IDs. No observation undo/correction policy is introduced.

Migration **11**, `owner-stocktaking-v1`, appends count, expected-item, event/audit and retry tables without changing applied SQL. Internal UUIDs consume no SALE/PAWN/BUY sequence. Engineering bounds: 100,000 expected pieces, 16 MiB aggregate snapshot per start, 100,000 events per count (reserve start/finalization slots, permitting 99,998 scans) and 100,000 counts. Archive/table limits may be reached earlier. Bounds reject instead of truncating the population. Display pagination does not narrow the snapshot.

Complete canonical payloads, original scan text and review intent bind retry IDs. Evidence/audit/outcomes commit atomically. Identical replay returns the original count/event; changed payloads reject. The renderer preserves the pending command before dispatch and stays locked through uncertainty/denials/restarts. Authenticated recovery reads only: committed evidence returns its outcome; an uncommitted finalization displays its count and requires review again. Incomplete restore history cannot establish nonexecution. Lock/unmount invalidates old callbacks.

Protected archive **V8** includes all four tables and supported pending requests. Verification checks source snapshots, event order, observation/retry bindings and source-revision bounds. Pending requests are installed under the separate target's protection context and checked after restart; missing/conflicting unresolved requests block continuity. Exact committed retries can establish resolution. Owner reconciliation includes count/event totals and existing complete-history attestations, not proof of external completeness. V1–V7 archives retain original-catalog verification before upgrading only the fresh target. Sessions remain excluded; restored profiles remain disabled/locked.

Dedicated English/Burmese A5 reports preserve exact grams and internal IDs, with count/page identification and repeated columns during overflow. Draft/stale/finalized states are explicit. Supplier notes, historical workshop costs and pricing equivalents are excluded. Lock cannot recall exported PDFs or already-spooled paper.

## Limits and acceptance

No inventory corrections, financial adjustments, ownership transfers, forfeiture/disposal, automatic registration, official-number changes, sync or multi-branch allocation. Other CONFIRMED/PROVISIONAL/OPEN rules remain unchanged. [Validation](validation/stocktaking-v1.md) distinguishes fresh checks and reused evidence. Human Burmese wording, scanner/keyboard/IME, physical printing and deployment acceptance remain pending. Existing clock, owner-controlled Windows/filesystem and external backup-completeness assumptions remain; no new recovery guarantee or live authority is granted.
