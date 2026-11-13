# Sale History Reference Deep-Linking & Buyback Original Voucher Link validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473650e6e3ee77c7e98aa47d04025ceb47327a`; branch `review/sale-history-deep-linking-and-buyback-original-voucher-link` in isolated worktree `C:\Dev\Projects\gold-shop-pos-sale-history-deep-linking`. Built independently of draft PRs #30, #57, #58, #59, and #60 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Scope and confirmed rules relied upon

Extends Jewelry Sale History (`/sale-history`, `/sale-history/:id` in `src/app/JewelrySaleHistoryPage.tsx`) and Customer Gold Buyback saved vouchers (`SavedBuybackVoucher` in `src/app/CustomerBuybackPage.tsx`) under existing confirmed shop rules ([`docs/shop-rules.md`](../shop-rules.md) #1, #19, #20, #27):

1. **Sale History Reference & ID Deep-Linking (`/sale-history?reference=SALE-######`, `/sale-history/:id` in `src/app/JewelrySaleHistoryPage.tsx`):**
   - Reads `:id` via `useParams()` and `?reference=` via `useSearchParams()`, pre-populates `#sale-search`, synchronizes search state and clears stale results when `id` or `?reference=` changes (`useEffect` + `requestGeneration`), and automatically opens the matching `SavedSaleVoucher` (`[data-sale-voucher]`) when the owner authorizes and loads sale history (`#sale-history-load`), while preserving normal list/detail inspection when no `?reference=` parameter is provided.
   - Loads direct `/sale-history/:id` links through `api.detail(id, passphrase)` without pagination limits when `#sale-search` is blank, while allowing explicit `#sale-search` submission from `/sale-history/:id` (`void load(search.trim() ? undefined : id)`).
2. **Buyback Verified Original Sale Link (`SavedBuybackVoucher` in `src/app/CustomerBuybackPage.tsx`):**
   - Renders a direct `<Link to="/sale-history/${encodeURIComponent(record.prepared.linkedSale.id)}">` (`corrections.originalRecord (SALE-######)`) only when `record.prepared.linkedSale` is non-null (verified software sale), jumping directly to `api.detail(id)` without first-page pagination limits.
   - Known paper voucher references (`record.prepared.linkedSale === null`, such as `own_unverified` / legacy paper books) remain displayed as plain unlinked text and are never linked into software sale history.

## Commands and results

- Focused UI suite (`JewelryCheckout.test.tsx`, `CustomerBuyback.test.tsx`, after review fix for verified `linkedSale.id` links and route/query param synchronization):
  `npx vitest run src/app/JewelryCheckout.test.tsx src/app/CustomerBuyback.test.tsx --maxWorkers=2 --testTimeout=30000`
  -> **41 passed in 2 files** (including bilingual `en`/`my` verified software `linkedSale.id` link, unlinked paper-voucher text, `?reference=` mounted change sync, and direct `/sale-history/:id` `api.detail` tests).
- Static checks (after review fix):
  - `npm run typecheck` -> **passed (`exit 0`)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (`exit 0`)**.
  - `npm run lint` -> **passed (`exit 0`, zero warnings)**.
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` (after review fix) -> **passed**.
- Earlier initial implementation checks at `dc10b9c` (prior to the `linkedSale.id` and route/query sync follow-up):
  - Initial 2-worker full Vitest run (`npx vitest run --maxWorkers=2 --testTimeout=30000`) -> **2,535 passed / 2,536 total in 117 files** (the single failure was `src/app/PostingControls.test.tsx:228`: `expected <div role="status" tabindex="-1"> to be <h3 id="posting-pending-review-title">`, fixed separately in PR #62); isolated rerun `npx vitest run src/app/PostingControls.test.tsx --maxWorkers=1 --testTimeout=30000` -> **14 passed in 1 file (`exit 0`)**.
  - `npm run desktop:build`, `npm run workstation:build`, `npm run sales:smoke`, and `npm run buyback:smoke` -> **passed (`exit 0`)**. (Combined latest-head full Vitest, builds, and smokes are re-executed on `temp/v1-integration-verified`.)
