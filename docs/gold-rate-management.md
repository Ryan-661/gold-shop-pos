# Gold Rate Publication and Daily Validity

Status: requirements specification only, prepared from `master` at `348e2bad81b9ef9e74f94a455def824c7b6e8485`. Rate Management and the Rate Board are not implemented. Financial writes remain disabled.

[Shop rules](shop-rules.md#official-publication-and-daily-confirmation) are the primary source for confirmed decisions. [Business rules](business-rules.md#rates-and-pricing) preserve exact calculations; [security](security.md#official-rate-publication-authority) defines the authority boundary. This document separates owner-confirmed policy, existing capabilities, engineering proposals and remaining [OPEN questions](open-questions.md).

## Owner-confirmed rules

1. **Only the owner may publish official shop rates.** This publication restriction applies to official rates regardless of purpose. It does not decide who may enter or edit drafts, approve the whole permission matrix, or implement owner authentication.
2. **SHOP_BUY and SHOP_SELL require owner confirmation each business day.** Their rate day is the calendar date in Myanmar, using **Asia/Yangon with a midnight boundary**. The laptop's configured timezone must not determine that date.
3. **Confirmation happens whenever the owner opens.** Opening time can vary, including 7 AM or 8 AM; there is no fixed opening-time cutoff or automatic confirmation at either hour.
4. **Unchanged amounts may be reconfirmed without retyping.** The owner must still explicitly confirm them for the new business date. Automatic carry-forward is not confirmation.
5. **Previous-day rates remain historical but are not automatically current.** At Myanmar midnight a prior day's SHOP_BUY/SHOP_SELL confirmation no longer establishes current-day validity. Current-day confirmation is necessary; the unresolved selection and operational safeguards below must also be addressed before live use.
6. **Completed transaction snapshots remain unchanged.** Publication, daily reconfirmation or later rate changes must not rewrite or recalculate completed transaction or settlement evidence.

The existing independently entered branch/purity/purpose quotes remain separate. Neither another purity nor another purpose supplies a missing rate; no 16-to-15 commercial derivation or assumed equality between REFERENCE, SHOP_BUY and SHOP_SELL is permitted. REFERENCE publication is owner-only when it is an official shop rate, but its validity period, source and selection are still OPEN. The SHOP_BUY/SHOP_SELL daily rule does not determine REFERENCE validity, pawn calendars, workshop settlement dates/cutoffs or a universal branch business day.

Exact quoted MMK per Kyattha, purity and captured weight standards are preserved. Jewelry pricing remains `itemPurityShopSellMmkPerKyattha × sellingEquivalentYway / 128` under the confirmed standard. Physical weight remains distinct from making/profit/selling pricing equivalents. No new rounding, precision or checkout rule is introduced.

## Existing implementation

- `src/core/gold/purposeRate.ts` validates explicitly supplied purpose-specific exact quotes and captures immutable quote snapshots, with identity/version, branch, purity, standard and time metadata. Those fields alone do not prove publication or authority.
- `src/core/gold/rateMatrix.ts` selects an explicitly supplied matching branch/purity/purpose snapshot, rejects duplicates without external selection and never derives a missing quote. It does not select the current operational quote or implement daily confirmation.
- `src/core/gold/jewelrySalePricing.ts` computes the exact gold-based component from a supplied SHOP_SELL snapshot. The `/sales` Jewelry Price Preview holds temporary unsaved purity-specific selling rates; it neither publishes official rates nor enforces this rate-day policy.
- `src/services/trustedAuthorization.ts` is a disconnected checker using injected trusted sources and a clock. It is not login, session issuance, operational owner verification or a publication service. Its action vocabulary is not an approved production permission matrix.
- The Electron preview host exposes no privileged renderer API. SQLite connection, migration and recovery foundations remain disconnected, with synthetic fixtures only and no production business schema.

There is no official Rate Board, draft/publication command, persistent official quote store, daily-validity resolver, confirmation audit mechanism, operational authentication/grants or financial write path. This specification changes none of those implementation facts.

## Engineering proposal — append-only evidence

The following is a reviewable design direction, **not an implemented mechanism or a selected database schema**:

- Treat an exact quote revision as a distinct immutable reference when published: identity/version plus its branch, purity definition, purpose, exact MMK-per-Kyattha amount, unit, captured standard and source metadata. A publication must identify the exact revision/content the owner reviewed, rather than a mutable “latest rate” pointer.
- Append publication and daily-confirmation evidence linked to those exact revisions. Suggested evidence includes the verified owner actor, branch/device, UTC action instant, the derived Asia/Yangon rate date, policy identity/version and relevant audit/reason references. Whether an action groups multiple quotes is undecided; evidence must identify each confirmed revision unambiguously.
- For an unchanged price, propose a new dated confirmation linked to the same exact revision. Do not edit yesterday's confirmation, fabricate a new amount, change the revision's original timestamps or alter completed transaction snapshots. Reconfirmation remains an explicit owner action.
- For future current-rate resolution, require an explicit confirmation for the requested rate date and an exact branch/purity/purpose match. A prior-day confirmation, an effective timestamp alone or an existing amount cannot substitute for that evidence. Multiple same-day revisions still require the intraday selection decision below; this proposal selects no “latest wins” rule.
- Establish owner identity and authority in a trusted service, revalidate at final command validation and bind the quote revision and audit evidence to an atomic write. A caller's owner flag, role, staff ID, old context or generic grant must not independently establish owner authority. No production permission keys/grants or approval flow are chosen here.
- Derive the rate date explicitly in Asia/Yangon from a timestamp supplied by a future trusted clock boundary. Clock source, trust, drift/rollback detection, actions spanning midnight and restore/recovery behavior remain unresolved. The laptop timezone is not the date policy, and a timezone conversion alone does not make its clock trustworthy.

Evidence/storage representation, business-schema migrations, integrity/authenticity controls, command/API design and any renderer connection require a separate reviewed implementation task. An evidence record or arithmetic check alone cannot establish operational security or authorize financial posting.

## Unresolved decisions — OPEN

| Topic                        | Remaining decision                                                                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft entry                  | Who may enter/edit drafts, review them and prepare owner confirmation; draft lifecycle and branch scope.                                                                     |
| Sources and REFERENCE        | Approved sources, REFERENCE validity/expiry and selection, and commercial-source evidence. No daily REFERENCE rule is inferred.                                              |
| Intraday changes             | How new official revisions replace or coexist with same-day confirmed quotes; selection, duplicate/repeated confirmation handling and concurrent publication.                |
| Existing previews/drafts     | What happens to an open preview or unfinished operational draft after publication, midnight or withdrawal; no automatic refresh, recalculation or freezing policy is chosen. |
| Scheduling/backdating        | Whether and how future scheduling or backdated rates/actions are allowed, with authority and evidence. Ordinary opening-time confirmation does not authorize either.         |
| Withdrawal/exceptions        | Who may withdraw a rate, any exception/delegation process and approval/audit requirements. No non-owner publication exception is currently authorized.                       |
| Clock and recovery           | Trusted time acquisition offline, drift/tampering/rollback detection, midnight races, restart/restore/replayed confirmation handling and stale/offline safeguards.           |
| Operational security/storage | Owner identity provisioning and authentication, final permissions/branch bindings, atomic publication/audit writes, business schema and protected storage.                   |

All other OPEN/PROVISIONAL rules remain unchanged, including financial rounding, input/storage precision, checkout, pawn policies and provisional workshop reference-purity matching. Owner-only publication resolves one action's authority; it does not approve other sensitive actions or enable the application.

## Proposed future acceptance cases — not executed

These are requirements for a later implementation. **No case below is a test already passed**, and existing calculation/native UI test reports do not establish publication or daily validity.

| Case                            | Proposed setup and required result                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Non-owner publication           | A manager/cashier or caller-forged owner/context attempts official publication or daily confirmation. The trusted service rejects it and leaves official publication/confirmation state unchanged. A generic permission grant must not bypass owner-only authority.                                                                                                                              |
| Unchanged-price reconfirmation  | On date D+1 the owner explicitly reconfirms date D's independent SHOP_BUY/SHOP_SELL revisions without retyping. Preserve exact amounts/revision identity and D's evidence; append D+1 confirmation evidence. Prior-day evidence alone does not count for D+1.                                                                                                                                    |
| Exact Myanmar-midnight rollover | With a controlled trusted clock, check `2026-10-14 23:59:59.999` then `2026-10-15 00:00:00.000` in Asia/Yangon. October 14 confirmation ceases to establish October 15 validity at exactly midnight; an explicit October 15 confirmation is required. Vary the laptop timezone without changing either result. Intraday-selection and withdrawal questions are excluded from this isolated case. |
| Opening at 7 AM or 8 AM         | In separate scenarios on a new Myanmar date, the owner opens and confirms at 07:00 or 08:00. Both use that same calendar-date policy; before the action, yesterday's evidence is insufficient. No scheduled 07:00/08:00 confirmation or delayed date boundary occurs.                                                                                                                            |
| Missing purity/purpose quote    | Request 15-Pae SHOP_SELL while only 16-Pae SHOP_SELL, 15-Pae SHOP_BUY or 15-Pae REFERENCE is present, or while only yesterday's matching confirmation exists. Report the required current confirmed quote unavailable; do not derive, cross-purpose substitute or silently carry forward.                                                                                                        |
| Unchanged historical snapshots  | Preserve a completed synthetic transaction's exact quoted rate, revision, purity/weight standard, calculation inputs/output and original evidence. Publish a different amount, reconfirm an unchanged revision and cross midnight. The completed snapshot remains unchanged throughout.                                                                                                          |

Operational acceptance also requires separately agreed intraday, preview, permission, clock and recovery policies. No owner browser run or new application/native test result is claimed for this documentation task.
