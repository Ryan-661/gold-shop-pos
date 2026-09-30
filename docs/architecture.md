# Architecture and release plan

## Product boundaries

One TypeScript domain core supplies validation, exact calculations and state transitions. Ionic React renders desktop and mobile UI; UI code never owns the authoritative balance or permission decision. An application/service layer commits commands through a storage adapter. Hardware adapters handle printer, scanner, camera, and filesystem differences.

```mermaid
flowchart TD
  UI["Ionic React UI"] --> APP["Application services"]
  APP --> CORE["Shared domain core"]
  APP --> STORE["Storage interface"]
  STORE --> SQL["Windows: SQLite"]
  STORE --> MOBILE["Later: mobile SQLite adapter"]
  APP --> IO["Printer / scanner / camera adapters"]
  SQL --> SYNC["Later: sync service"]
  SYNC --> API["Node.js API + PostgreSQL"]
```

## Delivery order

1. **Specification and UI shell.** No live financial processing.
2. **Single Windows workstation, offline.** Electron packages the interface and a secure local SQLite adapter. Sales and pawn operations commit to local storage and print locally. Backup and restore must work before live deployment.
3. **Multiple devices.** Build authenticated API/PostgreSQL and a tested sync design, then add Android/iOS Capacitor adapters. iOS distribution, native plugins, and printer support need device-specific validation.
4. **Multiple branches.** Branch ownership, transfer confirmation, reconciliation and centralized reports.

Electron and Capacitor share domain/UI source, but their database and hardware access are different. A web build should be treated as a UI/connected mode unless a separately tested offline storage adapter is implemented. Never claim multi-device offline safety merely because each device has SQLite.

## Local write and future sync

A business command validates staff access and stock/collateral state, calculates from immutable input snapshots, and atomically saves a transaction, item and cash/loan movements, audit entry, and any receipt number allocation. Once sync exists, commit an outbox event in the same local database transaction. Retry safely using immutable IDs and idempotency keys. The server validates authorization and applies events once; reconcile failures visibly.

Concurrent offline edits to the same inventory item, pawn, rate, or approval may conflict. Do not use last-write-wins for financial data. Until a conflict protocol and branch/device authority are designed and tested, only one workstation may write to a given branch's live data. Owner mobile view can initially be read-only with the last successful sync time.

## Operational controls

Keep device and branch IDs, UTC timestamps plus local business date/time zone, schema/policy versions, and generated globally unique record IDs. Human receipt/ticket numbers need a documented allocation rule that works offline. Enforce recovery via consistent SQLite snapshots, protected backups, and regular restore drills. A cloud replica is not the sole recovery plan.

## Current foundation and Windows adapter plan

`src/app/` is a preview-only Ionic React shell with read-only list layouts and disabled pawn controls. `src/core/` contains exact MMK/rational helpers, versioned measurement and rate types, ownership-specific movement records, payment-line checks, and typed operations. `src/core/pawn/` implements the owner-approved development subset of pawn calculations and in-memory event history. `src/services/ports.ts` defines boundaries for authorization, atomic persistence, device identity, printing, and backup; `src/services/repositories.ts` defines read-only query contracts. There is no real adapter or business command service yet, so no financial action is available.

### Gold-weight conversion boundary

- `src/core/gold/weightStandard.ts` is the single executable definition of `MY-GOLD-16.329325-V1`. It stores the base factors as integer strings/exact fractions and derives secondary factors in the conversion engine. A future approved standard must use a distinct identity/version; never silently edit a historical standard.
- `src/core/gold/weightConversion.ts` provides pure scalar and traditional-component conversion, overflow normalization and exact gram round trips. It depends only on the shared domain helpers. `half_pae` is the domain code for ခြမ်း. Mixed components use whole integer strings; scalar measurements may be exact decimal strings or fractions.
- Gram-to-traditional output contains whole Kyattha/Pae/Yway, a separate exact Yway remainder, and a frozen standard snapshot. The reverse breakdown function includes that remainder automatically. No integer-only canonical Yway representation, scale precision, display rounding or persisted database scale is assumed.
- `convertMeasuredWeight` produces a `WeightConversionSnapshot` with a required standard ID/version/factors and an independent copy of the original entered measurement. The shared `ConvertedWeight` has additive optional standard metadata so existing generic snapshots need no backfill; new engine snapshots always carry it. Existing records, completed financial logic and migrations are untouched.
- Weight conversion does not calculate deductions, purity, prices or inventory values. UI components contain no conversion formulas, and no checkout workflow is enabled by this engine.

### Pawn calculation boundary

- `src/config/pawn-policy-defaults.json` contains provisional settings data. `createPawnPolicy` validates supplied settings plus explicit identity/version/effective-date metadata. Domain calculators do not import defaults. A later authorized settings service will supply branch/custom policies; no settings persistence or editor is included in this slice.
- `src/core/pawn/policy.ts` captures independently copied and frozen `PawnPolicySnapshot` values, including exact fractional rates and capture/custom-term evidence. A contract retains its original snapshot; an extension explicitly supplies another snapshot for its period. No default-policy change recalculates old periods.
- `src/core/pawn/calculations.ts` contains pure simple/accrued/future interest, interest-first allocation, outstanding principal and fixed-cycle date arithmetic. Fractional interest remains rational. Unapproved settlement rounding and month-end behavior raise explicit errors. Whole-month inputs are supplied by the caller; date-to-month and overdue rules remain open.
- `src/core/pawn/ledger.ts` builds and replays payment/extension candidate events. Cumulative months prevent duplicate accrual within a period; append sequence defines financial ordering. Each payment records before/after amounts and its snapshot; each extension records old/new dates, associated payment and its new snapshot. Original contract values are never overwritten. The summary is derived and is not a balance as of the current wall-clock time.
- These pure functions do not prove authentication, manager approval, enabled payment methods, integrity against a malicious writer, or durable storage. A future trusted application service must validate structural input and permissions, check all policy prerequisites, and atomically persist the event, movements and audit evidence. No UI command invokes the engine yet.

