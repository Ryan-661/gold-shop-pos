# Gold Shop POS

## Shop Expenses v1 — review pending (draft PR)

[Shop Expenses v1](docs/shop-expenses-v1.md) replaces the `/expenses` placeholder with an owner-session bilingual operating-expense desk using configurable categories (`src/config/expense-categories.json`), exact whole-MMK `Cash`/`MMQR`/`Bank`/`Mixed` allocations, atomic `EXP-000001` numbering (Migration 12 `shop-expenses-v1`), DPAPI-encrypted immutable history, sandboxed bilingual A5 voucher printing, Daily Books cash/electronic outflow integration, Narrow Owner Corrections payee/description annotations and fresh-passphrase all-cash reversals, Operations Desk `/dashboard`/`/reports`/`/payments` reporting, and `GOLD-PROTECTED-BACKUP-V9` recovery. Run `npm run expenses:smoke` for the five-phase isolated Windows Electron `44.10.2` workflow and A5 PDF verification. [Validation report](docs/validation/shop-expenses-v1.md); live operational posting remains disabled by default.

## Packaged offline first run — review pending

The normal portable Windows kit now includes **OwnerSetup.cmd** alongside **GoldShopPOS.exe**. No developer checkout or separate Node/npm installation is needed on the target. Close the POS, open setup on the intended owner's Windows account, check the displayed account/profile path, then enter and repeat a private passphrase in that window. Close setup and open the normal executable to sign in. Existing owners cannot be replaced or reset. Enrollment does **not** enable financial posting or authorize real opening data/cutover. [Procedure, security boundary and commissioning limits](docs/packaged-first-run.md); [targeted validation](docs/validation/packaged-first-run.md).

[Stocktaking v1](docs/stocktaking-v1.md) adds owner-session item-presence counting at `/stocktaking`: frozen complete available-retail lists, retained duplicate/unknown/out-of-scope observations, immutable discrepancy reports and protected recovery. It makes no stock/financial adjustments and consumes no official numbers. `npm run stocktaking:smoke` runs the isolated Windows workflow. Review pending; human/hardware checks and live activation remain pending.

[Owner Sign-in & Session v1](docs/owner-session-v1.md) adds one existing-owner sign-in per app opening, a visible Lock button, 10-minute inactivity/8-hour absolute expiry, OS-lock/suspend handling and action-specific fresh confirmation. Routine work no longer repeatedly prompts. Reviews, daily confirmation, pending recovery and every posting guard remain mandatory. Run `npm run owner-session:smoke` for the isolated Windows session check. [Fresh validation and pending human checks](docs/validation/owner-session-v1.md). Implementation review is pending; live activation/cutover is unauthorized. This policy supersedes routine per-attempt passphrase instructions in older capability summaries below.

[Fast Checkout Lookup v1](docs/validation/fast-checkout-lookup-v1.md) adds existing item-code and English/Burmese description search to checkout, with cursor pagination, scanner-style Enter and explicit ambiguous selection. It preserves customer/payment drafts and the existing reviewed-sale and owner/posting/recovery guards. Capability review is pending; the frozen release candidate does not include this change.

Operational posting boundary v1 is merged on `master` for technical review under the owner's implementation-only policy approval. [Capability and safeguards](docs/operational-posting-boundary-v1.md), [validation](docs/validation/operational-posting-boundary-v1.md). A profile starts disabled; fresh owner authorization, independent candidate-digest review, protected local binding and all recovery/uncertainty checks are required for operational writes. Restart never remembers privileged login. Packaged rehearsal remains ineligible; checkout lab authority cannot activate an operational profile. The historical capability descriptions below remain scoped evidence. Real activation, opening data and cutover remain unauthorized.

[First Workstation Release & Supervised Cutover preparation](docs/first-workstation-release.md) now records candidate evidence, remaining distribution/activation work and the supervised handover procedure. This is preparation only; live posting remains disabled.

The unsigned portable Windows rehearsal candidate can be built with `npm run workstation:build`, copied into a fresh absolute output directory with `npm run workstation:package -- OUTPUT`, and verified/rehearsed with `workstation:verify` / `workstation:rehearse` using that directory and the independently retained manifest digest. These last commands do not rebuild. [Installed-artifact and same-machine V4/print/restart evidence and remaining acceptance](docs/validation/first-workstation-release.md). No release, live activation or cutover is performed.

