# Protected Backup & Restore v1 validation — technical review and cross-account drill accepted

Current status: PR #39 was technically accepted and merged at `282d5bd60666ce487d11e5d768a1ce65853ad4b8`. The actual same-computer, different-Windows-account drill below passed and its report was accepted. Replacement-machine recovery and other deployment checks remain pending; replacement-machine testing does not block further development. Live financial posting stays disabled. Earlier implementation/review sections retain their historical commands, results and then-pending status; they are not new checks by this documentation closeout.

## Actual different-Windows-account drill — passed and report accepted

Tested commit: **`282d5bd60666ce487d11e5d768a1ce65853ad4b8`**. Source account `R` (Windows SID ending `1001`) and target standard account `GoldRecoveryDrill` (SID ending `1007`) ran on the **same Windows computer**. This was actual cross-account execution, not simulated independent keys or another same-account smoke. It does not establish replacement-machine recovery.

### Fixtures, provenance and observed outcomes

Fresh, isolated synthetic profiles contained one 15-Pae SHOP_SELL publication of `8,000,000 MMK`, two registered items, completed `SALE-000001` and one encrypted pending checkout. Authenticated source inspection recorded branch identity, latest receipt/time, next counter `2`, original pending retry identity and payload digest. The original owner-verification fingerprint was retained separately before export; the user copied reconciliation notes to paper. Only the protected archive and application/runtime test bundle were transferred, without the source profile or Windows encryption keys. Existing enrolled profiles were preserved.

| Check                                             | Observed result                                                                                                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Settings restore under the target Windows account | Passed with the original synthetic owner credentials, dedicated backup key and independently retained fingerprint, through actual renderer handlers, preload/IPC, worker, SQLite and encryption paths. |
| Original history/evidence                         | Branch, exact rate publication, original sale/payment snapshot digest, sold-item association, pending retry identity and complete payload matched the source expectations.                             |
| Before continuity confirmation                    | Authenticated finalization was denied; inspection stayed locked with one sale and next counter `2`.                                                                                                    |
| Continuity confirmation                           | Settings reconciled the known complete synthetic history and unlocked the test profile without creating a sale or allocating a receipt.                                                                |
| Pending checkout recovery and explicit review     | Original item/customer/payment data displayed: `11` physical Yway, `15` chargeable-equivalent Yway, `937,500 MMK` payable/cash, `1,000,000 MMK` tender and `62,500 MMK` change.                        |
| Original pending completion                       | Completed once as `SALE-000002`; two sales, next counter `3`, UI pending request cleared.                                                                                                              |
| Ordinary restart through saved selection          | Relaunch without `--recovery-profile` selected the restored profile through its saved activation pointer and preserved history.                                                                        |
| Authenticated historical retry                    | Returned the same `SALE-000002` with `replayed=true`; two sales and next counter `3` remained unchanged. Neither sold item appeared in available stock.                                                |

No implementation defect was observed and no application code changed. The archive SHA-256 remained `23d11e523fe652c982b84a77056b23226f7fc53911ec7c85e79dcaf2745efe5f` after the drill. Final native runtime: **Electron 44.7.0 / embedded Node 24.21.0 / SQLite 3.53.4**; build host Node **24.20.0**.

### Fresh drill commands and retained artifacts

The local operation-owned `<drill-root>` was `C:\Users\Public\Documents\GoldShopRecoveryDrill-5764b6cd`. Temporary test tooling and synthetic profiles were retained for review outside the repository.

