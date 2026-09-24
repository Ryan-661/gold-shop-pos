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

`src/app/` is a preview-only Ionic React shell with read-only list layouts and disabled pawn controls. `src/core/` contains exact MMK/rational helpers, versioned measurement and rate types, ownership-specific movement records, payment-line checks, and typed operations. It has no shop-specific calculation or state transition policy. `src/services/ports.ts` defines boundaries for authorization, atomic persistence, device identity, printing, and backup; `src/services/repositories.ts` defines read-only query contracts. There is no real adapter or business command service yet, so no financial action is available.

For the first Windows release, the Electron renderer should invoke a narrow, typed preload API. The Electron main process should own the SQLite connection, enforce permissions in trusted services, and commit each validated command with its movements, audit records, rate snapshots, and number allocation in one transaction. Enable foreign keys and reviewed sequential migrations. Use a database-consistent backup mechanism and test restore before live use. Do not expose direct SQL, filesystem paths, credentials, or approval authority to React.

Sync remains a later design task. An eventual outbox event belongs in the same local commit; server acceptance must be idempotent and conflicts must be reviewed. See `open-questions.md` for offline receipt numbering, device authority, and revocation decisions.

The present web preview bundles fonts and translations for offline viewing, but it is not an offline transaction store. For later sync, local commands need globally unique IDs, immutable versions, a same-transaction outbox entry, retry and acknowledgement tracking, and explicit conflict review. Device clocks must not decide financial ordering or replace server authority. Do not allow another branch writer until that protocol is tested.

The Vite production bundle currently warns that its main JavaScript chunk exceeds 500 kB. All preview routes and the Ionic/React shell are imported eagerly, so route splitting is a possible later optimization once real modules exist. No source-map size attribution has been done yet. Do not suppress the warning by only raising the threshold.
