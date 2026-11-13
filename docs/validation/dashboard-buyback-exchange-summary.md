# Dashboard Counter Workflows & Buyback/Exchange Summary validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473650e6e3ee77c7e98aa47d04025ceb47327a`; branch `review/dashboard-buyback-exchange-summary` in isolated worktree `C:\Dev\Projects\gold-shop-pos-dashboard-buyback-summary`. Built independently of draft PRs #30, #57, and #58 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Scope and confirmed rules relied upon

Extends `/dashboard` (`src/app/DashboardPage.tsx`) under existing confirmed shop rules ([`docs/shop-rules.md`](../shop-rules.md) #1, #7, #8, #19, #20, #27, #28, Physical Stocktaking v1, Narrow Owner Corrections v1):

1. **Complete Counter Workflow Quick Links:**
   - Adds direct quick-action links under `operations.readiness.quickActionsHeading` for `/buy-gold` (`nav.buyGold`), `/exchange` (`nav.exchange`), `/stocktaking` (`nav.stocktaking`), `/sale-history` (`checkout.history`), and `/corrections` (`nav.corrections`) alongside `/checkout`, `/pawn`, `/inventory/new`, `/daily-books`, `/customers`, and `/reports`.
2. **Used-Gold Holding & Today's Buyback/Exchange Summary Cards (`data-metric-key="usedGold"`, `data-metric-key="todayBuybacks"`):**
   - Renders `usedGold` (`buyback.holding`) and `todayBuybacks` (`exchange.buybackGross` + `exchange.offsetTotal`) in the `/dashboard` metric grid.
   - Both cards start locked (`Unavailable` / `မရရှိသေးပါ`) before owner unlock, populate from `inspection.goldOwnership.usedGoldHolding` (preserving exact `ExactRational` traditional `Kyattha / Pae / Yway` weight and strict separation from sellable `shopGold` and customer `pawnGold`; showing `operations.noItemsInPool` (`0 K 0 P 0 Y` / `0 items`) when `inspection` is authorized and `usedGoldHolding` is empty) and `inspection.todayActivity` (`buybackPurchasesMmk` and `exchangeOffsetMmk`) after owner authorization, and clear immediately when **Lock protected figures** (`#dashboard-lock`) is clicked.

## Commands and results

- Focused Dashboard + Operations Desk UI suite (after review fix for empty `usedGoldHolding`):
  `npx vitest run src/app/DashboardPage.test.tsx src/app/OperationsDesk.test.tsx --maxWorkers=2 --testTimeout=30000`
  -> **57 passed in 2 files** (including bilingual `en`/`my` counter workflow quick-link, locked/unlocked `usedGold` + `todayBuybacks`, and zero-buyback empty `usedGoldHolding` pool tests in `src/app/DashboardPage.test.tsx`).
- Static checks (after review fix):
  - `npm run typecheck` -> **passed (`exit 0`)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (`exit 0`)**.
  - `npm run lint` -> **passed (`exit 0`, zero warnings)**.
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` (after review fix) -> **passed**.
- Earlier initial implementation checks at `8969cdf` (prior to the empty `usedGoldHolding` follow-up):
  - Full Vitest regression suite (`npx vitest run --maxWorkers=2 --testTimeout=30000`) -> **2,534 passed in 118 files** (`exit 0`).
  - `npm run desktop:build`, `npm run workstation:build`, and `npm run operations:smoke` -> **passed (`exit 0`)**. (Combined latest-head full Vitest, builds, and smokes are re-executed on `temp/v1-integration-verified`.)