| Command/action                                          | Fresh drill result                                                                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run desktop:build`                                 | Passed at the tested commit.                                                                                              |
| `node <drill-root>\tools\build.mjs`                     | Test-only fixture bundle build passed.                                                                                    |
| `node <drill-root>\tools\run-source.mjs`                | Actual Windows Electron source preparation/export passed, exit `0`.                                                       |
| `node --check` on temporary wrapper/controller          | Passed.                                                                                                                   |
| `node <drill-root>\tools\target-guard.mjs` under `R`    | Denied same-account target launch as intended; guard subprocess exit `1` was expected, not a recovery failure.            |
| `Start Target.cmd` in `GoldRecoveryDrill`               | Actual Settings restore, profile handover, lock/reconciliation, checkout completion, ordinary relaunch and replay passed. |
| `Get-FileHash` on `transfer\synthetic-source.posbackup` | Matched the source SHA-256 above.                                                                                         |
| `git status -sb`; `git rev-parse HEAD`                  | Clean `master` matching `origin/master` at the tested commit.                                                             |
| `gh pr view 30 --json state,isDraft,headRefOid`         | OPEN/draft; unchanged head `d9d18c90b18491417edd770f080f504b6ca5bba1`.                                                    |

Retained evidence under `<drill-root>\evidence`: `cross-account-report.md` (the full report pasted for review), `locked-proof.json` (locked, one sale, next counter `2`), `cross-account-result.json` and `automation-progress.json` (final `ACTUAL_CROSS_ACCOUNT_RECOVERY_DRILL_PASSED`, two sales, next counter `3`, unlocked). The original pending retry was `fae12d2a-8dd0-4c28-afeb-63549c764dc5`; its complete command digest matched `64748c9b342e9640b226f51a3aac05e8e861796d85a5b6d91c2a4ce1e7866494`. These are synthetic fixture identifiers, not production credentials or customer records.

### Acceptance provenance and limits

The user created/signed into the target account and launched the test wrapper. The temporary controller supplied fixed synthetic archive/target-folder choices, the independently retained authenticated source fingerprint and synthetic credentials. It exercised actual Settings and checkout controls around the unmodified compiled application entry; the wrapper redirected `appData` only into an isolated per-account namespace. This did not test human native-picker operation, passphrase typing, keyboard/IME comfort, native-speaker wording, visual layout or physical printing.

After reading the pasted report, the reviewer stated that it satisfied the planned different-account drill and found no blocking issue in the described evidence. That acceptance was **based on report text**, without independent JSON-artifact inspection or a rerun. It does not turn automated interaction into manual acceptance.

The full unit suite, audit and unrelated native smokes were not rerun for this drill; their earlier results remain historical. This two-file documentation closeout passed `prettier --check TASKS.md docs/validation/protected-backup-restore-v1.md`, `git diff --check` and local Markdown checks (40 links / 25 heading anchors, zero failures). `git diff --cached --check` passed against an empty index; changes remain unstaged. Git printed existing LF-to-CRLF checkout-policy warnings; no unrelated files or line-ending policy were changed. No application tests/builds/native checks or repository-wide formatting were rerun for this documentation edit. No source profiles, existing credentials, business rules, migrations or PR #30 changes are part of the closeout.

Actual replacement-machine recovery remains **untested** and may proceed separately without blocking further development. Human interaction/wording/IME/printer acceptance and operational checks for key custody, media durability, clock/recovery completeness and deployment remain pending. Passing this drill is not approval for real-shop use or a guarantee against incomplete backups, missing external records or compromised Windows accounts. **Live posting remains disabled.**

## Historical implementation and review evidence

Isolated `review/protected-backup-restore-v1` from clean synchronized master `e97acde129d804912b7d0a77f1fab3505b9bbdec`. The original tracked checkout, enrolled sales lab (`%APPDATA%\gold-shop-pos-sales-lab-v1`) and PR #30 remain untouched. Destination, offline backup-key custody and supervised locked-profile restore policies were explicitly approved together by the owner before implementation. Scope, engineering boundaries and manual recovery drill: [capability](../protected-backup-restore-v1.md) and [shop rules](../shop-rules.md#protected-backup-and-restore-v1--confirmed-direction). Live financial posting remains disabled in ordinary/packaged profiles.

## PR #39 blocking-review correction — review pending

Independent review at `82b2c6b` found no remaining blocking code findings and recommended technical acceptance, subject to the historical fixture-description correction now made below. The reviewer reported **1,962 full-suite passes**, **21 repository focused tests plus 2 additional review tests**, passing typecheck/lint/application and Electron builds, formatting across all 48 PR files and whitespace. Their added forged-archive test also replaced the summary fingerprint and still rejected under the independently retained original fingerprint. These are reported independent results, not new runs by this documentation closeout. The reviewer inspected the revised handover path but did not rerun the four-process Windows smoke; that remains supplied native evidence. Actual different-account/machine recovery and deployment acceptance remain required before live use. This recommendation does not authorize merging.

Documentation closeout changes only this report and `TASKS.md`. Fresh scoped Prettier, working/staged whitespace and local documentation link/anchor checks passed. No application tests, builds, audit or native smokes were rerun for these wording changes; earlier evidence retains its original provenance.

Baseline `400ea957b3faac094b5e46ccd9df1960a30534e3` was clean. Fresh regressions first ran against its unchanged implementation:

`npm test -- electron/recovery/service.test.ts electron/recovery/ipc.test.ts -t "replacing the original|storage disappears" --no-file-parallelism`

**3 failed as expected, 7 skipped**: an archive-key holder could substitute the original owner verifier and restore normally; deleting installed pending storage allowed continuity confirmation both before confirmation and across reopen. All fixtures and profiles were isolated and synthetic.

Correction introduces the separately retained fingerprint approved during this review. Restore captures the independent fingerprint, rejects an archived credential mismatch before staging, then still checks the original owner passphrase. The fingerprint is never supplied automatically from the archive. Installed encrypted pending evidence is retained/re-read; missing unresolved requests and missing manifests block confirmation. Exact committed sale/inventory retry payloads, verified against complete history, can establish resolution without resurrecting commands.

| Command/check                                                                                                   | Fresh correction result                                                                |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `npm test -- electron/recovery/ src/app/BackupControls.test.tsx src/locales/i18n.test.ts --no-file-parallelism` | 21 passed, 6 files                                                                     |
| `npm test -- --no-file-parallelism`                                                                             | 1,962 passed, 65 files; final run 129.67 seconds                                       |
| `npm run typecheck` / `npm run lint`                                                                            | Passed                                                                                 |
| `npm run recovery:smoke` (includes application and Electron builds)                                             | Passed four processes: prepare, verify, relaunched handover, ordinary-selection reopen |
| Scoped formatting and working/staged whitespace                                                                 | Passed on the complete correction diff                                                 |
| `npm run format:check`                                                                                          | Failed: 219 unchanged CRLF-only baseline files; no unrelated normalization             |

Approval provenance is the actual owner reply to the three grouped questions in this implementation conversation: **“Approve this destination policy”**, **“Approve this recovery-key policy”**, **“Approve this restore policy”**. During this correction the owner also answered **“Approve a separately retained owner-verification fingerprint”**. [Authoritative scope](../shop-rules.md#protected-backup-and-restore-v1--confirmed-direction). These establish policy only; implementation review and operational acceptance remain pending. The independent reviewer's 1,955 serial passes and earlier two parallel credential timeouts are reported evidence, not reruns by this correction.

Fresh outer runtime: Node **24.20.0**, npm **11.19.0**; native Windows x64: Electron **44.7.0**, embedded Node **24.21.0**, SQLite **3.53.4**. Dependencies, applied migration SQL and original owner credentials are unchanged. No audit or unrelated native suite rerun is claimed.

### Actual handover and pending-preservation evidence

The final `npm run recovery:smoke` creates only operation-owned synthetic profiles. `prepare` exports and restores through independent protection keys and the actual target-profile worker. `verify` exercises the preload/IPC/UI, proves a missing unresolved browser request blocks continuity, restores that exact encrypted request, confirms continuity, completes/replays `SALE-000002` once, then reloads a new document after removing the now-resolved pending request. It exports a fresh archive, calls the actual restore IPC and **Open restored profile** IPC, and verifies that the atomic `active-recovery-profile-v1` pointer selected the new target.

Open restored profile calls real Electron `app.relaunch`/quit. The drill injects only the isolated test entry and namespace for relaunch, never normal enrolled paths. The relaunched `handover` child runs the normal selection helper before setting `userData`, checks that the explicit target agrees with saved selection, reads both original sales/counter `3`, proves the fresh restore is locked and confirms reconciled continuity. Its success/PID evidence is written only after the assertions and database close. The launcher waits for that child to exit before `reopened`, which receives **no target path or `--recovery-profile` argument** and resolves solely through the persisted selection pointer. It verifies unlocked state, the same branch/history and `SALE-000002`/counter `3`. This exercises the production selection helper and actual IPC handover with a dedicated harness main entry; it does not claim that ordinary `desktop:start` was separately manually launched.

Local retained synthetic evidence: `C:\Users\R\AppData\Local\Temp\pos-protected-smoke-OCIHSG`, including `handover-success.json`, protected synthetic archives and 12 screenshots. Both languages at 375/768/1280 CSS px passed document-width checks; focused fingerprint controls retained focus while resizing. Fresh narrow Burmese restore screenshot was visually inspected for glyph rendering, label/help separation and no horizontal clipping. This is agent-run evidence, not native-speaker, owner IME or different-account acceptance. All temporary profile directories were removed only after the child processes exited; existing source/lab profiles were not opened.

Formatting detail: an intermediate correction check reported 220 warnings, including one then-unformatted changed harness file; scoped formatting corrected it. Final `npm run format:check` exits **1**, with **219** warnings. A read-only Node/Prettier comparison of every listed file against `HEAD` found **219 unchanged CRLF-only files, zero exceptions**. The check does not alter files or global Git settings. Scoped Prettier, local Markdown links/anchors, and working/staged whitespace were checked separately. PR #30 remains untouched.

Final scoped commands: `$changed = @(git diff --cached --name-only); & .\node_modules\.bin\prettier.cmd --check $changed`, `git diff --check`, and `git diff --cached --check`. The temporary read-only Markdown checker found **125 local links / 71 heading anchors, zero failures**. The baseline formatting comparison and link checker ran as `node "$env:TEMP\pos-recovery-review-checks.mjs" --format --links`; the helper is local validation tooling, not an application or committed file.

### Exact correction scope

The 25-file correction changes recovery validation/transport/UI, directly related regressions, the native harness and documentation. Migration-name mentions in architecture/database/report are corrected to the actual existing identity; no migration code changes.

```text
README.md
TASKS.md
docs/architecture.md
docs/database.md
docs/open-questions.md
docs/protected-backup-restore-v1.md
docs/security.md
docs/shop-rules.md
docs/validation/protected-backup-restore-v1.md
electron/preload.cts
electron/protected-recovery-smoke.ts
electron/recovery-worker.ts
electron/recovery/ipc.test.ts
electron/recovery/ipc.ts
electron/recovery/ownerFingerprint.test.ts
electron/recovery/ownerFingerprint.ts
electron/recovery/service.test.ts
electron/recovery/service.ts
electron/recovery/workerRunner.ts
scripts/protected-recovery-smoke.mjs
src/app/BackupControls.test.tsx
src/app/BackupControls.tsx
src/locales/en.json
src/locales/my.json
src/services/protectedRecovery.ts
```

## Initial reported commands and results at `400ea957` — historical

Outer runtime: **Node 24.20.0 / npm 11.19.0**. Native Windows x64 runtime: **Electron 44.7.0 / embedded Node 24.21.0 / SQLite 3.53.4 / Chromium 152.0.7977.130**. No dependency or lockfile changes; `package.json` adds `recovery:smoke` only.

| Command/check                                                                                                                                           | Fresh result                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test -- electron/recovery/ src/app/BackupControls.test.tsx src/locales/i18n.test.ts electron/inventory/store.test.ts electron/rates/store.test.ts` | **50/50 passed, 7 files**: archive crypto/header authentication, independent-key transfer, locked restore, continuity confirmation, worker/IPC redaction, UI secret clearing and store upgrade |
| `npm test`                                                                                                                                              | **1,955/1,955 passed, 64 files**: full repository suite including all recovery, sale, voucher, inventory, rate, authorization and exact-domain tests                                           |
| `npm run typecheck`                                                                                                                                     | Passed: ordinary (`tsc -b`) and dedicated shared-service smoke (`tsconfig.shared-service-smoke.json`) configurations                                                                           |
| `npm run lint`                                                                                                                                          | Passed, no disabled rules                                                                                                                                                                      |
| `npm run desktop:build`                                                                                                                                 | Passed: `npm run build` and `npm run build:electron` (including `recovery-worker.js` and `protected-recovery-smoke.mjs`)                                                                       |
| `npm run recovery:smoke`                                                                                                                                | Passed all **three Windows Electron processes** (`prepare`, `verify`, `reopened`); details below                                                                                               |
| Scoped `npx prettier --check` over all 46 changed/new files                                                                                             | Passed                                                                                                                                                                                         |
| `npm run format:check`                                                                                                                                  | **Failed: 219 unchanged CRLF-only baseline files** in this fresh Windows worktree; not a repository formatting pass                                                                            |
| `git diff --check` / `git diff --cached --check`                                                                                                        | Passed, including the populated staged diff                                                                                                                                                    |
| Local Markdown link and heading-anchor verification                                                                                                     | Passed across all modified/new documentation files                                                                                                                                             |

