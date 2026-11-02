# Operations Desk v1 validation

Technical review and human/hardware acceptance pending. Baseline: clean synchronized `origin/master` at `6c299e1bcd4184ca0b27de6c493a6533039fbf1e`; branch `review/operations-desk-v1` in isolated worktree `C:\Dev\Projects\gold-shop-pos-operations-desk-v1`. Built independently of draft PR #46 (`review/fast-checkout-lookup-v1`) so either PR can be reviewed or merged without conflict. Existing profiles, uncommitted notes in `C:\Dev\Projects\gold-shop-pos`, frozen release candidates (`6c299e1`, `8f085a4`, `45c491c`), and PR #30 remain untouched. Live posting remains disabled. See [capability specification](../operations-desk-v1.md) and [shop rules](../shop-rules.md).

## Commands and results

Environment: Windows x64, repository Node **24.20.0**, pinned Electron **44.7.0** (bundled Node **24.21.0**, Chromium **152.0.7977.130**).

- Focused Operations Desk + localization suite:
  `npx vitest run src/core/operations/operationsDesk.test.ts electron/operations/ipc.test.ts electron/operations/store.test.ts src/app/OperationsDesk.test.tsx src/locales/i18n.test.ts --maxWorkers=2 --testTimeout=30000`
  -> **15 passed in 5 files** (8.09 seconds).
- Full Vitest regression suite:
  `npx vitest run --maxWorkers=2 --testTimeout=30000`
  -> **2,198 passed in 90 files** (118.45 seconds; +12 tests across 4 new test files over baseline 86 files / 2,186 tests).
- TypeScript checks:
  - `npm run typecheck` -> **passed (exit 0)**.
  - `npx --no-install tsc -p tsconfig.electron.json --pretty false` -> **passed (exit 0)**.
- Lint:
  `npm run lint` -> **passed (exit 0, zero warnings)**.
- Packaged workstation bundle build:
  `npm run workstation:build` -> **passed (exit 0)** (`dist/`, `dist-workstation/entry.js`, `main-*.js`, `protection-*.js`, `recovery-worker.js`, `preload.cjs`).
- Isolated 2-phase Windows Electron Operations Desk smoke harness:
  `npm run operations:smoke` -> **passed (exit 0)** (`Operations smoke passed:initial`, `Operations smoke passed:reopened`).
- Production offline desktop security and layout smoke harness:
  `npm run desktop:smoke` -> **passed (exit 0)** across both process launches (offline renderer, host sandbox/CSP/navigation/permission/download guards, exact preview arithmetic, and separate-process preference persistence).

## Native `operations:smoke` verification and visual inspection

`npm run operations:smoke` runs two sequential Electron processes (`initial` and `reopened`) against an isolated temporary synthetic profile with renderer networking blocked (`--host-resolver-rules=MAP * ~NOTFOUND`) and Windows DPAPI (`safeStorage`) active:

1. **Synthetic fixture coverage (`initial` phase):**
   - Enrolls a synthetic owner, confirms today's `15-pae` `SHOP_SELL` (`8,000,000 MMK/Kyattha`), registers two shop pieces (`ITEM-OP-1` with `11.5 Yway` net gold and `ITEM-OP-2` with `16 Yway` net gold), finalizes `SALE-000001` (`937,500 MMK` applied cash from `1,000,000 MMK` tender), creates two pawn contracts (`PAWN-000001` with `300,000 MMK` principal and `8 Yway` collateral; `PAWN-000002` settled to `paid_awaiting_return`), appends a descriptive `customer_name` correction on `SALE-000001` (`ဒေါ်မြ` -> `ဒေါ်မြမြ`), and records Daily Books opening cash (`2,000,000 MMK`), a closing count (`2,841,500 MMK`), and a subsequent manual cash-in (`5,000 MMK`) making that close visibly stale.
