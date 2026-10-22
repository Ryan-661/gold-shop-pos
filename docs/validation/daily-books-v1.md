# Daily Books v1 validation

Implementation review and human acceptance pending. Baseline: clean synchronized `master` at `794b626206fbc335b24ae793b6e0a08bc31c0dcd`; branch `review/daily-books-v1`. PR #30 remains separate. No existing owner/lab profile is used for validation. All new writes are isolated synthetic lab operations; live posting remains disabled.

## PR #41 review follow-up to `2e68990`

Both findings were reproduced before changing production code. `npm test -- src/app/DailyBooksPage.test.tsx electron/books/store.test.ts --maxWorkers=2 --testTimeout=30000 -t 'renders preserved|recovers a verified cancellation'` failed all **three new regressions**: payout and repayment row rendering raised `invalid_exact_rational` (two uncaught React render errors), and recovery of a committed cancellation returned `book_unavailable`. The identical command passed all three after the fix; 17 unrelated tests were skipped in that targeted reproduction.

Formatting now normalizes only presentation strings through the existing guarded digit normalizer. Stored pawn commands/allocations, exact arithmetic, historical source digests and encrypted evidence are unchanged. Both-language tests cover mixed/Myanmar digits in totals and Cash/MMQR/Bank rows; a real pawn payout/settlement plus book close/reopen verifies unchanged original text, source binding and encrypted pawn-event bytes.

Authenticated recovery now returns a distinct `abandoned` outcome after checking the original protected request, payload/snapshot, owner binding and resolution chronology. Read and recovery share this validation, including protected-archive verification. The renderer clears its pointer/lock only on verified success and announces cancellation in both languages. Lost cancellation responses, denied recovery and missing/contradictory evidence retain the original lock through restart. Attempting to commit a cancelled request fails without financial effects. No migration or historical record is rewritten.

Fresh commands/results for this correction:

- `npm test -- src/app/DailyBooksPage.test.tsx electron/books/store.test.ts electron/books/ipc.test.ts src/core/operations/dailyBooks.test.ts src/locales/i18n.test.ts --maxWorkers=2 --testTimeout=30000`: **39 passed in 5 files** (100.99 seconds).
- `npm test -- --maxWorkers=2 --testTimeout=30000`: **2,064 passed in 75 files** (191.00 seconds). All 12 added cases and existing financial/security/recovery coverage passed without changing timeouts in repository configuration.
- `npm run typecheck`, `npm run lint`, `npm run build`: passed.
- `npm run books:smoke`: passed all three phases plus the existing dedicated restore worker. It builds both application and Electron assets. Native fixture payout/repayment allocations now include Myanmar digits, while accounting remains unchanged. The actual UI/preload/IPC cancellation commits, deliberately loses its response, replaces the renderer document, retains the pointer through denied recovery, then authenticates a verified cancellation without another event. Protected restore and selected-profile process restart preserve that cancelled outcome. Existing commit-loss recovery and subsequent original pending completion remain covered: four source events/one unresolved request; five target/reopened events/no unresolved requests.
- Native evidence: `C:\Users\R\AppData\Local\Temp\pos-books-smoke-3jxtjr`. Windows x64 Electron **44.7.0**, bundled Node **24.21.0**, SQLite **3.53.4**; repository Node **24.20.0**, npm **11.19.0**. Profiles are newly created synthetic fixtures, with renderer networking disabled and existing profiles untouched.
- Repository `npm run format:check`: **failed on the same 116 unchanged files**. A fresh read-only comparison against HEAD and Prettier returned `warnings=116`, `allUnchangedAndCrlfOnly=true`, `exceptions=[]`. No unrelated normalization or PR #30 changes.
- Scoped `npx --no-install prettier --check TASKS.md docs/daily-books-v1.md docs/validation/daily-books-v1.md electron/books-smoke.ts electron/books/store.ts electron/books/store.test.ts src/app/DailyBooksPage.tsx src/app/DailyBooksPage.test.tsx src/services/dailyBooks.ts src/locales/en.json src/locales/my.json`, `git diff --check` and `git diff --cached --check`: passed.

Earlier evidence below remains historical to the original implementation. No new human Burmese/IME/shop-workflow, different-account or replacement-machine acceptance is claimed. Generic desktop/database/pawn/recovery smokes and audit were not rerun for these localized changes; dependencies and host configuration are unchanged. Technical acceptance remains pending and PR #41 stays draft/unmerged. Live posting remains disabled.

## Original implementation evidence

Windows x64 with repository Node **24.20.0**, npm **11.19.0**, pinned Electron **44.7.0** (bundled Node **24.21.0**, SQLite **3.53.4**).

- Initial focused command `npm test -- src/app/DailyBooksPage.test.tsx electron/books/ipc.test.ts electron/books/store.test.ts src/core/operations/dailyBooks.test.ts`: **20 passed** in four files. Added follow-ups subsequently cover final-midnight rollback, partial interest/mixed allocation and legacy V2 restore.
- Final `npm test -- --maxWorkers=2 --testTimeout=30000`: **2,052 passed in 75 files**, 147.86 seconds, after the invalid-browser-pointer regression was added. The earlier run passed 2,051 tests before that additional UI case. The longer timeout accommodates existing credential-heavy tests without changing their assertions or repository timeout configuration.
- `npm run typecheck` and `npm run lint`: passed.
- After a final browser-pointer validation regression, the focused UI/localization command `npm test -- src/app/DailyBooksPage.test.tsx src/locales/i18n.test.ts --maxWorkers=2 --testTimeout=30000` passed **9 tests in 2 files**. An invalid browser pointer cannot strand the trusted pending journal.

