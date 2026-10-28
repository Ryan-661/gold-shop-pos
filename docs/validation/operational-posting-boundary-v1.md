# Operational posting boundary v1 - validation

Status: **draft implementation for independent review; live posting remains disabled**. Evidence date: 2026-10-28 (client date). The owner explicitly approved both policies for implementation only. No real profile, opening entry, activation or cutover was performed.

## Capability and guarantees

The shared owner/SQLite policy checks sale, pawn, Daily Books and correction preparation/commit at trusted service boundaries. Each sensitive operation still authenticates freshly; restart retains posting state only for an unchanged valid protected profile/artifact. Deactivation retains guarded inspection, verified-uncommitted cancellation and existing rate/stock preparation. State, protected local grant and immutable audit/retry outcome commit atomically. No financial formulas, balances, custody rules or numbers change.

An independently retained expected manifest digest is mandatory in authenticated review and bound to activation alongside exact target/revision, source and readiness references. It is never autofilled from the installation. Full raw-content checks run at startup/review/activation and financial write checkpoints, including after credential verification and final store validation. Electron uses `original-fs` to hash ASAR containers as actual files. No mtime cache or continuous monitoring is claimed; a hostile process racing reads/commit or an already compromised Windows account is outside this guarantee. Detection latches posting blocked in that process.

V5 exports posting history/protected requests, excludes the local grant and creates a disabled target/new instance with continuity locked. Reconciliation alone never activates. Nonempty unclassified V1-V4 targets remain blocked after reconciliation. Synthetic descendants cannot activate; copying an active operational profile into lab/rehearsal fails startup. Existing migrations 1-7 remain byte-identical.

## Exact source and candidate

- Clean build source: **`8f085a40fe138bbd964b4b3c6a087c9877f37b62`**, based on `45c491ce012e50cf7a0cedde00f1fcb007a39527`.
- [Byte-preserved V2 manifest](../release-candidates/operational-posting-8f085a4/candidate-manifest.json), [digest](../release-candidates/operational-posting-8f085a4/candidate-manifest.sha256), [source provenance](../release-candidates/operational-posting-8f085a4/source-provenance.json), [sanitized results](../release-candidates/operational-posting-8f085a4/validation-summary.json).
- Manifest SHA-256: `d0bef15207f242c6cd57af7170b29691697ab8085cd5fdd7bbfa60ff5d1335f5`.
- All **300** recorded source-file SHA-256 values matched that commit's Git blobs. Lockfile hash: `2249eb6c4d2e22a65a305bfcb25385d69ef073701a22afecba0fba12c35bb74e`. Build status was empty and diff digest was the SHA-256 of empty bytes. Package `0.1.0`, pinned Electron `44.7.0`, unsigned portable Windows x64.
- Software-only ZIP: `GoldShopPOS-POSTING-SYNTHETIC-8f085a4-40219260.zip`; SHA-256 `37e4fff65263373400d09bc42081350f1cd37b27e621c6b535a8064de87f7119`. No credentials, profiles, archives, customer data or TEST databases are shipped or committed.
- The later evidence-only commit changes documentation/manifests, preserving the exact application/build/test inputs used for this candidate. No files in the frozen candidate or installation were rebuilt or edited during acceptance checks. No release or candidate approval is implied by a matching hash.

## Fresh source checks

| Check                           | Command/result                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete suite on frozen source | `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=json --outputFile=PRIVATE_TEMP_REPORT`: **2,180/2,180**, **86 files**                                                |
| Typecheck                       | `npm run typecheck`; `npx tsc -p tsconfig.electron.json --pretty false`: passed (Electron check also repeated by both build commands)                                           |
| Lint                            | `npm run lint`: passed                                                                                                                                                          |
| Build                           | `npm run desktop:build`; clean-commit `npm run workstation:build`: passed                                                                                                       |
| Package and identity            | `npm run workstation:package -- ABSOLUTE_FRESH_DIRECTORY`; `node scripts/verify-workstation.mjs DIRECTORY EXPECTED_DIGEST`: passed on candidate and installed copy before/after |
| Scoped formatting/whitespace    | Changed-source Prettier and `git diff --check`: passed; final evidence files checked before commit. No fresh whole-repository formatting pass is claimed.                       |

New synthetic coverage includes authorization/identity failures, stale reviews/payloads, wrong independent digests, runtime changes including same-size/mtime edits, proof expiry, all financial operation guards, atomic rollback, deactivation with pending requests, restart, V5 continuity, nonempty V4 blocking, lost responses/replay, uncertain cancellation, fixed IPC sender validation and bilingual UI.

