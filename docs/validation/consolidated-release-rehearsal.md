# Consolidated synthetic Windows release rehearsal

Status: automated synthetic rehearsal complete; technical review pending. Baseline master
`06376546f393cfc001333d62756b8bac9757e31d`. No merge, live activation or cutover is authorized.

## Candidate boundary

This milestone builds a **separate synthetic-only portable Windows executable**.
It contains fixed test walkthroughs and public synthetic fixtures, not a normal
operational entry. Its visible title, executable name, package name and manifest
identify it as synthetic. The operational verifier rejects its manifest. Normal
packaged `--sales-lab` rejection and posting defaults remain unchanged.

`npm run rehearsal:build` builds the production renderer and the separate fixed
test graph. `npm run rehearsal:package -- ABSOLUTE_FRESH_DIRECTORY --synthetic-rehearsal`
packages it without overwriting a directory. Copy that directory to a new installation,
then run `npm run rehearsal:run -- ABSOLUTE_INSTALLED_DIRECTORY INDEPENDENT_MANIFEST_SHA256`.
The runner checks the exact installed bytes before/after every process. It retains
profiles and evidence instead of deleting them. No real enrollment/profile is selected.

The fixed entry requires a marked, direct temporary directory and rejects unexpected
arguments and nested links before importing a walkthrough. The protected worker remains
a separate fixed IPC entry. Test credentials, seeding, injected clocks and OS events are
test fixtures, not operational authority. User-entered business attestations are exercised
explicitly; signing in does not supply them.

## Evidence scope

One frozen package consolidates eight existing native walkthroughs: sale/lookup,
owner sessions, stocktaking, exchange, buyback, pawn, Daily Books and Operations Desk.
Each uses its own synthetic profile; this is **not a single shared-profile trading day**.
The session walkthrough uses the production session-enabled UI; older capability
walkthroughs also exercise the retained per-attempt credential integration. Those
older paths must not be described as session-enabled UI acceptance.

Native Windows SQLite, DPAPI, protected archives/worker and Chromium A5 PDF generation
are real. Native file-picker choices and OS print completion are substituted where the
existing walkthrough injects them. Some business records are seeded through trusted
test fixtures. Injected date transitions do not establish clock provenance. Results
below identify these distinctions and actual completed phases.

## Frozen candidate and fresh execution

Built and run on **5 November 2026** from clean source
`d8d37702d7b92d128a4e2b34b793a57aeb65f32d` (base above). The subsequent evidence
commit changes documentation only; no rebuild or substitution of installed bytes.
The unsigned portable copy was installed into a new directory, not registered with Windows.

- [Exact 275-file manifest](../release-candidates/consolidated-synthetic-d8d3770/candidate-manifest.json):
  SHA-256 `7172439d39de9b71b66a768392af0cf6e7ef2d1de8800bd1857da5b503d6afbe`.
- `GoldShopPOS-SYNTHETIC.exe`: 246,302,208 bytes;
  SHA-256 `2529b494f4123f152bce346051f7bd855ef95006424a561953cf17c49a3d1ba8`.
- Host: Windows x64, Node **24.20.0**, npm **11.19.0**. Installed runtime:
  Electron **44.7.0**, Node **24.21.0**, Chromium **152.0.7977.130**, SQLite **3.53.4**.
- [Source/runtime provenance](../release-candidates/consolidated-synthetic-d8d3770/source-provenance.json)
  records the source tree, empty source diff, lock hash and OS version.
  [Run summary](../release-candidates/consolidated-synthetic-d8d3770/validation-summary.json)
  records every process result/time, profile counters and PDF hashes/page counts.

Local artifacts remain under `%TEMP%/pos-consolidated-release-nrfXGa`: `candidate-1`,
`installed-1`, `evidence-1/run.json`, PDF review and preservation/validation logs.
The independently retained manifest digest is outside the installation. Verification
passed before/after every phase and after completion. All 32 startup receipts identify
the installed executable and `app.isPackaged === true`. No checkout Electron executable
was used for these phases. The artifact verifier reads the artifact's exact manifest
bytes, rather than relying on a possibly CRLF-converted documentation checkout.