## Coverage and native evidence

- **Portable encrypted archive and key custody (`electron/recovery/archive.ts`, `electron/recovery/service.test.ts`):**
  - Verifies `scrypt` (`N=32768, r=8, p=1`, 32-byte random salt, 64 MiB memory bound) + `AES-256-GCM` (12-byte random nonce, 16-byte authentication tag, authenticated version/header).
  - Enforces the 15-code-point minimum and 1,024-UTF-8-byte maximum on both passphrases and rejects using the owner login passphrase as the backup key.
  - Preserves Unicode Burmese text, exact rational numerator/denominator strings, migration identities/checksums, branch identity, sequence state and immutable associations without coercion.
  - Decrypts DPAPI-protected sale/payment and pending-checkout evidence in memory only during export, and re-seals under an independent protection context (`source-key A` → `target-key B`) during restore, with zero plaintext customer staging files.
- **Supervised fresh-profile restore, continuity lock and pending recovery (`electron/recovery/service.ts`, `electron/recovery/migration.ts`, `electron/recovery/activation.ts`):**
  - Appended migration 4 (actual recorded identity `protected-profile-recovery-v1`) adds `recovery_control` and `recovery_audit` without altering migrations 1–3.
  - Restored profiles start with `recovery_control.locked = 1`. Rate publication/reconfirmation, inventory registration and sale protection/finalization fail closed with `restore_continuity_locked` at the shared owner/SQLite boundary while locked.
  - Wrong owner passphrases, wrong backup keys, existing destination paths, tampered ciphertext/headers, and authenticated archives with contradictory migration/sequence/business rows fail closed and clean up only operation-owned staging directories while preserving existing files.
  - Continuity confirmation requires fresh owner authentication, exact reconciliation of `lastReference`, `lastAtUtc` and `nextCounter`, installation of any restored pending requests (`restored-pending-v1`), and explicit continuity/pending-review attestations.
  - After continuity confirmation, historical committed retry replay returns original `SALE-000001` without allocating a new reference or repeating stock/payment effects, and the next new sale allocates `SALE-000002`.
