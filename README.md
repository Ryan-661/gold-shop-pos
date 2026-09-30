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

Open the local URL printed by Vite. Use the language selector to switch between English and Burmese. Dashboard and Pawn are non-operational overviews; Inventory, Customers, and Suppliers show read-only list/detail layouts with no connected records. Other business routes remain labelled placeholders. The selector stores a preview-only preference in browser storage; per-user preferences require the later authenticated user store.

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run format:check`, `npm run build`, and `npm audit`.

## Intended implementation

Ionic React + TypeScript for the interface and shared core; Electron + SQLite for the first shop workstation. Capacitor mobile packaging and Node.js/PostgreSQL cloud sync come after the single-device workflows and recovery process are proven. Desktop and mobile can share UI/domain code, while each platform needs its own storage and device adapters. No Electron, SQLite, sync, authentication, printer driver, or financial command service exists yet.

The pure pawn engine in `src/core/pawn/` implements configurable simple interest, interest-first payments, remaining principal, fixed-cycle extensions and immutable policy/event history using the owner-approved development rules. Provisional defaults live in `src/config/pawn-policy-defaults.json`; calculation functions receive snapshots explicitly. Run `npm test -- src/core/pawn` to review its tests. The UI does not submit pawns or payments. Partial-month/day-count, rounding, month-end and late/default rules still need decisions; final gold transaction pricing remains unimplemented.

The pure gold-weight engine supports exact Kyattha/Pae/Yway/ခြမ်း/gram conversion under `MY-GOLD-16.329325-V1`, normalization and snapshots. Gram conversion retains any fractional Yway remainder. Run `npm test -- src/core/gold/weight` to review the tests. Scale precision and business rounding remain open; no pricing, inventory valuation or checkout is implemented.

The purity/rate foundation supplies seven configurable nominal grades, separate measured assays, exact percentage/karat conversions, paired buy/sell base rates and immutable snapshots. Pure previews support explicit derived, manual or approved-override policy architecture; actual approval verification and operational policy selection remain pending. Run `npm test -- src/core/gold/purity src/core/gold/rate`. No live gold prices, transaction totals or rate settings UI are supplied.

The jewelry/workshop domain slice adds distinct REFERENCE/SHOP_SELL/SHOP_BUY rate snapshots, separate physical and pricing-equivalent weights, and exact workshop MMK calculations from an explicitly supplied reference rate. The 11 + 3 + 1 = 15 Yway example leaves physical inventory at 11 Yway. Run `npm test -- src/core/gold/jewelryWeight src/core/gold/purposeRate src/core/operations/workshopSettlement`. These are frozen calculation previews; no customer price, payable, payment, inventory write or checkout is created. Lower-purity pricing, applicable-rate selection and rounding remain open.

## Before processing real transactions

The owner must confirm weight capture/display precision and rounding, assay applicability, operational rate policies and pricing formulas, remaining pawn contract terms, supported payment methods, approval limits, receipt wording, and local legal/tax requirements. See the blocking list in `TASKS.md`. Test with fictional data until the complete financial flows, staff permissions, printer, backup, and restore are verified on the actual shop hardware.

Keep changes small and reviewable. Do not commit or publish without the developer's instruction. Never put real customer data or secrets in source control or AI prompts.