The earlier `npm test -- --maxWorkers=2` found hard-coded head-5 migration expectations, a V1 fixture that still contained new book tables, and two existing credential-heavy tests hitting five-second timeouts: 2,042 passed, six failed. Migration expectations now use the catalog length; the historical fixture contains only its original tables/summary and still checks unchanged archive bytes and historical checksums. No assertions were removed. The corrected full command above passed.

## Native workflow and recovery

`npm run books:smoke` **passed all three harness phases plus the dedicated restore-worker process**. It uses a separate test-only entry and fresh temporary source, worker/target and selection profiles. The actual built React screen, preload, guarded IPC, owner boundary, Windows evidence protection and SQLite run with renderer networking disabled. Injected test clocks advance explicitly and resume from saved high-water evidence across subprocesses; this is not external clock authentication or a normal real-profile clock test.

The synthetic fixture preserves the existing exact 937,500-MMK sale (1,000,000 cash tender, 62,500 change), a 1,000,000 pawn payout split Cash/MMQR/Bank and a 1,020,000 settlement with 20,000 interest and 100,000 cash change. Opening 2,000,000 + applied cash sales 937,500 + applied cash repayment 400,000 − cash payout 600,000 + extra cash-in 5,000 − cash-out 2,000 gives **2,740,500** expected cash. An actual count of **2,740,000** preserves discrepancy **−500**. Pawn principal received is **1,000,000**, interest received **20,000**; MMQR/bank inflows and outflows are separate.

The harness checks denial, prepare/review/fresh authorization, a commit whose response is deliberately lost, authenticated historical recovery without another event, both-language narrow/desktop layouts with a focused control, a persisted uncommitted cash-in, protected archive V3 export, fresh locked restore, independent continuity evidence and one completion of that original request. Its last phase follows the saved recovery-profile selection and checks the unchanged close/discrepancy, out-of-date warning, 2,741,500 expected cash, five book events, one sale, one pawn/two pawn events and no unresolved book request.

Earlier native iterations exposed harness setup issues: Electron created the restore destination early, and a subsequent direct-restore test used a different profile's encryption context. The final harness uses the application's existing dedicated restore worker, preserving its target Local State/key context through activation/restart. No source Windows key is copied. Restarted injected clocks resume from saved high water. Those failed iterations are not passes and required no change to application cryptography.

Final retained native evidence: `C:\Users\R\AppData\Local\Temp\pos-books-smoke-Oy7KZG` (synthetic databases, protected archive and English/Burmese screenshots at 390 and 1,100 CSS-pixel widths). Reported runtime: Electron 44.7.0 / Node 24.21.0 / SQLite 3.53.4. Final source: four book events, one unresolved original request. Restored/reopened target: five events, zero unresolved requests. The target process calls the existing activation function; the final process resolves its profile through the saved selection, not a fixed target path. This remains automated same-account/same-computer evidence, not a different-account or replacement-machine drill.

The agent visually inspected captured English/Burmese controls, focus outlines and exact displayed values at narrow and desktop widths. Burmese labels wrap without covering the focused amount control. Viewport/layout probes found no horizontal overflow. Screenshot capture is not human wording/IME acceptance; some scroll captures include the preceding section while an active control remains in view, so the report does not claim every image contains its filename's complete section.

## Final build, formatting and host checks

- `npm run typecheck`, `npm run lint`, `npm run build`: passed after the final UI guard. `npm run books:smoke` also ran `npm run desktop:build`, compiling the renderer and Electron host/preload/worker entries.
- `npm run desktop:smoke`: passed production offline/security/pricing/actual Ctrl+R and separate-process preference persistence checks under Electron 44.7.0 / Node 24.21.0 / Chromium 152.0.7977.130. The existing developer server already owns port 5174 and was preserved; no development launcher rerun or termination of that window is claimed.
- Scoped `npx --no-install prettier --check <milestone files>`: passed. `git diff --check` and `git diff --cached --check`: passed. A read-only local-link/anchor check passed all **16 newly introduced local links**; historical unrelated links were not rewritten.
- Repository `npm run format:check`: **failed**, reporting **116 unchanged files**. A read-only per-file comparison to HEAD and Prettier verified that all 116 differ solely by CRLF (`allUnchanged=true`, `allCrlfOnly=true`, no exceptions). None was reformatted. PR #30 remains untouched. This is not a full formatting pass.
- No dependencies/lockfile changed. Audit and earlier standalone SQLite, pawn and recovery smokes remain historical; the new native workflow/recovery harness and full suite supply the affected-path evidence.

An additional complete-suite repeat was interrupted by Windows suspend/resume: 2,050 passed, two timed out after roughly 24-minute reported durations. System events identify Kernel-Power 42 and Power-Troubleshooter 1 during that run. It is not counted as passed; the subsequent awake rerun passed all 2,052 tests as recorded above.

## Evidence scope and remaining checks

Financial/transaction regressions cover zero versus unknown opening, large integers, signed discrepancies, reason/whole-MMK validation, malformed/accessor inputs, capture before async work, final owner changes, rollback of each record group, changed payloads, stale source/revision, midnight rollback and historical replay, immutable history, restart, partial interest and independent-protection restore. UI tests cover fresh authorization, explicit review, busy/empty guards, uncertain locks through denied recovery, reload recovery, language switching and filtered lookup without filtered totals.

Automated native screenshots can establish layout/rendering evidence, not native-speaker wording, physical keyboard/IME comfort or real-shop acceptance. The new Burmese wording and owner workflow need hands-on review. New book evidence has not undergone an actual different-account/replacement-machine drill; prior recovery evidence remains historical. Power-loss, legal/privacy/retention, external clock trust and real deployment safeguards remain separate. No expense categorization, profit, discrepancy repair, reversal, new financial policy or live posting is enabled.