| Installed workflow      | Fresh phases | Result and limits                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sale / inventory lookup | 3            | Complete paginated lookup (including the later page), synthetic keyboard/scan input, 937,500-MMK exact pricing, mixed payment/change, fractional-payment rejection, protected precommit/lost-response recovery, stock removal and unchanged `SALE-000001`/next counter 2 after restart.                                                                                                                                                                  |
| Owner session           | 5            | Incorrect-login denial, session-enabled routine reads/sale/print without re-entering a credential, explicit rate reconfirmation and fresh rate-publication/backup authorization, manual Lock, pending identity preserved, expiry and simulated Windows lock/suspend, protected restore/replay and sign-in required after restart. `BrowserWindow.close()` followed by normal `app.quit()` succeeds: no shutdown exception, timeout or force termination. |
| Stocktaking             | 5            | Expected 3 pieces; found 1, missing 2, duplicate 1, unexpected 1. Immutable report, pending scan recovery, backup/restore and restart pass. Source/target retain 3 inventory records, zero sale/payment/movement/pawn/buyback rows and all official next counters 1. A resumed unfinished count appends observations, not stock.                                                                                                                         |
| Exchange                | 5            | Customer pays, zero external payment and shop-pays cases; independent purity/rates, mixed channels/change and separate offset. Source has 3 linked SALE/BUY outcomes; restored pending request completes once as `SALE-000004` / `BUY-000004`; both next counters 5 after saved-selection restart/replay.                                                                                                                                                |
| Buyback                 | 5            | UI calculation/deduction/review, 640,000-MMK payout, used-gold holding separate from retail stock, history, protected pending restore and once-only second purchase. Restored BUY next counter 3; existing SALE next counter remains 2.                                                                                                                                                                                                                  |
| Pawn                    | 4            | Precommit restart and lost-response recovery; Day-35 principal reduction, Day-45 zero extra interest / Day-46 8,000 interest; settlement enters paid-awaiting-return before separate return and replay. Partial interest, overdue extension and protected pending restore pass. Two contracts remain, PAWN next counter 3. These date transitions use an injected test clock, not backdated-entry permission.                                            |
| Daily Books             | 3            | Applied cash/change and separate electronic totals; expected 2,740,500, counted 2,740,000, discrepancy −500; uncertain close recovery, restored later cash-in, stale close and restart preserve evidence. Principal repaid 1,000,000 remains separate from interest 20,000.                                                                                                                                                                              |
| Operations Desk         | 2            | Protected dashboard/customer/report/payment inspection, bilingual lookup/layout and restart denial pass; no authority obtained from renderer flags. Seeded records are explicitly fixtures.                                                                                                                                                                                                                                                              |

The exchange source additionally asserts sale totals **2,177,500**, buyback totals
**1,920,000**, noncash offset **1,880,000**, actual cash receipts **97,500**,
actual cash payout **40,000**, MMQR in **100,000** and bank in **100,000**.
Opening 2,000,000 therefore yields expected cash **2,057,500**; the offset is never
invented cash. These are real installed-service assertions, not an independently
entered shared-profile reconciliation. Daily Books separately exercises saved counts.

Restore uses actual protected archives and target-profile worker/DPAPI re-sealing,
the separately retained original owner fingerprint, locked continuity and authenticated
recovery. Session/stocktaking/exchange/buyback reopen through the saved profile selection;
pawn/books use their existing fixed-target test reopen where specified in those harnesses.
Those paths are not conflated. Historical authenticated retry outcomes do not allocate
another number or repeat money/stock/custody effects.

## Commands, failures and validation

| Fresh command/check                                                                                                                                                                           | Result                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --no-audit --no-fund`                                                                                                                                                                 | Dependency setup invoked; its terminal completion was not retained, so no successful runtime-install claim. Electron's downloaded binary was absent at packaging. Copied 73 existing pinned 44.7.0 runtime files into this isolated checkout and verified every SHA-256 against the unchanged source runtime; `npm ls --all --json` then passed. No dependency/lockfile change. |
| `npx vitest run electron/rehearsalPolicy.test.ts electron/workstation-package.test.ts electron/workstation.test.ts`                                                                           | **12 passed**. Strict marked temporary roots, nested junction rejection, fixed arguments and synthetic/operational verifier separation.                                                                                                                                                                                                                                         |
| `npm test -- --maxWorkers=2 --testTimeout=30000`                                                                                                                                              | **Failed: 2,507 passed, 1 failed**, 114 files. Unchanged English posting-review focus assertion received the result region instead of the captured-review heading. No financial failure.                                                                                                                                                                                        |
| `npx vitest run src/app/PostingControls.test.tsx --testTimeout=30000`                                                                                                                         | **14 passed** isolated. Competing focus timing remains a known test instability; no unrelated posting UI rewrite.                                                                                                                                                                                                                                                               |
| `npm test -- --maxWorkers=1 --testTimeout=30000`                                                                                                                                              | **2,508 passed / 114 files**, 344.30 seconds. Repeated only to resolve the preceding full-run failure; the initial failure is retained.                                                                                                                                                                                                                                         |
| `npm run typecheck`; `npx tsc -p tsconfig.electron.json --pretty false`                                                                                                                       | Passed application/shared/Electron checks. Initial new-verifier declaration error was corrected before freeze.                                                                                                                                                                                                                                                                  |
| `npm run lint`                                                                                                                                                                                | Passed.                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run rehearsal:build`; `node scripts/build-workstation.mjs`                                                                                                                               | Passed production renderer/TypeScript, separate synthetic graph/preload, and unchanged normal workstation graph.                                                                                                                                                                                                                                                                |
| `npm run rehearsal:package -- <ROOT>/candidate-1 --synthetic-rehearsal`                                                                                                                       | Passed from clean frozen source. Initial attempt failed before artifact creation because runtime `dist/version` was missing; runtime-copy correction above resolved it.                                                                                                                                                                                                         |
| Copy fresh candidate directory to `<ROOT>/installed-1`, then `npm run rehearsal:run -- <ROOT>/installed-1 7172439d39de9b71b66a768392af0cf6e7ef2d1de8800bd1857da5b503d6afbe <ROOT>/evidence-1` | **32 phases passed**, one installed candidate, exit 0. No phase retry, timeout, forced process termination or artifact rebuild.                                                                                                                                                                                                                                                 |
| Scoped Prettier; `git diff --check`; `git diff --cached --check`; relevant documentation links                                                                                                | Passed; final evidence-only edits receive scoped checks, not another application-suite run.                                                                                                                                                                                                                                                                                     |
| `npm run format:check`                                                                                                                                                                        | **Failed: 436 files at that point**, including two then-unformatted new files, subsequently scoped-formatted. All **434 unchanged baseline files** were independently compared with HEAD after CRLF-pair normalization and with Prettier output: every failure was CRLF-only. No baseline normalization or PR #30 change. A full pass is not claimed.                           |
| `npm audit --json`                                                                                                                                                                            | **Failed: 13 moderate / 3 high**, including Electron, Vite and transitive undici findings. Snapshot in local audit log; no automatic update/upgrade. Offline synthetic success does not clear this deployment dependency/security gate.                                                                                                                                         |