- **UI, preload/IPC and native three-process Windows smoke (`npm run recovery:smoke`):**
  - `src/app/BackupControls.tsx` and `electron/recovery/ipc.ts` provide bilingual English/Burmese recovery controls on `/settings`, clear passphrase fields immediately on submit, validate main-frame/origin senders, capture bounded own-data inputs and return redacted error codes.
  - Process 1 (`prepare`): enrolls a synthetic source profile, publishes/confirms one **15-Pae SHOP_SELL rate of 8,000,000 MMK**, registers two synthetic items, finalizes `SALE-000001` (`937,500 MMK`) and captures one encrypted sale pending request; **inventory pending data is null**. It exports a protected archive, verifies the source archive bytes remain unchanged through independent-key restore, re-exports and performs target-profile worker restore. This fixture does not publish a 16-Pae rate or provide inventory pending evidence, and this phase does not test same-passphrase reuse or destination conflicts.
  - Process 2 (`verify`): exercises target-profile worker restore and UI/preload/IPC, verifies restored history, installs pending requests, confirms continuity and continues as `SALE-000002`. **Correction:** this original phase did not invoke Open restored profile or activate a selection pointer.
  - Process 3 (`reopened`): reopened a fixed target path, verified unlocked state and preserved history/counter. **It did not verify restart through saved selection.** Bilingual screenshots/width checks were performed in `verify`, not `reopened`. The original activation-coverage claim was inaccurate; the correction harness exercises that path directly.
  - Retained local synthetic smoke artifacts and screenshots: `C:\Users\R\AppData\Local\Temp\pos-protected-smoke-Iss9l3` (`screenshots/{en,my}-{375,768,1280}.png` and synthetic `.posbackup` archives). Temporary synthetic database profiles were removed after all child processes exited.

