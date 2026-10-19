# Inventory v1 validation — review pending

Fresh evidence from the isolated `review/inventory-v1` worktree on Windows x64, based on clean synchronized master `2c7321d5a16ca1f57f39e4afe6bb56f235cbbb86`. The original checkout remained clean. No test enrolled, opened, migrated or reset the real owner profile. PR #30 remains separate, draft and unchanged at `d9d18c90b18491417edd770f080f504b6ca5bba1`.

Implementation and new Burmese wording acceptance remain pending. Financial posting remains disabled. [Capability, owner decisions and limitations](../inventory-v1.md).

## Fresh commands and results

| Command                                                                                                                                                                                                                                                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test -- src/core/gold/inventoryRegistration.test.ts src/app/previewWeightInput.test.ts electron/inventory/store.test.ts electron/inventory/ipc.test.ts src/app/Inventory.test.tsx src/locales/i18n.test.ts electron/rates/store.test.ts electron/rates/runtime.test.ts` | **106/106 tests**, 8 files; final focused run                                                                                                                                                                                                                                                                                                                                                               |
| `npm test`                                                                                                                                                                                                                                                                   | **1,823/1,823 tests**, 55 files; final full run after stored-history error hardening                                                                                                                                                                                                                                                                                                                        |
| `npm run typecheck`                                                                                                                                                                                                                                                          | Pass; ordinary and dedicated shared-service smoke TypeScript configurations                                                                                                                                                                                                                                                                                                                                 |
| `npm run lint`                                                                                                                                                                                                                                                               | Pass; no disabled checks                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run build`                                                                                                                                                                                                                                                              | Pass, executed by `desktop:build` within the final `inventory:smoke`; `tsc -b` and production Vite assets                                                                                                                                                                                                                                                                                                   |
| `npm run inventory:smoke`                                                                                                                                                                                                                                                    | Pass, initial and separate reopened Electron processes, renderer networking disabled                                                                                                                                                                                                                                                                                                                        |
| `npm run rates:smoke`                                                                                                                                                                                                                                                        | Pass, initial/reopened processes; owner authorization, exact independent rates/history/reconfirmation, immediate Preview invalidation, pricing, Ctrl+R, language/preference persistence and security behavior retained                                                                                                                                                                                      |
| `npm run desktop:smoke`                                                                                                                                                                                                                                                      | Pass, production and separate relaunch; actual Ctrl+R/new document, exact pricing/manual-input modes, preferences and sandbox/CSP/navigation/network/permission probes                                                                                                                                                                                                                                      |
| `npm run desktop:smoke:dev`                                                                                                                                                                                                                                                  | **Blocked/failed startup**: strict port 5174 is occupied by the already-running original POS development launcher (PID 17748). The command emitted “Desktop development startup failed; ensure port 5174 is available.” Its Electron build passed; the development renderer smoke did not run. The unrelated app was left running, and its profile was not used as test evidence. Rerun after it is closed. |
| `npm run format:check`                                                                                                                                                                                                                                                       | **Fail**: 177 unchanged baseline files contain CRLF in this fresh Windows checkout; this is not a full-format pass                                                                                                                                                                                                                                                                                          |
| Scoped `npx prettier --check` over all 46 milestone files                                                                                                                                                                                                                    | Pass                                                                                                                                                                                                                                                                                                                                                                                                        |
| `git diff --check` / `git diff --cached --check`                                                                                                                                                                                                                             | Pass for working/staged scope                                                                                                                                                                                                                                                                                                                                                                               |
| Scoped local Markdown target/anchor check                                                                                                                                                                                                                                    | Pass                                                                                                                                                                                                                                                                                                                                                                                                        |

Outer runtime: **Node 24.20.0, npm 11.19.0**. Native **Electron 44.7.0**, embedded **Node 24.21.0**, **SQLite 3.53.4**, **Chromium 152.0.7977.130**, Windows x64. No dependency or lockfile changes; `package.json` adds only `inventory:smoke`. Audit and standalone database/recovery/shared-service smokes were not repeated: those adapters/dependencies are unchanged, their earlier acceptance remains historical. Fresh inventory/rate tests use their actual SQLite and shared owner paths.

Earlier intermediate runs (including 1,822 full tests before the stored-history regression was added) are superseded by the final counts above, not extra independent acceptance results. Runs were repeated after affected changes, not to inflate evidence.

## What the evidence establishes

