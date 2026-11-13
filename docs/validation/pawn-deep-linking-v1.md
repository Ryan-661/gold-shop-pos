# Pawn Desk Deep-Linking & SPA Navigation validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473650e6e3ee77c7e98aa47d04025ceb47327a`; branch `review/pawn-desk-deep-linking-and-spa-navigation` in isolated worktree `C:\Dev\Projects\gold-shop-pos-pawn-deep-linking`. Built independently of draft PRs #30, #57, #58, and #59 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Scope and confirmed rules relied upon

Extends Pawn Desk (`/pawn`), Reports (`/reports`), and Owner Corrections (`/corrections`) under existing confirmed shop rules ([`docs/shop-rules.md`](../shop-rules.md) #1, #19, #20, #23–#26, Narrow Owner Corrections v1):

1. **Pawn Contract Deep-Linking (`/pawn?reference=PAWN-######` in `src/app/PawnDeskPage.tsx`):**
   - Reads `?reference=` via `useSearchParams()`, pre-populates `#pawn-search`, synchronizes `#pawn-search` and clears unlocked contract selection when `?reference=` changes while `/pawn` remains mounted, and automatically selects and opens the matching contract detail (`[data-pawn-detail]`) when the owner authorizes and loads the pawn ledger (`#pawn-load`), while preserving normal new-contract intake when no `?reference=` query parameter is present or if the user changes the search input.
2. **SPA Navigation from Pawn Detail to Owner Corrections (`src/app/PawnDeskPage.tsx`):**
   - Replaces the raw `<a href="/corrections?kind=pawn&reference=...">` anchor in `[data-pawn-detail]` with React Router `<Link to="/corrections?kind=pawn&reference=...">` so opening Owner Corrections from a pawn contract performs client-side SPA routing without a full document reload in Electron.
3. **Targeted Pawn Contract Links in Reports & Owner Corrections (`src/app/ReportsPage.tsx`, `src/app/OwnerCorrectionsPage.tsx`):**
   - Updates `/reports` Pawn Attention items (`[data-attention-pawn]`) and `/corrections` pawn original-record links (`corrections.originalRecord` when `context.kind === "pawn"`) from bare `/pawn` to `/pawn?reference=${encodeURIComponent(reference)}`.

## Commands and results

- Focused UI suite (`PawnDesk.test.tsx`, `OwnerCorrectionsPage.test.tsx`, `OperationsDesk.test.tsx`, after review fix for `?reference=` change synchronization):
  `npx vitest run src/app/PawnDesk.test.tsx src/app/OwnerCorrectionsPage.test.tsx src/app/OperationsDesk.test.tsx --maxWorkers=2 --testTimeout=30000`
  -> **80 passed in 3 files** (including bilingual `en`/`my` initial deep-link, mounted `?reference=` change synchronization, and `/corrections` link tests in `src/app/PawnDesk.test.tsx` and `src/app/OwnerCorrectionsPage.test.tsx`).
- Static checks (after review fix):
  - `npm run typecheck` -> **passed (`exit 0`)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (`exit 0`)**.
  - `npm run lint` -> **passed (`exit 0`, zero warnings)**.
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` (after review fix) -> **passed**.
- Earlier initial implementation checks at `7808df2` (prior to the mounted `?reference=` sync follow-up):
  - Full Vitest regression suite (`npx vitest run --maxWorkers=2 --testTimeout=30000`) -> **2,536 passed in 117 files** (`exit 0`).
  - `npm run desktop:build`, `npm run workstation:build`, `npm run pawn:smoke`, `npm run corrections:smoke` (`Corrections smoke passed:source`, `Corrections smoke passed:target`, `Corrections smoke passed:reopened`, captures at `C:\Users\R\AppData\Local\Temp\pos-corrections-smoke-qEztHV`), and `npm run operations:smoke` (`Operations smoke passed:initial`, `Operations smoke passed:reopened`, captures at `C:\Users\R\AppData\Local\Temp\pos-operations-smoke-PDNg1L`) -> **passed (`exit 0`)**. (Combined latest-head full Vitest, builds, and smokes are re-executed on `temp/v1-integration-verified`.)
