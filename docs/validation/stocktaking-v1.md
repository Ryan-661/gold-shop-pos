# Stocktaking v1 validation

Review pending. Base: synchronized master `2d419a55954d8523179ce01c5435f19298c00ad1`, including merged PR #52's reviewed shutdown fix. Isolated branch/worktree: `review/stocktaking-v1` / `gold-shop-pos-stocktaking-v1`. [Approved scope and actual handoff provenance](../stocktaking-v1.md). No real profiles, opening data, live activation or cutover.

## Fresh checks

Host Node **24.20.0**, npm **11.19.0**. Windows x64 Electron **44.7.0**, embedded Node **24.21.0**, Chromium **152.0.7977.130**, SQLite **3.53.4**.

| Command/check                                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx --no-install vitest run src/core/stocktaking.test.ts src/app/StocktakingPage.test.tsx electron/stocktaking electron/recovery/ipc.test.ts --maxWorkers=2 --testTimeout=30000 --reporter=dot` | Development checkpoint: **44 passed / 5 files**, before adding the final oversized-population regression.                                                                                                                                                                     |
| `npm test -- --maxWorkers=2 --testTimeout=30000`                                                                                                                                                 | Final **2,505 passed / 113 files**, including all **40 new stocktaking tests**, the final resource-bound regression and existing financial/security/recovery cases.                                                                                                           |
| `npm run typecheck`                                                                                                                                                                              | Passed: application and dedicated shared-service configuration.                                                                                                                                                                                                               |
| `npx --no-install tsc -p tsconfig.electron.json --pretty false`                                                                                                                                  | Passed.                                                                                                                                                                                                                                                                       |
| `npm run lint`                                                                                                                                                                                   | Passed.                                                                                                                                                                                                                                                                       |
| `npm run stocktaking:smoke`                                                                                                                                                                      | Passed: application/Electron build and all five Windows processes below.                                                                                                                                                                                                      |
| Scoped `prettier --check` with the exact changed/new-file array                                                                                                                                  | Passed at final scope review; only feature files formatted.                                                                                                                                                                                                                   |
| `npm run format:check`                                                                                                                                                                           | FAILED on **395 unchanged CRLF-only files** in this fresh Windows checkout. Read-only verification matched each to HEAD after CRLF-pair removal and each normalized copy passed Prettier; zero other differences. No unrelated files normalized and PR #30 remains untouched. |
| `git diff --check`; `git diff --cached --check`                                                                                                                                                  | Passed at final scope/staging review.                                                                                                                                                                                                                                         |
| Local Markdown targets/anchors in changed documents                                                                                                                                              | **240 local targets/anchors passed** across 10 changed documents at final scope review.                                                                                                                                                                                       |

New coverage includes complete/discrepant counts and a 56-piece population spanning inventory pages; duplicate/unknown/pawn/used-holding scans; frozen original source/conversion evidence and large exact grams; unknown versus known quantities; intervening real sale/return despite identical restored availability; expiry/revocation and final-transaction rollback; disabled posting; altered/identical retries; read-only recovery and renewed review; pending evidence after restore/restart; old V7 target-only upgrade; bilingual rendering/printing/privacy; ordinary accessor/coercion rejection and oversized-population rejection without partial writes.

An initial full run had **2,461 passed / 12 failed** before integration was complete. It exposed a new inventory-adapter construction inside the continuity transaction, plus legacy archive fixtures that still included the new schema while claiming an older version and an outdated current-export-version assertion. Adapter construction now occurs outside the transaction; final validation still uses its scoped executor. Historical fixtures explicitly omit V8 data when constructing older catalogs. An affected **91-test / 8-file** recovery checkpoint then passed. Initial development failures also caught an array baseline incompatible with the reused bounded copier and a UI test reading history before its asynchronous load. No tests/checks were disabled, and initial failures are not described as baseline passes.

## Actual Windows workflow

Final command: `npm run stocktaking:smoke`. Invocation-owned artifacts remain locally under `C:/Users/R/AppData/Local/Temp/pos-stocktaking-smoke-RvORzU`; the earlier successful run is `pos-stocktaking-smoke-INZaws`. The final rerun follows review/recovery and presentation refinements. JSON evidence, profiles, protected archive, screenshots and PDFs are synthetic and not committed.

1. **Initial source:** seed three registered pieces with known traditional/gram and unknown readings using existing test-only services. Real scrypt sign-in, production preload/IPC/runtime and actual UI start/scan/review/finalize produce an immutable report: three expected, one distinct found, two missing, with duplicate and unknown observations retained. No routine passphrase field. English/Burmese printing generates actual A5 PDFs; capture both languages at Windows window widths 375 and 1280 device-independent pixels, with document-overflow assertions. A second count retains 36 unknown observations. Preserve a further original pending scan before export. Fresh owner authorization plus a separate test backup key exports V8 and retains the authenticated fingerprint separately.
2. **Source reopened:** cold process starts locked and rejects count inspection before sign-in. The original finalized report and unfinished count survive unchanged; no remembered session.
3. **Fresh controller restore:** unenrolled synthetic controller restores through the actual recovery IPC/worker, requiring the archived owner's credential, separate key and independent fingerprint. The real Open restored profile action saves selection; its injected relaunch callback checks that selected target. Native chooser answers and relaunch scheduling are substituted; the next process resolves the actual saved selection rather than opening a fixed target path.
4. **Selected target:** sign-in is required; new writes remain continuity-locked. The unchanged pending scan is installed into target browser storage. Explicit owner reconciliation includes count/event totals and existing complete-history attestations. Read-only UI recovery creates no event; explicit original-request submission completes once and identical replay adds none. Finalize the remaining synthetic discrepancy report without adjusting inventory. Source history is **2 counts / 42 events**; target history becomes **2 counts / 44 events** solely through that pending scan and finalization.
5. **Selected target reopened:** fresh sign-in again; finalized history, original observation and exact retry outcome remain. Replay retains **2 counts / 44 events**. All five process exits are successful, with zero renderer errors. Windows close/quit is normal, not force termination; the parent timeout is a failure path, not part of passing evidence.

Every phase asserts unchanged inventory/financial/custody row counts. SALE, PAWN and BUY next counters remain **1**. Counting never creates a sale, payout, payment, stock movement, ownership change or official reference. Unit transaction tests additionally cover actual sale/reversal staleness and rollback after trusted authority changes. The native controller is a fresh isolated synthetic profile; it never enrolls, resets or opens the owner's real profile.

This uses the actual desktop host, production adapters/preload/IPC, SQLite and Windows protection, with automated renderer interaction. The print adapter substitutes OS print completion with real Chromium A5 PDF generation under the shared saved-document/session guard. It is not physical printing. The restore worker is real; pickers and relaunch scheduling are substituted. This is **same-account, same-computer** recovery evidence, not a new different-account or replacement-machine drill.

## PDF and layout inspection

Temporary inspection tools only: `pypdfium2 5.14.0` and Pillow **13.0.0**, installed beneath `Windows TEMP/pos-stocktaking-pdf-tools`; no project dependency/lockfile change. The inspection script rasterized the final PDFs, extracted every page's text and asserted actual **420 × 594.95996 pt** A5 output, count ID and correct page/total numbering, and nonempty data on each page. Ordinary English/Burmese reports have **2 / 2 pages**; overflow has **5 / 6 pages**. No one-page claim is made.

Agent inspected narrow/desktop UI captures and rasterized ordinary/continuation pages for readable wrapping, exact retained values, repeated column headers and count/page identification. There is no clipped financial information because this report contains no payment/settlement projection; internal supplier/cost/profit data is excluded by regression checks. Long codes/weights wrap; the narrow table scrolls within its container. These are automated rendering/agent inspection results, not native-speaker wording or physical keyboard/scanner/IME acceptance.

## Scope, reused evidence and remaining acceptance

The six rules come from the current owner handoff, with the earlier “approve but…” provenance supplied by the owner. They were not independently recovered from an existing file. Engineering schema, bounds, identifiers and matching details are distinguished from shop rules in the capability document.

Current full-suite results are fresh. Earlier financial native smokes, different-account recovery, physical/human walkthroughs and frozen-candidate evidence remain historical; they were not rerun or relabelled. Actual Windows lock/suspend checks, scanner/keyboard/Burmese IME comfort, native-speaker review, physical printing and deployment/replacement-machine checks remain pending. No additional POS milestone or live activation is performed. Read-only preservation compared all **17 pre-existing worktrees** against the saved pre-merge snapshot: no unexpected head/status/staged/unstaged-diff changes; only the authorized PR #52 root-master update differs. Both stashes remain unchanged. Root master stays clean at `2d419a5`. PR #30 is still draft at `d9d18c90b18491417edd770f080f504b6ca5bba1`, with its GitHub update timestamp unchanged (`2026-10-17T16:18:00Z`). Real profiles and frozen candidates are preserved.

## Exact changed files

- `README.md`
- `TASKS.md`
- `docs/business-rules.md`
- `docs/database.md`
- `docs/open-questions.md`
- `docs/owner-session-v1.md`
- `docs/security.md`
- `docs/shop-rules.md`
- `docs/stocktaking-v1.md`
- `docs/validation/stocktaking-v1.md`
- `electron/appMigrations.ts`
- `electron/books/store.test.ts`
- `electron/buyback/recovery.test.ts`
- `electron/exchange/recovery.test.ts`
- `electron/localOwner.ts`
- `electron/main.ts`
- `electron/ownerSession.ts`
- `electron/pawn/recovery.test.ts`
- `electron/posting/store.test.ts`
- `electron/posting/store.ts`
- `electron/preload.cts`
- `electron/rates/runtime.ts`
- `electron/recovery/ipc.ts`
- `electron/recovery/service.ts`
- `electron/stocktaking-smoke.ts`
- `electron/stocktaking/ipc.test.ts`
- `electron/stocktaking/ipc.ts`
- `electron/stocktaking/migration.ts`
- `electron/stocktaking/store.test.ts`
- `electron/stocktaking/store.ts`
- `package.json`
- `scripts/build-desktop.mjs`
- `scripts/stocktaking-smoke.mjs`
- `src/app/App.tsx`
- `src/app/BackupControls.tsx`
- `src/app/StocktakingPage.test.tsx`
- `src/app/StocktakingPage.tsx`
- `src/app/routes.ts`
- `src/core/stocktaking.test-support.ts`
- `src/core/stocktaking.test.ts`
- `src/core/stocktaking.ts`
- `src/core/stocktakingReport.ts`
- `src/locales/en.json`
- `src/locales/my.json`
- `src/services/protectedRecovery.ts`
- `src/services/stocktaking.ts`
- `src/theme.css`
