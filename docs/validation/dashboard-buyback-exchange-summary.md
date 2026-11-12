# Dashboard Counter Workflows & Buyback/Exchange Summary validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473652f190773abaa01c137644f00b8923cb4e`; branch `review/dashboard-buyback-exchange-summary` in isolated worktree `C:\Dev\Projects\gold-shop-pos-dashboard-buyback-summary`. Built independently of draft PRs #30, #57, and #58 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Scope and confirmed rules relied upon

Extends `/dashboard` (`src/app/DashboardPage.tsx`) under existing confirmed shop rules ([`docs/shop-rules.md`](../shop-rules.md) #1, #7, #8, #19, #20, #27, #28, Physical Stocktaking v1, Narrow Owner Corrections v1):

1. **Complete Counter Workflow Quick Links:**
   - Adds direct quick-action links under `operations.readiness.quickActionsHeading` for `/buy-gold` (`nav.buyGold`), `/exchange` (`nav.exchange`), `/stocktaking` (`nav.stocktaking`), `/sale-history` (`checkout.history`), and `/corrections` (`nav.corrections`) alongside `/checkout`, `/pawn`, `/inventory/new`, `/daily-books`, `/customers`, and `/reports`.
2. **Used-Gold Holding & Today's Buyback/Exchange Summary Cards (`data-metric-key="usedGold"`, `data-metric-key="todayBuybacks"`):**
   - Renders `usedGold` (`buyback.holding`) and `todayBuybacks` (`exchange.buybackGross` + `exchange.offsetTotal`) in the `/dashboard` metric grid.
   - Both cards start locked (`Unavailable` / `မရရှိသေးပါ`) before owner unlock, populate from `inspection.goldOwnership.usedGoldHolding` (preserving exact `ExactRational` traditional `Kyattha / Pae / Yway` weight and strict separation from sellable `shopGold` and customer `pawnGold`) and `inspection.todayActivity` (`buybackPurchasesMmk` and `exchangeOffsetMmk`) after owner authorization, and clear immediately when **Lock protected figures** (`#dashboard-lock`) is clicked.

## Commands and results

- Focused Dashboard + Operations Desk UI suite:
  `npx vitest run src/app/DashboardPage.test.tsx src/app/OperationsDesk.test.tsx --maxWorkers=2 --testTimeout=30000`
  -> **55 passed in 2 files** (including new bilingual `en`/`my` counter workflow quick-link and locked/unlocked `usedGold` + `todayBuybacks` tests in `src/app/DashboardPage.test.tsx`).
- Full Vitest regression suite:
  `npx vitest run --maxWorkers=2 --testTimeout=30000`
  -> **2,534 passed in 118 files** (exit 0).
- Static checks:
  - `npm run typecheck` -> **passed (exit 0)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (exit 0)**.
  - `npm run lint` -> **passed (exit 0, zero warnings)**.
- Desktop and packaged workstation builds:
  - `npm run desktop:build` -> **passed (exit 0)**.
  - `npm run workstation:build` -> **passed (exit 0)**.
- Native Windows Electron Operations Desk smoke harness:
  - `npm run operations:smoke` -> **passed (exit 0)** (`Operations smoke passed:initial`, `Operations smoke passed:reopened`).
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` -> **passed**.
