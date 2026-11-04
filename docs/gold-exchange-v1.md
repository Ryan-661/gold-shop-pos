# Gold Exchange v1

Current authorization is governed by the later owner-approved [Owner Sign-in & Session v1 mapping](owner-session-v1.md): routine actions use a trusted main-process session; listed sensitive actions require fresh request-bound passphrase confirmation. Earlier routine per-attempt passphrase-entry descriptions below are superseded; all final authority/state checks and historical validation evidence remain.

One bounded implementation PR from `28c6c6e`. [Owner-confirmed rules](shop-rules.md#28-gold-exchange) are approved; implementation and technical acceptance are separate. Live activation, real opening-data entry and cutover remain unauthorized.

## Workflow and evidence

The same customer sells one verified 15/16-Pae piece and buys one registered available piece, possibly of a different grade. Reuse current day-confirmed independent SHOP_BUY/SHOP_SELL snapshots, approved manual measurements, buyback deductions/stone agreements and combined retail allowance/charges/discounts. Each positive leg retains its own exact calculation, per-leg rounding and optional negotiated amount. Offset is the smaller final leg amount; only the difference is paid. No additional rounding, exchange fee or negotiated-net override is inferred.

One owner-authorized synchronous transaction saves both existing record groups, explicit non-cash offset, actual allocations/change, sold-item movement, separate used-gold holding, both SALE/BUY references, audit and durable retry result. Standalone full-payment entry points remain strict. Do not sequentially call standalone finalizers or invent full Cash/MMQR/Bank allocations. Prepared requests retain complete encrypted payloads; recovery authenticates and exposes the original outcome/request without financial writes, repricing or another identity. Final quote/date/state/authorization validation still applies before new completion. Historical replay retains both original references without effects.

## Engineering and schema boundary

Append migration 10; never rewrite applied SQL/checksums. Bounded exact JSON and protected envelopes reuse existing serialization, Windows protection, identity, clock, transaction and posting boundaries. New immutable exchange pending/record/audit/resolution tables link existing sale/buyback groups with unique foreign keys; no extra official-number sequence. Leg validators accept offsets only with the trusted persisted joint context. Block independent reversal of exchange legs. These constraints reconcile this capability's schema prerequisites only and do not decide future schemas, resource policies or legal obligations.

Protected backup/restore must carry both legs, their numbers, actual payments, offset, custody and retry journals, re-encrypt for the fresh target, validate all associations and keep continuity locked pending independent reconciliation. A consistent older archive cannot prove completeness. Missing or contradictory evidence remains unavailable. No source Windows key transfer, reset or recovery bypass follows.

## Acceptance and limits

Implemented checks and their actual results are recorded in the [validation report](validation/gold-exchange-v1.md): all three net directions; mixed methods/change; independent grades; exact adjustment preservation; denied/stale attempts; rollback at each record group; duplicate/altered retries; uncertain restart; partial/missing history; locked restore and once-only completion. The Windows native check uses the actual renderer/IPC/SQLite path with isolated synthetic profiles. Customer statement excludes internal costs/profit and identifies continuations. Technical acceptance remains pending; requirements alone are not executed acceptance evidence.

No credit, partial settlement, imports, exchange reversals, multiple pieces/branches/writers or synchronization. Customer entitlement, physical handover and electronic receipt are owner attestations. Human Burmese/IME/printer, legal/privacy, replacement-machine and deployment checks remain separate and pending. Existing real profiles and frozen candidates are not test fixtures.