## Native operational harness - supporting checkout evidence

`npm run posting:smoke -- ABSOLUTE_CANDIDATE EXPECTED_DIGEST` does **not** rebuild. The compiled test entry is excluded from the distribution graph; it hashes the actual frozen candidate but runs checkout owner/service/IPC/UI code. Its temporary operational fixtures and readiness attestations are explicitly synthetic/simulated. This is not activation of an installed or real operational profile.

All **seven process phases** passed: default denial and fixed-IPC bilingual designation/review/activation; synthetic guarded pawn/write and A5 PDF generation; active cold restart with fresh authentication; protected V5 worker export/restore and continuity without autoactivation; separate target activation/restart; pause and historical activation replay without reenabling; disabled cold restart; rehearsal isolation. English/Burmese screenshots at 375/768/1280 widths and sampled Tab/Shift+Tab showed visible focus and no horizontal overflow; these remain agent-operated checks.

Across **37** measured full-content checks, elapsed time was **427-689 ms**, mean **523 ms**, on this machine. Multiple checkpoints add latency; no cache weakens them. This is observed rehearsal performance, not a performance guarantee.

## Installed executable - frozen-file rehearsal

The verified copy was launched with its marked temporary workstation-rehearsal root. Its actual packaged recovery worker restored the retained synthetic V4 archive under a fresh protection context, preserving the source archive hash and starting disabled/continuity-locked/synthetic. Private tooling published the worker output and selected that fixture; this was **not** a fresh UI restore-dialog walkthrough or replacement-machine drill. No source Windows profile or protection keys were copied, but the drill still used the **same physical machine/current Windows account**.

Installed English/Burmese Settings show synthetic purpose, saved/effective disabled state and an ineligible launch; preparation stays disabled and the independent expected digest stays empty. Both saved pawn cases show current principal **1,000,000**; reversed-payment history/refund **800,000 / 220,000**, and reversed-settlement history/refund **0 / 1,020,000**. Both original/reversal links focus the correct retained evidence. New pawn posting remains disabled. Cold process close/reopen retains selection/history and disabled state; the pawn ledger needs a new owner credential. These are agent-operated checks, not Ryan's acceptance.

Through the installed saved-ticket action and native Microsoft Print to PDF dialog, four two-page **A5** tickets were generated (both cases, both languages). All eight pages measure approximately **419.52 x 595.32 pt** and were visually inspected for reference/page labels, current/historical principal and refunds, linked history, glyph rendering and clipping. Driver output lacks extractable text, so content verification is visual. No physical-printer or native-speaker acceptance is claimed.

After exit, **all 242 candidate and all 242 installed files remained unchanged**. The preserved historical `45c491c` candidate, its installation (242 files each) and ZIP hash also still match their retained digests. The original main checkout's uncommitted notes remain separate; 12 current note files received another byte-verified private backup. No profile/database/PDF/credential or private tooling is included in this PR.

## Earlier iterations and limits

The first broader development run was 111/113; two fixtures expected the previous schema/catalog. The first full run was 2,177/2,178; its legacy V1 archive also retained new posting metadata. These fixture models were corrected without relaxing archive checks. A V5 summary initially exposed a pending-ID array that the existing object-only comparator rejected; the public summary now uses a bounded count while protected requests remain in the verified database. Later focused 76/76, posting-store 28/28 and artifact 9/9 checks passed, followed by the final complete suite above.

A tiny synthetic V2 stub passed the preliminary native harness but was never a candidate. The first clean-source candidate `0b41ab4` then failed closed before activation because Electron exposed `default_app.asar` as a virtual directory. A native probe confirmed it; raw filesystem verification fixed the mismatch. That rejected candidate is preserved privately and superseded by the separately built/hashed `8f085a4` candidate. A duplicate fixture marker write and private UI selection/wait helpers also needed correction; neither failure was recorded as a pass. The initial ZIP attempt rejected an old runtime timestamp; the completed ZIP clamps ZIP metadata timestamps without changing candidate bytes.

## Remaining deployment gates

Independent technical acceptance, replacement-physical-machine/account recovery, Ryan's personal wording and keyboard/IME acceptance, physical-printer acceptance, actual opening stock/cash/responsibilities and owner-authorized activation/cutover remain pending. No automated Burmese IME typing was repeated. Stock collection stays on hold: sheets empty and counter/register custodian/checker UNKNOWN/PENDING. Final opening cash must be counted at eventual cutover. Approved paper servicing/manual cash reconciliation is documented in the runbook; it creates no software loans or real entries here.