### Jewelry and workshop calculation boundary

- `src/core/gold/purposeRate.ts` adds purpose-specific `REFERENCE`, `SHOP_SELL` and `SHOP_BUY` records and immutable snapshots. Each has one explicitly quoted MMK/Kyattha amount, complete purity/weight snapshots and rate metadata. Literal purpose types prevent interchange in typed callers; workshop calculation also checks purpose at runtime. The existing paired records and policy previews remain compatible; there is no automatic rate-purpose mapping or purity derivation.
- `src/core/gold/jewelryWeight.ts` models physical net, workshop making equivalent, shop profit equivalent and selling equivalent as separate roles. Constructors and calculation boundaries validate nonnegative exact values. Item breakdowns add the three inputs using shared rational arithmetic and retain the confirmed weight standard and formula version. Standards must match by ID, version and factors. Selling-equivalent weights are not inventory measurements; `physicalInventoryYway` checks the physical role, and existing inventory/collateral validators reject pricing-tagged measurements.
- `src/core/operations/workshopSettlement.ts` accepts a making equivalent and an explicitly selected REFERENCE snapshot. Conversion to Kyattha delegates to the existing weight engine; multiplying by the quoted rate returns exact MMK. Results retain independently copied and frozen rate, weight, workshop/job/item, formula and settlement context evidence. Fractional MMK is retained, and no paid amount is generated.
- These APIs return calculation snapshots only. The future service must establish the applicable settlement-day rate, lower-purity policy, rounding, permissions and approvals, then atomically persist payable/payment/audit facts. The current checks reject a different branch and future-effective quote but do not implement rate selection/expiry, timezone/cutoff policy, authenticated actors, accounts payable, inventory writes or checkout. React contains none of these calculations.

### Purity and gold-rate boundary

- `src/config/purity-grades.json` supplies the seven confirmed grade definitions. `purityCatalog.ts` accepts configurable definitions and explicit timestamps; `purity.ts` validates nominal components/fractions and copies immutable grade/assay snapshots. Assays belong to observations and cannot silently replace nominal grade values.
- `purityConversion.ts` contains the independent purity scale and exact fraction/Pae/Yway/percentage/karat conversions. It uses BigInt/rational arithmetic. Non-terminating displays remain fractions, and reverse traditional conversion preserves fractional purity Yway.
- `rateBook.ts` models paired base/manual rate records. The normal basis reuses the existing one-Kyattha weight-standard snapshot, and a base quote requires full nominal purity. Each record stores buy/sell amounts, grade/basis snapshots, identity/version, effective/created timestamps, branch, source and staff. Historical copies are independent of later mutable settings.
- `rate.ts` retains the earlier single-direction quote contract and adds the reusable proportional derivation helper. No completed financial record or database is migrated. `ratePolicy.ts` requires an explicit policy and produces calculation previews for derived, manual or override methods, preserving the source inputs and policy version.
- Override previews validate evidence scope but explicitly require trusted approval verification. No application command, settings editor, rate selection/expiry algorithm, checkout formula or persistence adapter is included. Future services must load approved policy/rate versions, enforce permissions and atomically commit audit evidence before operational pricing is enabled.

For the first Windows release, the Electron renderer should invoke a narrow, typed preload API. The Electron main process should own the SQLite connection, enforce permissions in trusted services, and commit each validated command with its movements, audit records, rate snapshots, and number allocation in one transaction. Enable foreign keys and reviewed sequential migrations. Use a database-consistent backup mechanism and test restore before live use. Do not expose direct SQL, filesystem paths, credentials, or approval authority to React.

Sync remains a later design task. An eventual outbox event belongs in the same local commit; server acceptance must be idempotent and conflicts must be reviewed. See `open-questions.md` for offline receipt numbering, device authority, and revocation decisions.

The present web preview bundles fonts and translations for offline viewing, but it is not an offline transaction store. For later sync, local commands need globally unique IDs, immutable versions, a same-transaction outbox entry, retry and acknowledgement tracking, and explicit conflict review. Device clocks must not decide financial ordering or replace server authority. Do not allow another branch writer until that protocol is tested.

### Route loading and production chunks

`App.tsx` keeps the Ionic navigation shell eager and loads Dashboard, Pawn overview, record lists, record details and placeholders through `React.lazy`/dynamic imports. A `Suspense` boundary wraps only the route content. Its fallback reuses `PageFrame`, retaining the menu and language controls, with an accessible native indeterminate progress indicator. Existing translation keys, URLs and desktop/mobile navigation are unchanged; shared domain helpers are not individually lazy-loaded.

Route splitting alone reduced the original 1,409.05 kB entry chunk to 1,373.66 kB. Inspection of the emitted module graph identified Ionic as the largest contributor. `vite.config.ts` therefore uses Vite's Rolldown chunk groups for React/router, i18n and the initial Ionic dependency graph, with a 350,000-byte target for Ionic groups. The default chunk warning threshold is unchanged. The resulting entry is 13.83 kB; five route chunks are 0.64–1.23 kB, and the largest vendor chunk is 313.52 kB. The production build emits no size warning.

These figures describe chunk boundaries, not removal of the shared runtime: vendor chunks are still needed on startup, and splitting adds some import overhead. Keep the existing dependency loading semantics and test the production preview after changing chunk groups. Route, financial-domain and localization tests/checks must continue to pass. Interactive desktop/mobile smoke verification of this change remains outstanding because no browser automation surface was available in the implementation session.
