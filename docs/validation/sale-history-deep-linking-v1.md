# Sale History Reference Deep-Linking & Buyback Original Voucher Link validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `cf473652f190773abaa01c137644f00b8923cb4e`; branch `review/sale-history-deep-linking-and-buyback-original-voucher-link` in isolated worktree `C:\Dev\Projects\gold-shop-pos-sale-history-deep-linking`. Built independently of draft PRs #30, #57, #58, #59, and #60 so each PR can be reviewed or merged without source or test file conflicts. Live financial posting remains disabled by default.

## Scope and confirmed rules relied upon

Extends Jewelry Sale History (`/sale-history`, `/sale-history/:id` in `src/app/JewelrySaleHistoryPage.tsx`) and Customer Gold Buyback saved vouchers (`SavedBuybackVoucher` in `src/app/CustomerBuybackPage.tsx`) under existing confirmed shop rules ([`docs/shop-rules.md`](../shop-rules.md) #1, #19, #20, #27):

1. **Sale History Reference Deep-Linking (`/sale-history?reference=SALE-######` in `src/app/JewelrySaleHistoryPage.tsx`):**
   - Reads `?reference=` via `useSearchParams()`, pre-populates `#sale-search`, and automatically opens the matching `SavedSaleVoucher` (`[data-sale-voucher]`) when the owner authorizes and loads sale history (`#sale-history-load`), while preserving normal list/detail inspection when no `?reference=` parameter is provided.
   - Allows searching history from `/sale-history/:id` when `#sale-search` is populated (`void load(search.trim() ? undefined : id)`), while preserving direct single-voucher loading when `#sale-search` is blank.
2. **Buyback Original Sale Reference Link (`SavedBuybackVoucher` in `src/app/CustomerBuybackPage.tsx`):**
   - When a saved buyback voucher includes a verified or recorded original sale reference (`record.prepared.command.review.entry.originalReference`), renders a direct `<Link to="/sale-history?reference=SALE-######">` (`corrections.originalRecord (SALE-######)`) so the owner can jump directly from a buyback voucher to the original sale voucher.

## Commands and results

- Focused UI suite (`JewelryCheckout.test.tsx`, `CustomerBuyback.test.tsx`):
  `npx vitest run src/app/JewelryCheckout.test.tsx src/app/CustomerBuyback.test.tsx --maxWorkers=2 --testTimeout=30000`
  -> **37 passed in 2 files** (including 4 new bilingual `en`/`my` tests in `src/app/JewelryCheckout.test.tsx` and `src/app/CustomerBuyback.test.tsx`).
- Full Vitest regression suite:
  `npx vitest run --maxWorkers=2 --testTimeout=30000`
  -> **2,535 passed / 2,536 total in 117 files** on initial 2-worker run (the single failure was `src/app/PostingControls.test.tsx:228`: `expected <div role="status" tabindex="-1"> to be <h3 id="posting-pending-review-title">`, caused by `PostingControls.tsx:168` calling `resultRef.current?.focus()` synchronously in `run()`'s `finally` block while `CapturedActivationReview` focuses `<h3 id="posting-pending-review-title">` in a passive `useEffect` that can flush after `screen.findByRole("button", { name: label("commit") })`'s `MutationObserver` wakes up under multi-worker CPU load).
  - Isolated rerun: `npx vitest run src/app/PostingControls.test.tsx --maxWorkers=1 --testTimeout=30000` -> **14 passed in 1 file (`exit 0`)**.
  - Combined V1 integration run (merging PRs #57, #58, #59, #60, and #61 on `temp/v1-integration-verification`): `npx vitest run --maxWorkers=2 --testTimeout=30000` -> **2,549 passed in 118 files (`exit 0`)**.
- Static checks:
  - `npm run typecheck` -> **passed (exit 0)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (exit 0)**.
  - `npm run lint` -> **passed (exit 0, zero warnings)**.
- Desktop and packaged workstation builds:
  - `npm run desktop:build` -> **passed (exit 0)**.
  - `npm run workstation:build` -> **passed (exit 0)**.
- Native Windows Electron smoke harnesses:
  - `npm run sales:smoke` -> **passed (exit 0)**.
  - `npm run buyback:smoke` -> **passed (exit 0)**.
- Scoped Prettier (`npx --no-install prettier --check <changed-files>`) and `git diff --check origin/master` -> **passed**.
