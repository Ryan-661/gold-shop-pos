# Narrow Owner Corrections v1 validation

Baseline: synchronized `master` at `873f45dd6315ea5e69c1af02e177933b87f7e3e4`; branch `review/owner-corrections-v1`. Technical acceptance and human workflow/wording/IME checks remain pending. Only fresh isolated synthetic profiles are used. Existing enrolled profiles and PR #30 are untouched; live posting remains disabled.

## Fresh automated checks

Repository runtime: Windows x64, Node **24.20.0**, npm **11.19.0**. Native runtime: pinned Electron **44.7.0**, bundled Node **24.21.0**, SQLite **3.53.4**, Chromium **152.0.7977.130**. No dependency or lockfile changes.

| Command                                                                                                                                                                           | Result                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm test -- src/core/operations/ownerCorrections.test.ts electron/corrections src/app/OwnerCorrectionsPage.test.tsx src/locales/i18n.test.ts --maxWorkers=2 --testTimeout=30000` | **41 passed / 5 files**, 27.29 seconds                                                            |
| `npm test -- --maxWorkers=2 --testTimeout=30000`                                                                                                                                  | **2,102 passed / 79 files**, 95.56 seconds                                                        |
| `npm run typecheck`                                                                                                                                                               | Passed, including dedicated shared-service configuration                                          |
| `npm run lint`                                                                                                                                                                    | Passed                                                                                            |
| `npm run corrections:smoke`                                                                                                                                                       | Passed; includes application and Electron builds, three UI/recovery processes plus restore worker |
| `npm run build:electron`                                                                                                                                                          | Passed again after the test-only Books fixture-clock adjustment                                   |

Coverage includes applied cash versus tender/change; mixed/electronic/partial ineligibility; missing physical confirmations; unsupported/coercible runtime inputs without hooks; same-customer annotations retaining original source; exact pawn pre-payment state and rounding restoration; source/retry mismatch; final owner-state change during credential work; per-record-group rollback; committed/abandoned recovery; unresolved-request write locks; stale next-day prepared requests; historical replay after midnight; damaged audit evidence; unchanged original cash-book close; protected restore and pending completion once; and an actual head-6 → head-7 upgrade preserving earlier checksums, credentials, rates and financial BLOB bytes.

The pure Day-35 reversal example verifies exact `30,150` interest, rounded `30,200`, adjustment `50` and `201,000` principal restored, with Day-46 debt using original issue-date boundaries. Full-suite coverage retains existing exact pricing, payment, pawn, rate-validity, authorization, migration and recovery checks; new formatter/UI evidence does not replace financial checks.

## Fresh native evidence

`npm run corrections:smoke` uses the built React screen → sandboxed fixed preload → guarded IPC → existing owner → synchronous SQLite path with renderer networking disabled. Source fixture: one `937,500` all-cash sale with `1,000,000` tender, one `1,000,000` pawn with a `220,000` cash payment, and protected pending descriptive evidence. Test clocks are injected and advance monotonically; no Windows clock/profile is modified.

1. Incorrect owner proof is denied. Actual UI preparation/review/save reverses the sale for **937,500**, deliberately loses the commit response and recovers the same outcome without another refund/stock effect. The original item is available.
2. Actual UI reverses the pawn payment for **220,000** after displaying its reference, captured rate, original financial evidence and resulting debt. Principal is restored to **1,000,000**; original records/numbers remain.
3. Source has **2 correction events / 1 pending**. V4 export and the dedicated restore worker re-encrypt evidence for the fresh target. Writes stay locked before continuity confirmation. Independently retained counts/timestamps and existing sale/pawn reconciliation unlock only the isolated lab.
4. Original pending annotation completes once: target and a separate saved-profile-selection restart both have **3 corrections / 0 pending**. Authenticated historical sale-refund replay creates no effects. Original sale and pawn next counters remain **2**; returned stock and pawn balances persist.

Evidence remains local at `C:\Users\R\AppData\Local\Temp\pos-corrections-smoke-va1hxz`. English/Burmese review screenshots at **390 and 1100 CSS pixels** were captured and inspected for readable Unicode/wrapping and no horizontal overflow. They show a scrollable review, not every control simultaneously. Automated DOM interaction and screenshots do not establish physical keyboard/IME, native-speaker semantic approval, real cash/item handling or printer acceptance. No new correction print format is implemented.

Existing affected native runners were executed against the same built assets to avoid redundant rebuilds. All passed:

| Exact command                               | Fresh result / local evidence                                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `node scripts/sales-smoke.mjs`              | Initial, pending-restart and reopened phases; `pos-sale-layouts-BCzVQj`                                                                       |
| `node scripts/pawn-smoke.mjs`               | Prepare, source, target and reopened phases plus restore worker; `pos-pawn-smoke-rHhAtN`                                                      |
| `node scripts/books-smoke.mjs`              | Source, target and selected-profile restart plus restore worker after the fixture-clock correction below; `pos-books-smoke-xJ7Fe1`            |
| `node scripts/protected-recovery-smoke.mjs` | Prepare, verify and reopened phases; `pos-protected-smoke-QAIOxo`                                                                             |
| `node scripts/inventory-smoke.mjs`          | Initial and reopened phases; `pos-inventory-layouts-9jflla`                                                                                   |
| `node scripts/desktop-run.mjs --smoke`      | Production offline host and separate-process preference restart, exact prices, actual focused Ctrl+R/document replacement and security probes |
| `node scripts/desktop-dev.mjs --smoke`      | Development host and preference restart, exact prices, actual focused Ctrl+R/document replacement and security probes                         |

Evidence directories above are under `C:\Users\R\AppData\Local\Temp`. The protected-recovery runner builds its own separate test entry. The other runners reuse the application/Electron assets built by `npm run corrections:smoke` (and the later Books-only `build:electron`). Source/target smoke shutdown uses controlled test-process exit/window destruction; it is not a claim of a human closing/reopening the ordinary lab. The corrections launcher's final console-label edit removes its inaccurate generic mention of PDFs; this wording-only edit does not change the completed native checks. No correction PDFs were generated or claimed.

## Iterations and provenance

- An early stored-context validator incorrectly applied a no-array runtime-command validator to protected JSON containing legitimate source arrays. Replaced it with a bounded own-data top-level check followed by exact trusted-source comparison. Command validation remains strict; final focused/full/native checks above passed.
- The first resumed full run had **2,098 pass / 1 fail**: the new restore test mixed a source clock one hour behind wall time with a target wall clock across Myanmar midnight. The production date guard correctly rejected the stale request. The final test uses one explicit synthetic timeline; a separate regression verifies next-day prepared requests cannot commit. Final full result above supersedes that failure without changing business-date rules.
- The first existing Books native run passed source but failed its target transaction-list assertion for the same fixture-only cross-midnight mismatch. Source had been one hour behind wall time while target selected the new date. The test-only source now explicitly starts at current time using the existing injected clock; no production clock safeguard or financial behavior changed. The failed evidence remains at `C:\Users\R\AppData\Local\Temp\pos-books-smoke-qVAxaN`.
- Legacy V1/V2 synthetic-archive tests initially retained newly added correction tables while claiming old catalogs. Their fixture projections now omit those tables and correction summaries before old-catalog verification. Old migration SQL/checksums and archive verification rules are unchanged.

Earlier Daily Books/Pawn/Sale technical reviews and lab reports remain historical. The user reported the completed Daily Books automated lab walkthrough after merged PR #41: both saved −500 discrepancies, stale-close handling, six history entries and restart passed. This is reported automated interaction, not personal human wording/IME acceptance. The earlier same-computer different-account recovery drill is historical; no new cross-account or replacement-machine result is claimed here. Audit and separate low-level SQLite smokes are not repeated because dependencies and the storage adapter are unchanged.

## Formatting, scope and documentation checks

- `npm run format:check`: **failed, 126 unchanged CRLF-only baseline files**. A read-only comparison of every warned file against HEAD and Prettier returned `allUnchangedAndCrlfOnly=true`, `exceptions=[]`. The final log is `C:\Users\R\AppData\Local\Temp\pos-corrections-final-format-OISeS3\repository-format.txt`. The intermediate count was 128 before the legitimately changed TASKS and Books harness files were formatted. No unrelated normalization, weakened formatter or PR #30 change.
- `node node_modules/prettier/bin/prettier.cjs --check` with the complete 49-file scoped path list: passed. The list is the union of `git diff --name-only` and `git ls-files --others --exclude-standard` before staging; the PR diff retains the exact file inventory. These include capability code/tests, directly affected integration/build entries and ten documentation files, with no dependency/lockfile/applied-migration edits.
- `git diff --check` and `git diff --cached --check`: passed. The staged file list/diff was reviewed before each internal commit.
- Read-only local Markdown link/anchor check across the ten changed documents: **182 links/anchors checked, no issues**.
- Original migrations 1–6 are unchanged; the actual upgrade regression compares their recorded identities/checksums and preserved credentials/rates/financial evidence across close/reopen.

## Limits and manual review

Review the [bounded capability](../owner-corrections-v1.md) and owner-confirmed rules before testing. Use synthetic sales-lab records only. Inspect the original reference/payment, reason, exact refund and resulting pawn debt; confirm simulated cash/item actions, prepare, review and save once. Restart and recover the same request; inspect returned stock, original immutable vouchers, separate refund book rows and unchanged number associations. Do not repeat a physical refund on retry.

General void/refund/stock-adjustment authority, partial/electronic reversals, correction document numbering/printing, legal/privacy retention, human Burmese/IME/printer checks and operational clock/recovery deployment remain outside this implementation. Live posting stays disabled.