2. **Privacy, authorization, layout, and tap-target assertions:**
   - Verifies `/dashboard` before passphrase entry in both Burmese (`my`) and English (`en`) at `375`, `768`, and `1280` CSS-pixel widths: `1 / 4` confirmed rate slots, `16 Yway` (`0 K 2 P 0 Y`) remaining shop-owned stock (`1` piece), all protected metric cards locked (`Unavailable` / `မရရှိသေးပါ`), and zero customer PII in rendered text.
   - Verifies denied passphrase rejection (`authorization_denied` alert + immediate input clearing), followed by valid passphrase unlock populating today's net sales (`937,500 MMK`), expected drawer cash (`2,846,500 MMK`), active pawn count (`1`, `300,000 MMK` principal), held customer pawn collateral (`0 K 3 P 0 Y`, `2` contracts including `paid_awaiting_return`), and the stale Daily Books close alert.
   - Verifies `/customers` search (`ဒေါ်မြမြ`) and `/customers/:id` detail view: route transition clears unlocked directory state until re-authorized, and unlocked detail displays both effective customer name (`ဒေါ်မြမြ`) and retained original voucher name (`ဒေါ်မြ`) plus the linked correction annotation, `SALE-000001`, and `PAWN-000001`.
   - Verifies `/reports` and `/payments` (confirming route-mode switch clears unlocked figures before re-authorization): strict separation of shop-owned stock (`0 K 2 P 0 Y`) vs held customer pawn collateral (`0 K 3 P 0 Y`) vs combined on-site gold (`0 K 5 P 0 Y`), Cash/MMQR/Bank channel reconciliation, stale Daily Books badge, and pawn attention items.
   - Probes horizontal overflow (`scrollWidth <= innerWidth + 1`) across `375`, `768`, and `1280` px viewports and verifies primary interactive controls/buttons meet `>= 44 px` height and width with zero console errors.
3. **Cold process restart (`reopened` phase):**
   - Relaunches a fresh Electron process on the same synthetic profile, confirms unauthenticated `/dashboard` starts locked again (no remembered privileged login across restart), and re-verifies unlocked cross-store figures from persisted SQLite + DPAPI records.

Retained local evidence directory: `C:\Users\R\AppData\Local\Temp\pos-operations-smoke-zhPmYU` (8 PNG captures across Burmese/English and `375`/`768`/`1280` px viewports visually inspected for Myanmar Unicode ascender/descender clearance, wrapping, and lock state).

## Earlier iterations and fixes recorded

1. **Pure-domain pawn fixture invariant (`src/core/operations/operationsDesk.test.ts`):** Initial unit-test fixture `redeemedReturnedPawn` paired `64 Yway` (~`8.16 g`) net gold with `8.000 g` gross weight, tripping `pawnMeasurements`'s `netGold <= gross` invariant (`invalid_pawn_input`). Updated the test fixture gross weight to `20.000 g`; all 4 domain tests passed.
2. **Initial native smoke timing (`pos-operations-smoke-23nTOs`, removed):** First `npm run operations:smoke` execution timed out waiting for `#dashboard-unlock` to unlock because (a) seeding the synthetic monotonic test clock at `Date.now() - 120_000` risked advancing past real `Date.now()` (`clock_ahead_of_host`) after ~60 store ticks, and (b) clicking submit immediately after `setInput` raced before React re-rendered `disabled={false}`. Fixed `electron/operations-smoke.ts` to seed `Date.now() - 600_000` and wait for `!button.disabled` before clicking.
3. **Route-mode lock reset between `/reports` and `/payments` (`src/app/ReportsPage.tsx`):** Visual inspection of an intermediate capture (`pos-operations-smoke-xpGq7c`, removed) showed `/reports` and `/payments` sharing the mounted `ReportsPage` component retained unlocked `inspection` state across mode switches. Added `useEffect(() => { setInspection(null); setError(null); }, [mode])` and a regression assertion in `src/app/OperationsDesk.test.tsx`, then reran `npm run operations:smoke` (`pos-operations-smoke-zhPmYU`).

## Evidence limits and remaining acceptance

- Scoped `npx --no-install prettier --check <changed files>` and `git diff --check` pass; repository-wide `npm run format:check` continues to report unchanged baseline CRLF files on Windows without normalizing unrelated files.
- Automated synthetic tests and screenshots do not constitute personal owner workflow sign-off, native-speaker Burmese wording review, physical Burmese IME entry testing, physical A5 printer verification, or a replacement-machine recovery drill.
