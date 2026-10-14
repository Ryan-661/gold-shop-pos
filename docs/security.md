# Security, approvals and recovery

This system handles money, customer identification, and customer-owned pawn collateral. Implement controls before enabling sensitive workflows.

The current preview has typed security/audit interfaces, a pure explicit-grant helper and a disconnected trusted-session/permission checker (review pending). It has no login, persistent grant source, operational permission enforcement, approval flow, stored customer records, or financial posting actions. The Jewelry Price Preview accepts temporary inputs and returns an in-memory calculation only; it does not save an official rate, inventory item or transaction. Visible Staff and Pawn routes are non-operational and must not be mistaken for security implementation. Read-only customer/supplier screens have no data source.

## Desktop preview isolation

The Electron preview host enables context isolation, renderer/OS sandboxing and web security, disables Node integration and webviews, and exposes no preload or IPC API. Production serves built local assets through a confined custom protocol with a restrictive CSP; navigation, popups, permission/device requests, downloads and nonlocal network access are restricted in the main process. Development-only Vite script/HMR allowances are absent from production. See `architecture.md` and `../README.md` for the policy, commands, tests and pending owner laptop acceptance. These host controls do not establish authentication, staff permissions, approval authority or operational security; financial and inventory writes remain unavailable.

## Access and approval

Proposed roles: owner, manager, cashier, inventory, pawn staff, accountant and viewer. Define permissions by action and branch; deny by default. The owner must approve the final permission matrix. Check authorization in trusted application services and storage/API boundaries, not only in hidden UI buttons.

Require a separate authorized manager decision for large discounts/loans, rate overrides, changes to recorded weight or purity, due-date extensions, stock adjustments, voids, cash differences and collateral release, according to thresholds confirmed by the owner. If a policy is unconfirmed or the approval flow is unfinished, disable that operation. The same person should not self-approve where separation is required. Record actor, approver, reason, device, branch, time and linked transaction. A manager PIN alone does not prove which human approved unless tied to their authenticated session; biometrics need a verified identity flow.

## Disconnected trusted-session and permission checker — review pending

`TrustedAuthorizationService` in `src/services/trustedAuthorization.ts` has two narrow methods: `resolveSession({ sessionReference, branchId, deviceId })` and `assertPermission(theSameRequest, action)`, both returning `Promise<AuthenticatedContext>`. The reference is an opaque lookup credential, not a staff ID or a returned context. Branch/device inputs are requested bindings checked against trusted records; they do not independently prove the caller's physical device or transport identity. Future trusted command boundaries must establish those bindings and credential provenance.

Injected `TrustedAuthorizationSources` supplies `findSession`, `findStaff`, `findDevice`, `findMembership` and `loadGrants`. Runtime results are `unknown` until validated; exported session/staff/device/membership interfaces describe the required shapes. A session must contain a matching reference and nonblank session/staff/branch/device IDs, explicit `active: true` and `revoked: false`, and UTC issued/expiry timestamps. The injected clock and timestamps use second through millisecond precision; finer fractions are rejected rather than silently truncated. At invocation and before an allow, the clock must be valid and expiry must remain strictly in the future. Future-issued sessions, reversed/zero lifetimes, expiry equality and backwards clock movement fail. No default duration or renewal policy is chosen.

Staff and device must be active and match session IDs; device branch must match, and an explicit active staff/branch membership must exist. Each permission check obtains current grants and validates every entry's nonblank IDs, boolean active flag and existing `PermissionKey` before using `hasExplicitPermission`. An unknown action, missing/malformed result, inactive/mismatched record or source/clock exception fails closed. Existing action strings are unchanged; the runtime vocabulary grants no role defaults. Previously returned context, caller roles, staff IDs or grants cannot authorize a check. All permission checks resolve the reference and reload records/grants; no successful context or grant cache is used.

Caller inputs are validated/copied before the first await. Each source result is copied when received before the next asynchronous read, avoiding mixed identities through later source-object mutation. Plain own data properties are required; accessors, inherited records and sparse/accessor grant entries cannot supply authority. Validated scalar snapshots and returned contexts are independently copied/frozen without freezing or modifying source records. Dependency functions are captured at construction. Uniform `AuthorizationDeniedError` has code/message `authorization_denied` and includes no reference, cause, source details or record. There is no credential logging or error forwarding.

The checker trusts the injected source implementations and clock; shape/metadata agreement cannot establish their authenticity. It cannot prevent a source changing before a result is observed, guarantee an atomic snapshot across separate reads, or prevent revocation immediately after checking. Future business commands must bind authorization to their final trusted validation and atomic write using an appropriate consistency mechanism; copying context alone does not address concurrent revocation. Each subsequent check sees current data only if the future sources themselves provide current authoritative reads.

This does not implement `AuthenticationPort` or `SecurityPort`, issue/revoke/renew sessions, verify passwords, authenticate a transport, persist users/grants, create production permissions or provide manager approval. Approval workflows remain unavailable. Only tests inject synthetic records; no Electron startup, React, preload/IPC, SQLite or business command is connected. Permission matrices, approval thresholds, offline revocation delivery and production session policies remain OPEN. Financial writes and sensitive actions remain disabled; all OPEN/PROVISIONAL rules are unchanged. Acceptance is pending implementation review.

## Records and privacy

- Keep an append-only audit trail for logins, rate changes, approvals, transaction corrections, stock and collateral custody. Restrict audit edits and log exports. Plan for tamper evidence and protected backups.
- Never hard-delete completed financial or custody records. Use compensating entries with reason, linkage and permission; show the original and correction together.
- Collect only needed customer data. Restrict ID/NRC access, redact ordinary logs and exports, define retention and deletion where lawful, and review applicable Myanmar rules before deployment.
- Protect passwords using a modern password hash, lock/restrict repeated failed sign-ins, expire sessions appropriately, and secure device enrollment. Store secrets outside source control. Encrypt sensitive local data and backup files with a documented key recovery process.

## Offline and synchronization limits

Offline access must still enforce local roles/approvals. Define how revoked staff or devices are blocked when disconnected before multi-device deployment. Use TLS and server validation when sync is introduced. Never trust a mobile client to approve its own transaction. Resolve financial conflicts with explicit review, never silent last-write-wins.

## Backup and incident recovery

Back up SQLite using a database-consistent mechanism; do not copy an open database as an arbitrary file. Encrypt/protect local and off-device copies, include photos and configuration as needed, verify backup completion, keep a documented rotation, and regularly restore to a separate machine. Record who can restore, how keys are recovered, and how duplicate transactions are avoided after restore. Block live use until a full restore drill succeeds.

The disconnected recovery foundation (implementation review accepted at `bec735a`) exercises SQLite online backup and verified restore with temporary synthetic fixtures only. It exposes no renderer/preload/IPC or operational controls, never overwrites an existing destination, and does not implement the application backup port. Supplied artifacts are opened read-only and never migrated/repaired; consistency checks do not authenticate their provenance. Paths/catalogs must come from trusted main-process callers and quiescent protected directories; hostile filesystem replacement is outside this foundation's guarantees. See `database.md` for the exact alias, staging, publication and cleanup contract.

Real-data backup destinations, protection/encryption and key recovery, restore permissions/approval/audit, rotation/scheduling, attachment/configuration coverage, duplicate-transaction controls and operational drills remain unresolved. These checks grant no operational authorization. Production financial writes remain disabled, and all OPEN/PROVISIONAL rules remain unchanged.