## Gold Exchange v1 — merged on master, human/deployment acceptance pending

The synthetic sales lab's **Gold Exchange** route (`/exchange`) links one customer-gold purchase and one available registered jewelry sale for the same customer. Owner verification, independent current SHOP_BUY/SHOP_SELL rates, exact per-leg calculations and explicit deductions are retained. One atomic save assigns linked SALE/BUY references, records the non-cash offset and actual difference, sells the new item and places received gold in separate used holding. Authenticated pending recovery, history, A5 statements, Daily Books and V7 protected backup/restore include the whole outcome. [Approved rules and capability](docs/gold-exchange-v1.md). `npm run exchange:smoke` uses fresh isolated synthetic Windows profiles only. Technical/human acceptance is pending; no real activation or cutover is authorized.

## Customer Gold Buyback v1 — isolated lab, merged on master

Open **Buy Gold** (`/buy-gold`) in the separately enrolled `npm run sales:lab` profile. Authenticate with the existing owner passphrase to inspect history, intake one customer-gold piece (`15-pae` or `16-pae`, verified net weight and purity, today's confirmed purity-specific `SHOP_BUY` rate, explicit whole-MMK deduction or zero confirmation, stone exclusion/agreement and seller attestations), prepare an encrypted request, and freshly authorize full verified payout (`Cash`, `MMQR`, `Bank Transfer` or `Mixed`) and atomic `BUY-000001` assignment. Completed purchases enter separate shop-owned `used_holding` custody (excluded from retail `/checkout` and pawn collateral), preserve any linked software `SALE-…` record unchanged while blocking later sale reversal, record Daily Books `buyback_out` outflows and Operations Desk used-gold/payout summaries, print saved bilingual A5 vouchers, and round-trip through `GOLD-PROTECTED-BACKUP-V6` supervised restore. [Capability and schema boundaries](docs/customer-gold-buyback-v1.md), [historical buyback validation](docs/validation/customer-gold-buyback-v1.md). `npm run buyback:smoke` exercises five isolated synthetic Windows Electron processes. The later Gold Exchange v1 capability and V7 recovery extension are described above; live posting stays disabled.

## Operations Desk v1 — merged on master, human/deployment acceptance pending

Open **Dashboard** (`/dashboard`) for unauthenticated morning readiness (Asia/Yangon business date, daily confirmation across the four `15-pae`/`16-pae` commercial rate slots, available shop-owned stock net weight and counter quick links), or authenticate with the active main-process owner session to unlock today's protected figures, **Customers** (`/customers`, `/customers/:id`), **Reports** (`/reports`) and **Payments** (`/payments`). Shop-owned stock, buyback `usedGoldHolding`, and held customer pawn collateral stay separated, unknown net weights are counted without gross/making/profit substitution, descriptive corrections retain original voucher text, and Daily Books cash reconciliation distinguishes unknown opening cash from zero. [Capability and privacy boundaries](docs/operations-desk-v1.md), [fresh validation](docs/validation/operations-desk-v1.md). `npm run operations:smoke` verifies isolated synthetic profiles across restart; live posting remains disabled.

## Narrow Owner Corrections v1 — isolated lab, merged on master

Open **Owner corrections** (`/corrections`) in the synthetic sales lab. Fresh owner authorization and a reason are required for append-only descriptive annotations, full all-cash sale refunds with verified item return, or the latest eligible all-cash pawn-payment reversal. Original records/numbers remain immutable; protected retries and restore preserve exact effects. Daily Books shows refunds separately. [Capability, schema and limits](docs/owner-corrections-v1.md), [validation](docs/validation/owner-corrections-v1.md). `npm run corrections:smoke` uses fresh synthetic profiles only. Live posting remains disabled; general refunds, electronic/partial reversals and overrides are unavailable.

## Daily Books v1 — isolated lab, merged on master

Open **Daily Books** (`/daily-books`) in the separately enrolled `npm run sales:lab` profile. Authenticate to inspect daily transactions, record explicit opening cash, review/save additional cash-in/out with reasons and reconcile actual closing cash. Totals use applied cash after change, separate MMQR/bank flows and distinguish pawn principal from interest. Later activity leaves the original close unchanged and visibly out of date. Encrypted prepared requests and history survive restart. [Capability/limits](docs/daily-books-v1.md), [fresh validation](docs/validation/daily-books-v1.md). `npm run books:smoke` uses isolated synthetic profiles; live posting remains disabled.

## Pawn Desk v1 — isolated lab, merged on master

After enrolling a **separate synthetic sales-lab profile**, `npm run sales:lab` opens the bounded Pawn Desk at `/pawn`. Use the existing lab owner's passphrase to open/search the ledger, prepare and review a new customer/collateral loan, then freshly authorize saving and `PAWN-…` assignment. Payments, fixed-cycle extensions, debt settlement and separately verified physical return append immutable history. Cash/MMQR/Bank/Mixed allocations remain exact. Print saved bilingual A5 tickets after commit. An encrypted prepared request survives restart; authenticate recovery and review the original evidence before completion, without creating another operation.

`npm run pawn:smoke` builds and checks actual Windows Electron preload/IPC/persistence, restart, exact bracket examples, protected restore and replay using only fresh temporary synthetic profiles and an injected test clock. See [rules, schema/recovery boundaries](docs/pawn-desk-v1.md) and [fresh evidence](docs/validation/pawn-desk-v1.md). Live financial posting, forfeiture/disposal, lost-ticket/third-party release and historical imports remain unavailable. Human Burmese/IME/printer and real deployment acceptance remain pending; do not use real customer data in the lab.

Protected Backup & Restore v1 is merged on `master` (now extended through `GOLD-PROTECTED-BACKUP-V8`): Settings provides owner-authenticated protected export, supervised fresh-profile restore and a durable continuity lock. See [the capability and recovery drill](docs/protected-backup-restore-v1.md) and [fresh validation](docs/validation/protected-backup-restore-v1.md). Inventory and Jewelry Sale/voucher technical reviews through merged PR #38 are accepted; native-speaker, IME and physical-printer acceptance remain separate. Live financial posting stays disabled.

Recovery now also requires the original owner-verification fingerprint recorded separately offline after authenticated inspection/backup. Do not trust a fingerprint supplied inside the archive. Both passphrases remain required; missing independent evidence or unresolved missing pending requests blocks restore/continuity. Policy approvals and review-correction evidence are documented in the linked capability.

Current technically accepted feature: [persistent offline Gold Rate Management v1](docs/gold-rate-v1.md), connected to desktop Jewelry Price Preview. Financial posting remains disabled. Historical disconnected-foundation descriptions below retain their original evidence; the rate-only integration now has the narrow exceptions documented in that capability.

All V1 desktop capabilities through PR #65 are merged on `master`, with **live operational financial posting disabled by default** pending human, hardware, legal, and explicit owner-activation gates (while browser-only `npm run dev` remains an unsaved preview without SQLite persistence). Read `AGENTS.md`, `TASKS.md`, and the relevant `docs/` files before changing code.

[Inventory v1](docs/inventory-v1.md) now provides bilingual stock registration, owner-authorized atomic save, search/list/detail and immutable registration history in the desktop app; **technical implementation review accepted at `f4e9db7` (and focus follow-up at `0702094`)**. Gross, stone and net readings are independently optional and stored with original text plus exact captured conversions. It shares the existing owner/profile and preserves saved rates through an appended migration. No purchase/payment/sale, stock correction/deletion or financial posting is enabled. Use Inventory with the existing desktop commands; browser-only inventory has no persistence bridge. The real enrolled profile was not used for validation. Run `npm run inventory:smoke` for an isolated synthetic native UI/IPC/upgrade/restart test; see [the validation report](docs/validation/inventory-v1.md) and deployment/recovery limitations before using real data.

## Files

[Jewelry Sale v1](docs/jewelry-sale-v1.md) adds an isolated synthetic sales lab (**technical review accepted at `3c85fb2`, with voucher follow-ups accepted at `3c823fa` and `e97acde`**), including one-piece checkout, owner-authorized atomic save, saved receipt numbering/history and A5 printing. Ordinary profiles retain disabled financial posting. Use `npm run rates:setup -- --sales-lab` once, then `npm run sales:lab`; never test on the real enrolled profile. [Validation and limitations](docs/validation/jewelry-sale-v1.md). Existing Preview remains an unsaved calculator.

| File                     | Purpose                                                         |
| ------------------------ | --------------------------------------------------------------- |
| `AGENTS.md`              | Standing instructions for coding agents                         |
| `TASKS.md`               | Phased work and unresolved owner decisions                      |
| `docs/architecture.md`   | Platforms, offline design, data flow                            |
| `docs/features.md`       | Feature scope and acceptance criteria                           |
| `docs/business-rules.md` | Calculation and workflow rules; missing rules marked TBD        |
| `docs/shop-rules.md`     | Authoritative owner rules and provisional configurable defaults |
| `docs/database.md`       | Proposed entities, invariants, migrations                       |
| `docs/localization.md`   | Burmese/English UI and printing                                 |
| `docs/security.md`       | Staff access, approvals, audit, backup                          |
| `docs/open-questions.md` | Owner decisions blocking live workflows                         |
| `src/app/`               | Responsive navigation, desktop routes, and browser preview      |
| `src/core/`              | Exact money/weight helpers, typed records and ownership checks  |
| `src/services/`          | IPC and query/command contracts (browser preview has no DB)     |
| `electron/storage/`      | Local SQLite connection, synchronous transactions, and migrator |

## Run the foundation preview

Use Node.js 24.20 or a newer 24.x release for the repository checks and SQLite harness. Browser-only development can use another version supported by the installed Vite release.

```text
npm install
npm run dev
```

Open the local URL printed by Vite. Use the language selector to switch between English and Burmese. The Sales navigation item opens an interactive Jewelry Price Preview. Enter an unsaved temporary selling rate for 15 Pae or 16 Pae, physical Kyattha/Pae/Yway, and item-specific making/profit equivalents to see the exact gold-based component. Choose traditional physical input (whole Kyattha/Pae plus Yway in 0.1 steps) or manual grams (up to three decimal places). Traditional mode starts by default; both unsaved source drafts are retained, but only the selected source calculates. Making equivalents use 0.01-Yway steps and profit equivalents 0.1-Yway steps, with invalid source entries rejected without rounding. Numeric fields accept Myanmar or Western digits and keep your entered text when switching languages. Prices and traditional-unit results use grouped Western digits and complete exact decimals where possible; repeating values remain fractions. Converted/calculated values remain exact even beyond manual-source precision. Database/storage precision and settlement/receipt conventions remain OPEN. Source mode and calculation-input changes clear stale results; language/display switches preserve them. The preview saves no rate, item or transaction. In browser-only `npm run dev` (without the Electron SQLite preload bridge), Dashboard shows readiness placeholders, Pawn requires the desktop bridge, Inventory/Customers/Suppliers show unconnected layouts, and later routes remain placeholders; on the Windows Electron desktop host, the 15 desktop routes described above (including Shop Expenses v1) connect through typed main-process IPC while `/suppliers`, `/workshop`, `/repairs`, and `/staff` remain deferred placeholders. The selector stores a preview-only language preference in browser storage; per-user preferences require the later authenticated user store.

Display Settings at `/settings` and a quick switch on Sales share **Show physical weight in grams**, ordinarily ON. Only this nonfinancial preference is stored on the current device, alongside the language preference; drafts remain unsaved. Missing/invalid/unavailable storage safely defaults ON, and storage failures leave the in-memory switch usable. After calculation, **Converted physical weight** uses the entered physical net gold's captured standard, excluding making/profit/selling equivalents. The compact readout is marked `≈` and uses the owner-confirmed nearest **0.001 g**, exact halves up, for display only; expand **Exact converted value** for the complete exact amount. 1 Pae 3 Yway shows `≈ 1.403 g` (exact `1.4033013671875 g`); 20 Kyattha shows `≈ 326.587 g` (exact `326.5865 g`). Toggling preserves current inputs, errors, prices, separate purity rates and language. The display preference is independent of the new manual gram-entry mode: OFF does not disable input or change calculations. A versioned preview-only policy in `src/config/preview-weight-input.json` supplies the confirmed increments; successful results retain the active original text/unit, exact converted Yway and captured standard alongside the calculation in memory. No scale driver, production configuration authority, stored-weight or financial rounding is added. The earlier display implementation review was accepted at `59cf724`; manual-source technical implementation review is accepted at `595b1d5`; personal Burmese wording, IME and hardware checks remain pending. See [fresh validation](docs/validation/preview-manual-weight-input.md).

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run format:check`, `npm run build`, and `npm audit`.

## Contributor line endings

[`.gitattributes`](.gitattributes) enforces LF line endings (`* text=auto eol=lf`) for tracked text files across Windows and POSIX checkouts while keeping binary files (`*.ico`) and frozen release-candidate digests (`docs/release-candidates/.gitattributes`) binary. Preserve UTF-8 Burmese Unicode content intact; run `npm run format:check` before committing.

## Windows desktop preview

The Electron host runs the same UI/domain code with local owner/SQLite integrations. Ordinary profiles retain disabled financial posting; the separate synthetic sales lab provides the bounded sale and pawn validation paths. Use Node.js 24 on Windows and install dependencies with `npm ci`. While online, download the pinned Electron runtime once:

```text
npx --no-install install-electron
```

Development (owns a Vite server at `http://127.0.0.1:5174`, with HMR):

```text
npm run desktop:dev
```

Closing the window stops that server. Port 5174 must be available; startup fails rather than selecting another origin. The normal `npm run dev` browser workflow remains available separately on port 5173.

Build and launch local production assets:

```text
npm run desktop:build
npm run desktop:start
```

After dependencies/runtime and assets are prepared, production launch works offline with no Vite server. It loads `pos://app/`; BrowserRouter navigation and deep-route reloads, including `/sales` and `/settings`, use the bundled entry. This is a development checkout launch, not an installer or signed distribution. Rebuild after source changes. Preview drafts remain unsaved; language and grams-display preferences are kept in a dedicated Chromium profile, separate from browser development. Launch scripts clear VS Code's inherited `ELECTRON_RUN_AS_NODE` flag for the desktop child only.

`npm run desktop:smoke` builds and tests the production host with networking disabled and a temporary profile. `npm run desktop:smoke:dev` tests the development host against its own server. Both send Ctrl+R keyboard input to a focused `/sales` window in English and Burmese, require a new main-frame load and replacement of the previous document, and check route/language persistence before recalculating. They also exercise route navigation, English/Burmese switching and 15 Pae at `8000000`, physical `0` Kyattha + `1` Pae + `3` Yway, making `3`, profit `1`: `937,500 MMK`, physical `11` Yway and selling equivalent `15` Yway. They check Myanmar/mixed-digit inputs, independently retained purity rates, exact `996,093.75` and `1,054,687.5 MMK` results, and focused layouts at ten emulated CSS widths from 375 to 1280. To retain local input/result screenshots at 375, 768 and 1280 px, set `POS_PREVIEW_SCREENSHOTS=1` for the smoke command; its output gives the temporary evidence directory. This test-only option exposes no renderer API. They also probe renderer isolation, permissions, popups, external navigation and network restrictions; production additionally checks CSP, downloads and file exposure. Intentional blocked security probes can print Chromium diagnostics; application interaction must have no console errors.

Preview-host verification combines accepted technical reviews, the accepted automated production smoke with renderer networking disabled, and agent-run native Windows visual checks while connected: normal opening, Burmese help-text spacing and focused resizing, minimize/taskbar restore, Sales Ctrl+R, the exact pricing example, language switching and clean close/relaunch with the selected language retained. The owner explicitly deferred physically disconnecting the laptop; Wi-Fi-off/Ethernet-unplugged verification remains a separate unpassed follow-up. No personal owner visual inspection is claimed. These are preview host checks, not permission, printer, backup or transaction acceptance. See `TASKS.md` for evidence and `docs/architecture.md` for the host security boundary.

The extended desktop smokes also exercise shared Settings/Preview switches, exact physical grams and halfway-up display, unchanged prices with grams ON/OFF, preference retention through actual Ctrl+R and a second Electron process after the first exits, and focused bilingual Settings layouts. Screenshots additionally include Settings and open exact-value details. Test profiles are created and removed by the smoke launcher after both processes exit; ordinary launch profiles are untouched.

## Local owner and official rates

For a packaged workstation, use **OwnerSetup.cmd** as described above. The commands below remain developer-checkout tools; their private parent/child transport is unchanged. The dedicated packaged setup window has its own restricted bridge, absent from the normal app.

Close the app, then run supervised enrollment in an interactive owner-controlled terminal:

```powershell
npm run rates:setup -- --dev # Development profile only
# Or: npm run rates:setup   # Separate production-assets profile
```

Enter a private passphrase twice at the hidden prompt; never send it in chat or command arguments. Enrollment is one-time, with no reset/transfer or remembered privileged login in v1. Open Gold Rate in the desktop app to review and explicitly publish/reconfirm each 15/16-Pae buying/selling rate. Each action requires the passphrase. The desktop Preview uses the selected current daily-confirmed SHOP_SELL rate; expired/missing rates block calculation. The browser workflow still permits clearly temporary unsaved rates. See [setup, schema/security boundaries and recovery limitations](docs/gold-rate-v1.md). This is development implementation, not approval for live-shop deployment.

Setup checks the 15-Unicode-code-point minimum and 1,024-UTF-8-byte maximum before launching Electron, then checks again in trusted code. The supervised launcher uses a private Node child-process channel because inherited Windows Electron stdin was empty in reproduction; it adds no renderer API. Expected failures now have specific safe codes/messages: close the app for `setup_busy`; an existing owner (`setup_already_enrolled`) cannot be replaced. For storage inconsistency or an uncertain transport outcome, stop and investigate without deleting/resetting the profile. Hidden prompts restore terminal mode on completion, cancellation and failure. See the [launcher regression evidence](docs/validation/gold-rate-v1.md#owner-enrollment-launcher-follow-up--2026-10-18).

After `npm run build:electron`, `node smoke/owner-setup/native.mjs` exercises the actual setup entry with synthetic credentials in operation-owned temporary profiles, including Windows transport, existing-enrollment preservation and safe rejection. It never enrolls a normal profile.

`npm run rates:smoke` builds and tests the integrated production-assets capability in two isolated Windows Electron processes with renderer networking disabled. Test credentials are synthetic and no normal profile is used.

## Isolated SQLite foundation

`electron/storage/sqlite.ts` provides typed, synchronous connections and transactions for trusted main-process code. `electron/storage/migrations.ts` validates an explicitly supplied ordered catalog and records migration identity/version/checksum atomically with its SQL. Nothing opens a database during normal application startup, and no renderer, preload/IPC or `LocalPersistencePort` implementation is connected.

The driver is Electron's bundled `node:sqlite`, with no added dependency or native rebuild. Current Windows x64 compatibility checks use pinned Electron 44.10.2, embedded Node 24.22.2 and SQLite 3.53.4; earlier Electron 44.7.0 / Node 24.21.0 reports remain historical. The ordinary test runner uses Node 24.20.0. Reverify compatibility on runtime upgrades; see the [targeted dependency assessment](docs/validation/targeted-dependency-maintenance.md) for remaining advisories and validation limits.

```text
npm test -- electron/storage
npm run sqlite:smoke
```

The second command compiles a separate test-only Electron main process and uses real temporary SQLite files. It checks bound Unicode Burmese/exact fraction text, foreign keys, uniqueness, commit/rollback, reopen persistence and migration validation/recovery, then removes the database and isolated profile after Electron exits. It opens no POS window or application database. Only migration metadata and synthetic test fixtures exist; all business-schema migrations are deferred. Implementation review accepted at `789aa93`. See `docs/database.md` for the API, migration protocol and limitations. Production financial writes remain disabled and all OPEN/PROVISIONAL decisions remain unchanged.

## Disconnected SQLite backup and restore

The recovery foundation is for trusted main-process callers and synthetic test databases only. `connection.backupTo(freshAbsolutePath, migrationCatalog)` captures committed data from an open connection using SQLite's online backup API. `restoreSqliteBackup(backupPath, freshAbsolutePath, migrationCatalog)` restores a completed standalone artifact into a separate database. Both verify integrity, foreign keys and recorded migration identities/checksums/head before exclusive publication. They never apply migrations during verification. No normal application entry point imports recovery, and financial writes remain disabled.

```text
npm test -- electron/storage
npm run sqlite:smoke
npm run sqlite:recovery:smoke
```

The last command runs a separate test-only Windows Electron main process with real temporary databases, including committed WAL pages, Burmese Unicode, NUL-containing bound TEXT, large signed-64-bit integers and exact fraction strings. It exercises rollback, reopen, guarded overlapping operations, path conflicts, rejected history, unchanged backup bytes and failure recovery/cleanup. No dependency or runtime changes are needed. See `docs/database.md` for the API and safe-path contract.

Implementation review accepted at `bec735a`. Backup location, protection/encryption and key recovery, restore authority, scheduling, attachments/configuration coverage, operational drills and power-loss behavior remain unresolved before real-data use. This is not an implementation of the application backup port or an operational restore workflow. All OPEN/PROVISIONAL rules remain unchanged.

## Disconnected trusted authorization

`src/services/trustedAuthorization.ts` resolves opaque session references through injected trusted session, staff, device, membership and grant sources. `resolveSession(request)` returns copied immutable identity; `assertPermission(request, action)` reloads those records and requires an explicit active staff/branch grant for an existing action. Caller contexts, staff IDs, roles and grants cannot establish authority. Every call checks explicit expiry against an injected trusted clock; source failures and malformed inputs produce the same redacted denial.

```text
npm test -- src/core/security src/services
```

Only tests provide synthetic sources. This is not password authentication, session issuance, a `SecurityPort` implementation or manager approval. No startup, React, preload/IPC, SQLite or business command is connected. Approval requests remain unavailable. The owner permission matrix and thresholds, production session duration/renewal and trusted source integration remain OPEN or deferred; no production grants or sensitive actions are enabled. Future commands must bind authorization to final trusted validation and the atomic write; this standalone checker does not solve concurrent revocation. See `docs/security.md` for input/source contracts and limitations. Implementation review accepted at `260a33e`; financial writes remain disabled.

## Isolated Electron shared-service smoke

```text
npm run shared-service:smoke
```

This test-only command typechecks and bundles the existing shared owner-checked rate planning service and its dependencies with Vite's Node-target SSR build, then runs a separate main process in pinned Windows x64 Electron 44.10.2. The original 44.7.0 validation remains historical. The ordinary `npm run typecheck` also checks the dedicated smoke configuration, including its Electron main entry. Running this command requires no extra dependencies or changes to shared sources or normal host/build configuration. Synthetic in-memory sources exercise publication/reconfirmation for SHOP_BUY and SHOP_SELL, next-day confirmation, historical replay after replacement/midnight, fresh authorization failures, source-error redaction, immutable exact evidence and the 937,500 / 996,093.75 MMK pricing controls (11 physical / 15 equivalent Yway). These are compatibility checks, not operational publication or unfinished-sale acceptance.

The launcher clears inherited `ELECTRON_RUN_AS_NODE`, uses a unique temporary profile, enforces a 30-second child timeout, requires both success evidence and a zero exit code, and removes only its owned profile directory after process exit. Synchronous spawn throws also clean up; asynchronous failures and timeouts wait for child close. Focused lifecycle tests cover success, missing evidence, nonzero/signal exits, both launch-failure modes, timeout and failed cleanup, with unrelated sentinel data preserved. It also uses the existing `SqliteConnection(":memory:")` for 13 bound SELECT TEXT round-trips: ten serialized actual shared-service results, Burmese text and two large exact fraction strings. The actual SQLite version is reported; no tables, migrations, file database or new storage adapter exist. No POS window, renderer, preload/IPC or application database is opened. The normal desktop/browser workflows remain unchanged. Implementation review accepted at `b0612d9`; [the validation report](docs/validation/shared-service-smoke.md) distinguishes fresh native evidence from historical checks and records limitations. Financial writes remain disabled and every OPEN/PROVISIONAL rule is preserved.

## Historical foundation notes (pre-V1 integration)

> **Historical context:** The paragraphs below record the initial pre-V1 foundation milestones before Migrations 1–11 (`Gold Rate v1`, `Inventory v1`, `Jewelry Sale v1`, `Protected Backup & Restore V1–V8`, `Pawn Desk v1`, `Daily Books v1`, `Narrow Owner Corrections v1`, `Operational Posting Boundary v1`, `Customer Gold Buyback v1`, `Gold Exchange v1`, `Stocktaking v1`, `Operations Desk v1`, `Owner Session v1`, and `Packaged First-Run`) were merged on `master` above. Live operational financial posting remains disabled by default until physical commissioning and explicit owner activation.

Ionic React + TypeScript for the interface and shared core; Electron + SQLite for the first shop workstation. Capacitor mobile packaging and Node.js/PostgreSQL cloud sync come after the single-device workflows and recovery process are proven. Desktop and mobile can share UI/domain code, while each platform needs its own storage and device adapters. At the initial foundation milestone, only the Electron preview host and disconnected SQLite foundation existed.

The pure pawn engine in `src/core/pawn/` implements configurable simple interest, interest-first payments, remaining principal, fixed-cycle extensions and immutable policy/event history. The owner confirms a 2% monthly default, simple interest, a six-month initial term, accrued-interest-first then principal allocation, future interest on reduced principal, and extensions from the previous contractual due date. Configuration remains outside calculators in `src/config/pawn-policy-defaults.json`; calculations receive snapshots explicitly. The proposed six-month default extension length and lifecycle design remain **PROVISIONAL**. Run `npm test -- src/core/pawn` to review existing tests. Partial-month/day-count, rounding, month-end, permissions and late/default rules remain OPEN; the UI submits no pawns or payments.

The pure gold-weight engine supports exact Kyattha/Pae/Yway/ခြမ်း/gram conversion under `MY-GOLD-16.329325-V1`, normalization and snapshots. Gram conversion retains any fractional Yway remainder. Run `npm test -- src/core/gold/weight` to review the tests. Scale capture, operational input/storage precision and business rounding remain OPEN; the specific physical-grams preview display rule above is confirmed. The conversion engine itself performs no pricing, inventory valuation or checkout.

The purity/rate foundation supplies seven configurable nominal grades, separate measured assays, exact percentage/karat conversions and immutable snapshots. The shop primarily uses 15-Pae jewelry, with a configurable 15-Pae default and active 16-Pae support. Commercial quotes are entered independently by purity and purpose: REFERENCE, SHOP_SELL or SHOP_BUY. Never automatically price 15-Pae commercial gold at 15/16 of the 16-Pae quote. Earlier paired buy/sell models and derived/manual/override previews remain compatibility/calculation capabilities; they do not set the live commercial policy. Run `npm test -- src/core/gold/purity src/core/gold/rate`. No live gold prices, final transaction totals or rate settings UI are supplied.

The jewelry/workshop domain slice adds purpose-specific rate snapshots, separate physical/pricing-equivalent weights, a supplied purity/purpose rate matrix and exact workshop MMK calculations. Physical net gold excludes stones and non-gold materials. Adding item-specific workshop/profit equivalents gives 11 + 3 + 1 = 15 selling-equivalent Yway while inventory stays 11 Yway. The pure gold-based price preview selects the item's independently entered SHOP_SELL quote and multiplies it by selling-equivalent Yway / 128, retaining exact MMK and frozen inputs. The interactive screen uses the same domain modules through a temporary input adapter; `src/config/jewelry-preview.json` sets its initial 15-Pae selection and 15/16 choices without creating official shop settings. Physical Kyattha/Pae controls remain whole counts and Yway accepts 0.1 steps; a separate manual grams source is available. Equivalent inputs enforce the confirmed making/profit steps; the temporary rate keeps its existing exact-decimal behavior. General exact arithmetic and whole-component conversion APIs are unchanged. Workshop settlement uses the applicable REFERENCE rate × making-equivalent Yway / 128 and preserves that snapshot; matching reference purity to job purity remains **PROVISIONAL** and configurable. Run `npm test -- src/app/jewelryPreviewModel.test.ts src/app/JewelryPricePreviewPage.test.tsx src/core/gold/rateMatrix src/core/gold/jewelrySalePricing src/core/gold/jewelryWeight src/core/gold/purposeRate src/core/operations/workshopSettlement`. Existing outputs are calculation previews; there is no current-rate picker, default-purity settings service, final checkout, payable, payment or inventory write.

## Before processing real transactions

`docs/shop-rules.md` is the primary source for confirmed real-shop rules. Independent commercial-rate entry, item-purity SHOP_SELL selection and the gold-based component are resolved. Remaining decisions include weight precision/rounding, assays/deduction methods, quote validity/authority, stone/other charges, discounts and final checkout rules, buyback/exchange totals, provisional workshop purity and pawn extension/lifecycle details, other pawn exceptions, payment methods, approvals, receipt wording and legal/tax requirements. See `docs/open-questions.md` and `TASKS.md`. Test with fictional data until the complete workflows, permissions, printer, backup and restore are verified on actual shop hardware.

Keep changes small and reviewable. Do not commit or publish without the developer's instruction. Never put real customer data or secrets in source control or AI prompts.