`<ROOT>` above is the retained invocation-owned temporary root named earlier.
Manifest/dependency/source hashes and all original failure logs remain available there.
No reproducible application blocker appeared during installed execution; repository
changes are the test-only package/runner/verifier, native-harness compatibility and
normal-close evidence, configuration for generated test output, and this report/provenance.
No financial engine, schema/migration, permission, exact arithmetic or business rule changed.

## Layout and PDF inspection

Fresh native capture produced **154 PNGs of UI and print views** across the eight workflow profiles,
including English/Burmese narrow and desktop views. These are automated input/emulation
and renderer captures; not physical typing or native-speaker approval. Representative
checkout, saved voucher, lock/rates and report screens were visually inspected.

`pypdfium2` 5.14.0 / Pillow 13.0.0, already installed outside the repository, inspected
all **18 PDFs / 41 pages**: A5 dimensions and nonempty content throughout. Representative
ordinary/continuation raster pages were inspected, including Burmese payment sections:
payments stay together, references/page numbers remain visible, exact physical and
chargeable values are separate, and no internal workshop/profit/supplier notes appear.
Only combined retail allowance is shown to the customer. Synthetic notices remain.

| Fresh PDF pair (English / Burmese)       | Pages        |
| ---------------------------------------- | ------------ |
| Sale voucher; session sale voucher       | 1 / 1 each   |
| Buyback voucher                          | 1 / 2        |
| Exchange ordinary; long-content exchange | 2 / 3; 3 / 3 |
| Pawn source ticket; overflow ticket      | 2 / 2 each   |
| Stocktaking ordinary; overflow           | 2 / 2; 5 / 6 |

Multipage documents are reported as such, not promised to fit one page. Actual OS print
completion was substituted with real Chromium PDF generation. Physical A5 printing,
semantic Burmese review and IME comfort remain pending without repeated requests.

## Preservation and historical evidence

Before/after read-only snapshots agree for **all 18 pre-existing worktrees**: HEAD,
porcelain status and staged/unstaged binary-diff hashes. Both stashes and the seven
unrelated Operations Desk edits are intact; frozen candidate worktrees are unchanged.
No real profile was selected or enrolled. Existing background development processes were
left running. Root master stays at the requested baseline. PR #30 remains draft at
`d9d18c90b18491417edd770f080f504b6ca5bba1`, with unchanged update time.
Earlier financial, cross-account, PDF and native reports remain historical; this report
does not reclassify their pending human/hardware or deployment acceptance.

## Remaining acceptance

Human Burmese wording, physical keyboard/IME/scanner comfort, physical printing,
actual Windows screen-lock/suspend and replacement-machine recovery remain pending.
Earlier different-account recovery is historical same-computer evidence, not a fresh
cross-account result here. This package cannot establish readiness for live deployment,
an operational activation path, installation/signing/updater guarantees or cutover.
Counting remains report-only and grants no stock-adjustment authority.

Technical review is pending. Live posting, real opening-data entry, cutover and merge
remain unauthorized. No subsequent POS milestone has started.
