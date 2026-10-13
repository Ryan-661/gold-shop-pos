# Gold Shop POS

Foundation preview for a bilingual Myanmar gold shop POS and pawn system. **It is not a working POS and cannot process real transactions.** Read `AGENTS.md`, `TASKS.md`, and the relevant `docs/` files before changing code.

## Files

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
| `src/app/`               | Responsive navigation and unfinished pages                      |
| `src/core/`              | Exact money/weight helpers, typed records and ownership checks  |
| `src/services/`          | Query and command ports; no live adapters                       |

## Run the foundation preview

Use Node.js 24 or another version supported by the installed Vite release.

```text
npm install
npm run dev
```

Open the local URL printed by Vite. Use the language selector to switch between English and Burmese. The Sales navigation item opens an interactive Jewelry Price Preview. Enter an unsaved SHOP_SELL rate for 15 Pae or 16 Pae, physical Kyattha/Pae/Yway, and item-specific making/profit equivalents to see the exact gold-based component. The preview saves no rate, item or transaction. Dashboard and Pawn are non-operational overviews; Inventory, Customers, and Suppliers show read-only list/detail layouts with no connected records. Other business routes remain labelled placeholders. The selector stores a preview-only language preference in browser storage; per-user preferences require the later authenticated user store.

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run format:check`, `npm run build`, and `npm audit`.

## Intended implementation

Ionic React + TypeScript for the interface and shared core; Electron + SQLite for the first shop workstation. Capacitor mobile packaging and Node.js/PostgreSQL cloud sync come after the single-device workflows and recovery process are proven. Desktop and mobile can share UI/domain code, while each platform needs its own storage and device adapters. No Electron, SQLite, sync, authentication, printer driver, or financial command service exists yet.

The pure pawn engine in `src/core/pawn/` implements configurable simple interest, interest-first payments, remaining principal, fixed-cycle extensions and immutable policy/event history. The owner confirms a 2% monthly default, simple interest, a six-month initial term, accrued-interest-first then principal allocation, future interest on reduced principal, and extensions from the previous contractual due date. Configuration remains outside calculators in `src/config/pawn-policy-defaults.json`; calculations receive snapshots explicitly. The proposed six-month default extension length and lifecycle design remain **PROVISIONAL**. Run `npm test -- src/core/pawn` to review existing tests. Partial-month/day-count, rounding, month-end, permissions and late/default rules remain OPEN; the UI submits no pawns or payments.

The pure gold-weight engine supports exact Kyattha/Pae/Yway/ခြမ်း/gram conversion under `MY-GOLD-16.329325-V1`, normalization and snapshots. Gram conversion retains any fractional Yway remainder. Run `npm test -- src/core/gold/weight` to review the tests. Scale precision and business rounding remain open; the conversion engine itself performs no pricing, inventory valuation or checkout.

The purity/rate foundation supplies seven configurable nominal grades, separate measured assays, exact percentage/karat conversions and immutable snapshots. The shop primarily uses 15-Pae jewelry, with a configurable 15-Pae default and active 16-Pae support. Commercial quotes are entered independently by purity and purpose: REFERENCE, SHOP_SELL or SHOP_BUY. Never automatically price 15-Pae commercial gold at 15/16 of the 16-Pae quote. Earlier paired buy/sell models and derived/manual/override previews remain compatibility/calculation capabilities; they do not set the live commercial policy. Run `npm test -- src/core/gold/purity src/core/gold/rate`. No live gold prices, final transaction totals or rate settings UI are supplied.

The jewelry/workshop domain slice adds purpose-specific rate snapshots, separate physical/pricing-equivalent weights, a supplied purity/purpose rate matrix and exact workshop MMK calculations. Physical net gold excludes stones and non-gold materials. Adding item-specific workshop/profit equivalents gives 11 + 3 + 1 = 15 selling-equivalent Yway while inventory stays 11 Yway. The pure gold-based price preview selects the item's independently entered SHOP_SELL quote and multiplies it by selling-equivalent Yway / 128, retaining exact MMK and frozen inputs. The interactive screen uses the same domain modules through a temporary input adapter; `src/config/jewelry-preview.json` sets its initial 15-Pae selection and 15/16 choices without creating official shop settings. Physical traditional inputs use whole counts in this preview, while equivalent inputs and the temporary rate accept exact decimals. Workshop settlement uses the applicable REFERENCE rate × making-equivalent Yway / 128 and preserves that snapshot; matching reference purity to job purity remains **PROVISIONAL** and configurable. Run `npm test -- src/app/jewelryPreviewModel.test.ts src/app/JewelryPricePreviewPage.test.tsx src/core/gold/rateMatrix src/core/gold/jewelrySalePricing src/core/gold/jewelryWeight src/core/gold/purposeRate src/core/operations/workshopSettlement`. Existing outputs are calculation previews; there is no current-rate picker, default-purity settings service, final checkout, payable, payment or inventory write.

## Before processing real transactions

`docs/shop-rules.md` is the primary source for confirmed real-shop rules. Independent commercial-rate entry, item-purity SHOP_SELL selection and the gold-based component are resolved. Remaining decisions include weight precision/rounding, assays/deduction methods, quote validity/authority, stone/other charges, discounts and final checkout rules, buyback/exchange totals, provisional workshop purity and pawn extension/lifecycle details, other pawn exceptions, payment methods, approvals, receipt wording and legal/tax requirements. See `docs/open-questions.md` and `TASKS.md`. Test with fictional data until the complete workflows, permissions, printer, backup and restore are verified on actual shop hardware.

Keep changes small and reviewable. Do not commit or publish without the developer's instruction. Never put real customer data or secrets in source control or AI prompts.
