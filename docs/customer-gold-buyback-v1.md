# Customer Gold Buyback v1

Current authorization is governed by the later owner-approved [Owner Sign-in & Session v1 mapping](owner-session-v1.md): routine actions use a trusted main-process session; listed sensitive actions require fresh request-bound passphrase confirmation. Earlier routine per-attempt passphrase-entry descriptions below are superseded; all final authority/state checks and historical validation evidence remain.

Implemented for technical review on `review/customer-gold-buyback-v1` from merged `master` at `4d4aabf`, with appended SQLite migration `9` (`customer-gold-buyback-v1`), `GOLD-PROTECTED-BACKUP-V6` recovery coverage and [validation](validation/customer-gold-buyback-v1.md). One draft capability PR; review acceptance, live activation and cutover are not authorized. The owner's explicit approval of the combined proposal and worked example is recorded in [shop rules](shop-rules.md#27-gold-buyback), the authoritative policy source. Earlier recommendations were not approval. Exchange stays separate.

## Bounded workflow

Intake one piece with seller/source/voucher attestations and original weight readings; verify known net gold/15-or-16-Pae grade; review current SHOP_BUY pricing and explicit deductions; prepare a protected request; freshly authorize complete verified payout/save; inspect the BUY voucher, immutable purchase/payment/history and separate used-gold holding. Restart/recovery must preserve original evidence and request identity without paying again. Holding pieces cannot enter retail checkout or pawn custody. Buying back own-shop gold preserves its original sale.

Exact weights reuse the approved manual-source precision and captured conversion standard; converted values are not quantized. Unknown gross/stone readings remain null. The pure calculation preserves exact base/after-deduction fractions and separately records deduction, default rounding, negotiated adjustment and actual whole-MMK allocations. The approved 11-Yway worked example is a test expectation, not an automatic deduction.

## Schema and security engineering boundary

This capability reconciles the buyback-specific schema gate within its implementation PR: bounded validated exact JSON, original reading/unit/components, captured standard/quote/policy and provenance; encrypted seller/payment/pending evidence; bound SQL, foreign keys, immutable records and unique retry/number associations. Use an appended migration only. No applied migration or other business-schema prerequisite is waived. Technical bounds, internal IDs and serialization are engineering decisions, not new shop policies.

The existing enrolled owner identity, credential/throttle, clock, recovery and posting boundaries must apply at final synchronous SQLite validation. Number allocation, complete purchase, holding association, payment, audit and durable payload-bound outcome commit atomically. A failed or uncertain response never authorizes another payout; authenticated recovery returns the original prepared or committed outcome. Historical replay reauthenticates without repricing or issuing another number. Stale day/quote evidence must not be silently refreshed. Only fresh isolated synthetic profiles are used in validation; real profiles and frozen candidates are preserved.

Eligibility follows the existing posting-policy-first guard: an attached posting policy decides whether writes are enabled, otherwise the isolated lab flag is used. Ordinary profiles still start disabled. An explicit eligible operational activation can enable the same store without a lab flag; deactivation disables new preparation/commit and leaves authenticated history/pending inspection available. The owner transaction rechecks authorization and the captured posting state through final commit. This implementation and its synthetic activation tests do not authorize real activation or cutover.

Protected recovery must include all purchase/payment/holding/pending/retry/sequence evidence, re-encrypt it for a fresh target, verify history and retain continuity locks until independently reconciled. An internally consistent old backup does not prove completeness. No reset, number restart, recovery bypass or live activation follows.

## Remaining limits

No exchanges, credit, historical imports, buyback reversals, automated assay/percentage/Yway deductions, separately priced stones, retail reclassification, multiple writers/branches or synchronization. Seller entitlement and physical payout/stone agreement are owner attestations, not independent legal or bank verification. Legal/privacy, human Burmese/IME/printer and deployment/replacement-machine acceptance remain separate. Current development and past test evidence do not authorize real-shop transactions.
