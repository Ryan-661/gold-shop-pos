# Security, approvals and recovery

This system handles money, customer identification, and customer-owned pawn collateral. Implement controls before enabling sensitive workflows.

The current preview has only typed security and audit interfaces plus a pure explicit-grant check for future trusted services. It has no login, persistent grant source, permission enforcement, approval flow, stored customer records, or financial posting actions. The Jewelry Price Preview accepts temporary inputs and returns an in-memory calculation only; it does not save an official rate, inventory item or transaction. Visible Staff and Pawn routes are non-operational and must not be mistaken for security implementation. Read-only customer/supplier screens have no data source.

## Desktop preview isolation

The Electron preview host enables context isolation, renderer/OS sandboxing and web security, disables Node integration and webviews, and exposes no preload or IPC API. Production serves built local assets through a confined custom protocol with a restrictive CSP; navigation, popups, permission/device requests, downloads and nonlocal network access are restricted in the main process. Development-only Vite script/HMR allowances are absent from production. See `architecture.md` and `../README.md` for the policy, commands, tests and pending owner laptop acceptance. These host controls do not establish authentication, staff permissions, approval authority or operational security; financial and inventory writes remain unavailable.

## Access and approval

Proposed roles: owner, manager, cashier, inventory, pawn staff, accountant and viewer. Define permissions by action and branch; deny by default. The owner must approve the final permission matrix. Check authorization in trusted application services and storage/API boundaries, not only in hidden UI buttons.

Require a separate authorized manager decision for large discounts/loans, rate overrides, changes to recorded weight or purity, due-date extensions, stock adjustments, voids, cash differences and collateral release, according to thresholds confirmed by the owner. If a policy is unconfirmed or the approval flow is unfinished, disable that operation. The same person should not self-approve where separation is required. Record actor, approver, reason, device, branch, time and linked transaction. A manager PIN alone does not prove which human approved unless tied to their authenticated session; biometrics need a verified identity flow.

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