## Failures found and resolved during implementation

- **Target-profile Windows DPAPI context (`electron/recovery-worker.ts`, `electron/recovery/workerRunner.ts`):** Early native testing showed that sealing `safeStorage` blobs inside the exporting Electron process bound them to the source profile's `Local State` encryption context rather than the fresh target profile's context. Restore now spawns a dedicated non-window Electron worker with `--user-data-dir` set to the staged target profile, passes credentials once over a private Node IPC pipe, seals all restored sale/payment/pending-checkout blobs inside that target context, verifies readability, and publishes the complete target directory atomically.
- **Migration head expectations in existing store upgrade tests (`electron/rates/store.ts`, `electron/inventory/store.test.ts`, `electron/sales/store.test.ts`):** Appending migration 4 (`protected-profile-recovery-v1`) caused existing upgrade assertions expecting migration head `3` to fail (`expected 4 to be 3`, including a second reopen assertion in `electron/inventory/store.test.ts` caught during the full-suite run). Those head assertions were updated to `4` while keeping all prior identity, rate, inventory and migration-checksum preservation checks intact.
- **Window teardown listener removal in native smoke (`electron/recovery/ipc.ts`, `electron/protected-recovery-smoke.ts`):** An initial full native smoke run failed during `verify:continued-sale` cleanup because `window.destroy()` ran before `attachRecoveryIpc`'s detacher removed the `did-finish-load` listener on `window.webContents` (`TypeError: Object has been destroyed`). Guarded `removeListener` with `!window.isDestroyed()` and invoked detachers before destroying the test window; subsequent `npm run recovery:smoke` runs passed all three processes cleanly.
- **Duplicate field label on Settings (`src/app/BackupControls.tsx`):** Visual inspection of the initial native screenshots revealed `"Recovery action"` / `"လုပ်ဆောင်ချက်"` rendered twice because both `<legend>` and `<label htmlFor="recovery-mode">` used `t("recovery.action")`. Removed the redundant `<legend>` and regenerated/inspected the `375`/`768`/`1280` screenshots in `pos-protected-smoke-Iss9l3`.

## Remaining acceptance and deployment limits

Independent technical review was accepted and the actual different-Windows-account drill passed as recorded above. **Replacement-machine recovery remains untested**. Owner/native-speaker review of the new Burmese recovery wording, physical Burmese keyboard/IME comfort, human native-picker operation and physical-printer checks remain pending. The earlier simulated independent keys (`Key A` → `Key B`) and same-account native smoke retain their original scope; the later automated cross-account drill establishes a separate Windows account on one computer, not a replacement workstation or human usability acceptance.

Backup rotation/scheduling, external media durability, lost owner/backup passphrase recovery, multi-device synchronization, automatic repair and Pawn workflows remain unimplemented or OPEN. Live financial posting remains disabled.
