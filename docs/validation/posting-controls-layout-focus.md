# Operational Posting Controls Synchronous Review Focus validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473650e6e3ee77c7e98aa47d04025ceb47327a`; branch `review/posting-controls-layout-focus` in isolated worktree `C:\Dev\Projects\gold-shop-pos-posting-focus-fix`. Built independently of draft PRs #30 and #57–#61 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Root Cause and Fix

1. **Root Cause:**
   - In [`src/app/PostingControls.tsx`](../../src/app/PostingControls.tsx) (`lines 148–170`), `run()` awaits `work(credential)` (`api.recover(pendingId, credential)`), which calls `accept(result.value)` (`setRecovery(r)`) and `setMessage(result.value.outcome)`. Immediately afterward in `run()`'s synchronous `finally` block (`line 168`), `resultRef.current?.focus()` focuses `<div ref={resultRef} tabIndex={-1} role="status" aria-live="polite">` before React commits the `setRecovery(r)` state update.
   - When React commits `setRecovery(r)`, both `<CapturedActivationReview review={recovery.command.review} />` (`<h3 id="posting-pending-review-title">`) and `<button id="posting-commit">` are inserted into the DOM in the same commit phase. Because `CapturedActivationReview` previously called `heading.current?.focus()` inside a passive `useEffect` rather than `useLayoutEffect`, `MutationObserver` callbacks (such as `screen.findByRole("button", { name: label("commit") })`) could observe `#posting-commit` in the DOM before React's passive `useEffect` turn executed under multi-worker CPU load, leaving `document.activeElement` on `resultRef.current` (`<div role="status" tabindex="-1">`).
2. **Fix:**
   - Replaces `useEffect` with `useLayoutEffect` in `CapturedActivationReview` (`src/app/PostingControls.tsx`) so `#posting-pending-review-title` receives focus synchronously during React's DOM commit phase before any `MutationObserver` microtasks fire.
   - Adds two bilingual (`en`, `my`) `MutationObserver` regression tests in [`src/app/PostingControls.test.tsx`](../../src/app/PostingControls.test.tsx) that deterministically fail before the fix (`Expected <h3 id="posting-pending-review-title"> / Received <div role="status" tabindex="-1">`) and pass after the fix.

## Commands and results

- Focused UI & Operational Posting suite (`PostingControls.test.tsx`, `electron/posting/*.test.ts`):
  - Before fix: `npx vitest run src/app/PostingControls.test.tsx --maxWorkers=1 --testTimeout=30000` -> **2 failed | 14 passed (16)** (reproduced exact `<div role="status" tabindex="-1">` focus race in both `en` and `my`).
  - After fix: `npx vitest run src/app/PostingControls.test.tsx electron/posting/store.test.ts electron/posting/ipc.test.ts electron/posting/artifact.test.ts electron/posting/namespace.test.ts --maxWorkers=2 --testTimeout=30000` -> **68 passed in 5 files** (`exit 0`).
- Full Vitest regression suite:
  `npx vitest run --maxWorkers=2 --testTimeout=30000`
  -> **2,534 passed in 117 files** (`exit 0`).
- Static checks:
  - `npm run typecheck` -> **passed (`exit 0`)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (`exit 0`)**.
  - `npm run lint` -> **passed (`exit 0`, zero warnings)**.
- Desktop and packaged workstation builds:
  - `npm run desktop:build` -> **passed (`exit 0`)**.
  - `npm run workstation:build` -> **passed (`exit 0`)**.
- Native Windows Electron Settings & Owner Session smoke harness:
  - `npm run owner-session:smoke` -> **passed (`exit 0`, 5 phases: `initial`, `reopened`, `restore`, `target`, `target-reopened`)**.
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` -> **passed**.

## Pending Checks & Boundaries

- **Kept Pending Until People & Equipment Are Available:** Personal usability checks (native-speaker Burmese/English counter wording, keyboard/IME input), physical hardware checks (physical A5 printer, scanner, real Windows OS lock/suspend events), fresh-user/offline workstation commissioning checks, and replacement-machine / different-Windows-account recovery checks remain pending.
- **Unauthorized Operations:** Live financial posting, real opening data entry, production cutover, and PR merging remain unauthorized.