- Both intake sources; gross-only stone-set registration, net-only, all known, partial and entirely missing readings; no purchase/payment/delivery inference. Known zero is distinct from unknown cost/equivalent/stone/net; a known gross must be positive.
- Exact source/conversion round trips, preserved Unicode/Western/mixed entered text, whole traditional components plus fractional Yway, valid large values, captured historical factors independent of defaults, rejected precision/tampered evidence/impossible relationships. Known net + stone may be below gross; no forced equality or deduction. Missing net rejects gold-pricing access and makes page totals explicitly incomplete.
- Wrong credentials, malformed/forged requests and untrusted sender frames fail closed. Owner/staff/device/membership revocation during asynchronous hashing and a synthetic in-transaction revocation prevent commit. The shared owner boundary retains the rate capability's existing credential, throttle, clock and final-validation behavior without using rate permissions as inventory authority.
- Failure at each item/history/retry insert rolls back all registration records; the same request can subsequently succeed. Identical committed retry requires fresh owner authentication and returns the original outcome; changed payload rejects. Malformed stored retry evidence stays a storage uncertainty, not a correctable input error. No official receipt/pawn sequence is read or advanced. Immutable triggers prevent update/deletion.
- UI input/source/unit drafts, language changes, field errors, list/detail/unknown markers and storage failures are covered. The original pending request and editing lock survive transport failure, later authorization denial and remount. Storage evidence contains no passphrase; initial definite denials can unlock.
- The native smoke creates a synthetic **old migration-1 enrolled database** with an actual saved 8,000,000 SHOP_SELL rate, then upgrades through the normal runtime. It compares identity rows, all rate tables and the exact original migration history/checksum before/after upgrade. It opens the real sandboxed window/preload, uses actual list/detail/register IPC and saves through the UI with the existing owner credential boundary. Invalid precision and incorrect credentials create no item; gross-only and net-only records persist with exact evidence and an immutable event.
- A test-only wrapper deliberately loses a response **after the real registration commits**. The UI locks its original request; an incorrect-passphrase retry does not unlock it. A second Electron process restores that original pending request from the isolated Chromium profile and recovers the committed item by authenticated replay, with exactly three items and three registration-history rows, not a duplicate. This wrapper is confined to the smoke entry, never normal startup.
- Native reopen retains exact net `7184903/5120000 g` (`1.4033013671875 g` from 1 Pae + 3 Yway), known cost zero and unknown gross. Saved rates remain available; the actual Preview still computes **937,500 MMK**, **11 physical Yway**, **15 equivalent Yway**. No application console errors were observed. Existing production/rate smokes cover further exact prices and unchanged reload/security behavior.

## Formatting and layout evidence

The fresh worktree uses effective system `core.autocrlf=true` (`C:/Program Files/Git/etc/gitconfig`); `core.eol` is unset. It therefore has more CRLF-only warnings than the historical partially normalized original checkout. Do not replace earlier reports' counts with this one. A read-only Prettier API comparison of every failing file confirmed **177/177** differ from formatted output solely by CRLF → LF; LF-normalized bytes also equal baseline `2c7321d` for **177/177**. Examples include `AGENTS.md`, `electron/rates/migrations.ts`, `electron/storage/sqlite.ts` and `src/core/common.ts`. No unrelated file was normalized, no Git settings changed, and the applied rate migration text/SQL was not changed. Scoped formatting passes for all new/modified files. The maintenance policy remains PR #30's responsibility.

Native screenshot/geometry evidence: four page states (registration with invalid focused reading, gross-only detail, net-only detail with original evidence open, list), both languages, **375/768/1280 px**: 24 screenshots. Geometry checks require no page horizontal overflow and usable input/select/button bounds. Agent inspected representative English/Burmese narrow, tablet and desktop captures: wrapped hints/labels, visible focus outlines, readable exact evidence and no covering sidebar. Screenshots are local synthetic artifacts, not customer records; final directory: `C:/Users/R/AppData/Local/Temp/pos-inventory-layouts-xGbyPM`. Temporary database profiles were removed after child exit. This is agent-run native evidence, not owner/native-speaker approval or physical network disconnection.

## Remaining review and deployment checks

Review the implementation, migration/envelope bounds and owner-confirmed rule recording. Owner review of the new Burmese wording and practical keyboard/IME/screen-reader behavior remains pending. Repeat the blocked development smoke after closing the existing developer app; do not terminate it or touch its data to manufacture a pass.

Real-shop deployment remains unapproved. Existing clock trust/backward-clock limitations, owner Windows-account/file protection, no passphrase reset/transfer, operational backup destination/protection/restore/power-loss checks and lost-profile/old-backup retry recovery remain unresolved. This milestone adds no deletion, correction, other stock transition, supplier payment, workshop settlement, financial posting, official numbering or multi-device service. Schema decisions cover only this manual-registration envelope; remaining business-schema and OPEN/PROVISIONAL prerequisites are preserved.

## Exact changed-file scope

```text
README.md
TASKS.md
docs/architecture.md
docs/business-rules.md
docs/database.md
docs/features.md
docs/inventory-v1.md
docs/localization.md
docs/open-questions.md
docs/security.md
docs/shop-rules.md
docs/validation/inventory-v1.md
electron/appMigrations.ts
electron/inventory-smoke.ts
electron/inventory/ipc.test.ts
electron/inventory/ipc.ts
electron/inventory/migrations.ts
electron/inventory/store.test.ts
electron/inventory/store.ts
electron/ipcSender.ts
electron/localOwner.ts
electron/main.ts
electron/preload.cts
electron/rates/ipc.ts
electron/rates/runtime.ts
electron/rates/store.ts
package.json
scripts/build-desktop.mjs
scripts/inventory-smoke.mjs
src/app/App.tsx
src/app/Inventory.test.tsx
src/app/InventoryDetailPage.tsx
src/app/InventoryListPage.tsx
src/app/InventoryRegisterPage.tsx
src/app/InventoryShared.tsx
src/app/inventoryForm.ts
src/app/inventoryPending.ts
src/app/previewWeightInput.ts
src/core/gold/inventoryRegistration.test-support.ts
src/core/gold/inventoryRegistration.test.ts
src/core/gold/inventoryRegistration.ts
src/core/gold/manualWeightInput.ts
src/locales/en.json
src/locales/my.json
src/services/inventory.ts
src/theme.css
```
