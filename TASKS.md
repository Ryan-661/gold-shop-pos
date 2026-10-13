# Tasks and decisions

For implementation tasks, a checkbox means implemented **and verified**, not merely described. In the owner-decision list, it means the decision is explicitly confirmed and documented, not that its workflow is implemented. Work on one small slice at a time; `docs/shop-rules.md` is the primary source for confirmed business rules.

## Owner decisions blocking real financial transactions

- [x] Confirm the shop's exact Kyattha/Pae/Yway/ခြမ်း/gram standard (`MY-GOLD-16.329325-V1`).
- [ ] Confirm scale capture, stored/display precision, fractional-Yway presentation and business weight rounding. These remain open after exact conversion implementation.
- [x] Confirm the seven nominal purity grades/fractions and the normal nominal-16-Pae, one-Kyattha base rate with separate buy/sell amounts.
- [x] Confirm additive item-specific jewelry equivalents, physical inventory separation, distinct rate purposes and REFERENCE-rate workshop settlement calculation.
- [x] Confirm 15 Pae as the configurable jewelry default with active 16-Pae support, independent commercial rates by purity/purpose, no automatic 16-to-15 rate derivation, and the item's SHOP_SELL rate for its gold-based selling component.
- [x] Confirm the configurable 2% monthly simple-interest default, six-month initial pawn term, accrued-interest-first allocation, reduced-principal future interest and fixed-cycle extension from the previous due date.
- [ ] Confirm actual assay procedures and whether nominal or measured purity is used in each valuation.
- [ ] Confirm rate sources/validity and edit/override authority, remaining stone/other charges and fees, deductions, discounts, MMK rounding and complete checkout/buyback/exchange worked totals. Independent commercial entry and the jewelry gold-based component are already confirmed.
- [ ] Confirm PROVISIONAL workshop reference-purity matching and its exceptions, the proposed six-month default extension length, and the pawn lifecycle/transition design.
- [ ] Confirm remaining pawn loan limits, additional fees, partial-month/day-count and rounding rules, month-end extensions, renewal policy selection, approvals, redemption, late/default rules and legal tickets. The simple-interest, interest-first allocation and fixed-cycle development rules are recorded in `docs/shop-rules.md`.
- [ ] Confirm payment methods, split payment rules, refund/reversal rules, cashier cash counts, and who may approve exceptions.
- [ ] Confirm applicable Myanmar business, pawn, tax, identity, receipt, and data retention obligations with a qualified local adviser before live use.
- [ ] Confirm shop name, branch, storage codes, receipt/ticket languages, printer/scanner models, and backup destination/restore owner.

## Phase 1 — project foundation

- [x] Initialize Ionic React + Vite + strict TypeScript, lint, test, and build scripts.
- [x] Add English/Burmese translations, Unicode fonts, a language toggle, and responsive desktop/mobile navigation.
- [x] Add routes for Dashboard, Sales, Buy Gold, Exchange, Pawn, Inventory, Rates, Customers, Reports, Staff, Settings. Clearly label unfinished routes.
- [x] Define domain types and platform adapter interfaces; document how Windows SQLite will be accessed.
- [x] Set up Git, ignore secrets/data files, add sample environment configuration.
- [x] Add a minimal secure Windows Electron preview host. Implemented with shared UI/domain code, context isolation, global/renderer sandboxing, disabled Node integration, enabled web security, confined local production assets/CSP, restricted navigation/network, denied windows/permissions/downloads, and no preload or IPC API. BrowserRouter navigation and deep-route reloads remain supported; development owns loopback port 5174 and normal browser development remains separate. Production works from built local assets with networking disabled. Native Electron smoke checks send Ctrl+R keyboard input to a focused `/sales` window in each language, require a new main-frame load and replacement of the old document, verify route/language persistence before recalculating, and cover offline navigation, English/Burmese switching, the exact 15-Pae `8000000` → `937500 MMK` example with physical `11` and selling-equivalent `15` Yway, and security rejection probes. The existing split bundle's circular initialization error is corrected by preserving module execution order. Initial milestone validation passed all 34 focused host tests and 490 repository tests, with typecheck, lint, formatting, build and whitespace checks; `npm audit` reported zero vulnerabilities. The Ctrl+R review correction passed the 34 focused host tests, both native smoke commands, typecheck, lint, formatting, production build and whitespace checks; the full suite and audit were not repeated for this correction. Technical review was accepted at `886e572`, and the six-file visual correction was accepted at `c06630a`. Preview-host verification uses those accepted reviews, accepted automated offline evidence and the connected native visual checks below, as authorized by the owner. Physical laptop disconnection is explicitly deferred and is not claimed as passed. No SQLite, financial persistence, checkout, authentication/authorization implementation, installer or signing is included. Production writes remain disabled; all OPEN/PROVISIONAL decisions remain unchanged.

The Windows visual follow-up reproduced Burmese rate-help text touching the focused input outline and both normal launchers creating a hidden, non-minimized window. A scoped rate-help margin overrides Ionic card paragraph spacing without changing translations or the focus outline. Both launchers now use `windowsHide: false` for the interactive Electron child; smoke tests assert visible, non-minimized startup without manually showing the window. Agent-run native checks passed normal `desktop:dev` and `desktop:start` opening, minimize/taskbar restore and X-close; production close/relaunch retained Burmese. A temporary test-only harness resized the actual Windows window through 18 viewport widths (375–1024 CSS px), including the supplied screenshot's 487 × 690 CSS px viewport at 200% display scaling and adjacent responsive breakpoints, in both languages: all 36 cases retained focus/value and the visible outline, kept full rate-help text clear of the outline and showed no horizontal overflow. Native before/after and production screenshots remain local. Follow-up validation passed 7 focused preview tests, 34 host tests, both native smoke commands, typecheck, lint, formatting, production build and whitespace checks. The earlier 490-test suite and zero-finding audit were not repeated.

Connected production visual verification at `c06630a` passed using normal `npm run desktop:start`, with development closed and Wi-Fi left on. Native screenshots were inspected for Burmese glyphs, full rate-help text and focus-outline clearance at 375, 487 and 768 CSS px and desktop width; native input focus and `8000000` remained during resizing. Caption minimize and native taskbar-button restore passed. Native Ctrl+R on Sales replaced the accessible input element, cleared the unsaved draft and retained Sales/Burmese. Keyboard entry of 15 Pae, rate `8000000`, physical `0` Kyattha + `1` Pae + `3` Yway, making `3` and profit `1` showed `937500 MMK`, physical `11` and selling-equivalent `15` Yway. Switching to English preserved inputs/results. X-close exited normally; separate normal relaunches retained selected English and Burmese. These are agent-run native interactions and screenshot inspection, not a claim that the owner personally inspected the window. No application suite or desktop smoke was rerun for this connected check; existing production smoke evidence disabled renderer networking before its first load. Preview-host verification does not establish operational readiness.

- [ ] Deferred hardware follow-up: launch production with Wi-Fi off and any connected Ethernet physically unplugged, then repeat Sales reload, pricing, language switching and close/relaunch. The owner explicitly deferred this check; it is separate from the verified preview-host milestone and has not passed.

The foundation also includes placeholder routes for Suppliers, Workshop, Repairs, Payments, and Expenses. Local preview language persistence is **not** the final per-user preference. A headless Chrome smoke check verified the desktop sidebar, 390 px mobile layout, Burmese rendering, and language switch. No transaction posting action is enabled.

## Safe foundation extensions

- [x] Add exact decimal/rational parsing, MMK comparison and preview grouping, and versioned weight-normalization contracts without shop conversion constants.
- [x] Add configurable purity and validated rate quote models with immutable historical snapshots.
- [x] Add ownership-specific gold movement types, exact payment lines, and exchange-link validation with tests.
- [x] Add customer/supplier models and read-only list/detail layouts; keep search and record data unavailable until protected storage exists.
- [x] Add typed workshop, repair, expense, cashier, receipt, device, approval and audit foundations. These are data contracts, not enabled workflows.
- [x] Add non-operational Dashboard and Pawn overviews with unavailable values and disabled controls.
- [x] Add a responsive bilingual Jewelry Price Preview on the Sales route. Keep separate in-memory temporary 15/16-Pae SHOP_SELL inputs, validate traditional weight and equivalent inputs, and display exact physical/selling weights and fractional MMK. Component tests cover interaction, errors and language switching. No official rate, inventory, checkout, payment or financial record is written.
- [x] Lazy-load the original five route modules with a page-frame loading fallback and split shared vendor dependencies. The original optimization reduced the production entry from 1,409.05 kB to 13.83 kB. The additional Jewelry Price Preview is also lazy-loaded; before the Electron host, the entry was 20.84 kB and its route chunk was 18.57 kB. Preserving source execution order for the host's local production build now gives a 0.05 kB entry facade, 21.60 kB app startup chunk and 19.39 kB jewelry route chunk, with no chunk-size warning. Automated checks pass.
- [x] Check the Jewelry Price Preview in a browser: desktop screenshots reviewed; Edge viewport emulation at 375 px and 768 px passed in English and Burmese. Calculation, validation, language switching, usable controls, readable results, and absence of horizontal overflow or form overlap are verified below.
- [ ] Cosmetic follow-up: add a favicon. Browser checks currently report a 404 for `/favicon.ico`; this does not affect preview calculations or language switching.

Browser smoke checks covered 390, 768, 1280 and 1600 px widths on Dashboard, Inventory, Pawn and a detail route with no horizontal overflow or page errors. Burmese screens also fit at 390 and 768 px, and the language switch persisted after reload. This is preview verification, not target hardware or printer validation.

Jewelry Price Preview manual acceptance completed on 2026-10-12:

- Exact 15-Pae calculations passed: a temporary 8,000,000 MMK-per-Kyattha SHOP_SELL rate and 15 selling-equivalent Yway produce `937500 MMK`. An independently entered 16-Pae rate of 9,000,000 produces `2109375/2 MMK` for the same selling-equivalent weight, without deriving either purity's rate from the other.
- Physical weight remains separate from pricing equivalents: 11 physical Yway plus 3 workshop-making and 1 shop-profit Yway equivalents produce 15 selling-equivalent Yway; physical weight stays 11 Yway.
- Switching English/Burmese preserves entered inputs and calculated results.
- Changes to rate, purity or weight inputs clear stale results until Calculate is pressed again.
- Each purity retains its separately entered temporary rate when switching between 15 Pae and 16 Pae.
- Edge viewport emulation at 375 px and 768 px passed in English and Burmese: inputs, purity selector and Calculate remain usable; results are readable; no horizontal overflow or sidebar/header overlap covers the form.
- The owner reviewed the Burmese labels and confirmed their intended meanings.
- No application console errors occurred during calculation or language switching. The `/favicon.ico` 404 remains the outstanding cosmetic follow-up above.

This acceptance covers the unsaved preview only. Weight/input/display precision, rounding and final checkout rules remain **OPEN**. Workshop reference-purity matching, the proposed pawn extension length and pawn lifecycle design remain **PROVISIONAL**. No official rate, inventory, sale, checkout or payment is saved.

## Phase 2 — exact gold and money core

Foundation progress: exact MMK/rational helpers, rate and purity validation, ownership-separated inventory/movements, payment lines, exchange links and pawn history have tests. The conversion, jewelry-equivalent, purity/purpose rate matrix, gold-based price preview, workshop and pawn calculation subsets below are implemented. The phase remains incomplete: operational integration is unfinished, and scale/display/rounding, final checkout and other valuation/pawn decisions remain OPEN. Documented confirmations do not complete application tasks.

- [x] Add configurable pawn policy terms and immutable contract/extension snapshots; keep confirmed defaults and provisional extension settings outside calculation functions.
- [x] Implement exact simple/accrued/future interest for explicit whole-month inputs, interest-first partial payments and outstanding principal.
- [x] Implement fixed-cycle extension dates for unambiguous dates; reject unresolved month-end cases.
- [x] Add in-memory append-only payment/extension events with allocation evidence, original principal/due-date preservation and replay validation.
- [x] Test the owner's three examples, custom rates/terms, repeated payments/extensions, snapshot isolation, invalid inputs and blocked unconfirmed cases. No real persistence or submission flow is included.

- [x] Implement the confirmed exact gold-weight standard, half-Pae support, conversion in both directions, component overflow normalization and versioned snapshots with worked-example/round-trip tests.
- [x] Preserve fractional-Yway remainders for arbitrary gram inputs; verify zero, negative/fractional component rejection and large exact values.
- [x] Complete physical inventory measurement validation for shop stock and customer collateral. The validators now require positive gross weight, valid nonnegative optional measurements, agreement between original decimal text and exact values, and valid converted-net metadata/original measurements. They reject individual same-unit components above gross and retain pricing-equivalent rejection and ownership separation, without modifying records, deriving deductions, enforcing a component sum or comparing unlike units. Structural validation does not establish conversion-rule authority or verify cross-unit conversion output; these safeguards remain required before operational inventory writes. Precision, deduction procedures, rounding and inventory transitions remain OPEN. The 185 inventory tests and all 389 repository tests pass, as do typecheck, lint, formatting, build and whitespace checks. A targeted transitive `source-map-js` update from 1.2.1 to 1.2.2 resolves `GHSA-68fv-2mgg-jv7q`; `npm audit` reports zero vulnerabilities, with no direct or unrelated dependency changes. An automated headless Edge regression confirms the 15-Pae preview: rate `8000000`, physical `11`, making `3` and profit `1` produce `937500 MMK`, with physical weight still `11` Yway. Switching to Burmese preserves inputs/results, and there are no application console errors; the known `/favicon.ico` 404 remains cosmetic. The owner accepted the implementation review, validation report and automated headless Edge verification on 2026-10-13; no additional browser test is required.
- [x] Verify converted-weight snapshots against their original measurements and recorded conversion basis. `verifyConvertedWeight` validates original text/value agreement, units, exact amounts and conversion metadata, then recomputes with the captured historical standard explicitly. Legacy records require an externally supplied rule matching the recorded version and output unit; the caller must establish its trust independently of that metadata match. Verification rejects mismatches without modifying, freezing, repairing or backfilling records. Tests cover correct/fractional/large values, forged factors and amounts, invalid originals/metadata, missing or mismatched legacy context, changed current defaults, non-mutation and compatibility with existing structural inventory validators. All 67 focused tests and 456 repository tests pass, as do typecheck, lint, formatting and build; `npm audit` reports zero vulnerabilities. Implementation review accepted on 2026-10-13. Arithmetic consistency does not establish standard authenticity, operational authorization or permission to write inventory; future trusted-service integration remains separate and production writes stay disabled. No UI, database, migration or dependency changes are included. All OPEN/PROVISIONAL decisions, including precision, rounding and deduction procedures, remain unchanged.
- [ ] Implement weight input/display precision and any rounding only after owner confirmation. No pricing, valuation or checkout is included in the conversion engine.
- [x] Define configurable nominal purity grades separately from actual assay results; implement exact Pae/Yway, fraction, percentage and karat conversions.
- [x] Define earlier paired daily/base and manual purity-specific rate models with weight/purity snapshots and independent buy/sell amounts. Retain these as compatibility models; current commercial requirements use the purity/purpose matrix.
- [x] Add generic derived/manual/override rate-policy previews, exact proportional derivation and immutable snapshots. These historical calculation capabilities do not authorize automatic commercial purity-price derivation. Override evidence still needs trusted verification; no live operation is enabled.
- [x] Test every confirmed grade and both derived rate directions, manual pricing, approval-scope rejection, fractional amounts and snapshot independence.
- [x] Add explicit REFERENCE/SHOP_SELL/SHOP_BUY rate types with independently frozen purity, standard, amount and metadata snapshots.
- [x] Add separate physical/workshop/profit/selling weight roles and exact item-specific equivalent-weight addition; reject pricing equivalents at inventory boundaries.
- [x] Add a pure, explicitly supplied purity/purpose rate matrix and gold-based jewelry price preview. Require the item's matching SHOP_SELL quote without purity derivation; preserve exact MMK, physical weight and immutable calculation snapshots. Test missing/duplicate quotes, 15-Pae/16-Pae independence, fractions and large values. No live rate selection, checkout or rounding is enabled.
- [x] Add pure workshop settlement calculations from a supplied REFERENCE snapshot, preserving exact MMK, workshop/job/item IDs and intended settlement context. No payment or payable is recorded.
- [x] Test 11 + 3 + 1 = 15 Yway, 1 Pae 7 Yway normalization, unchanged physical inventory, zero/item-specific equivalents, negative/fractional/large values, purpose/standard/branch guards and immutable historical snapshots.
- [ ] Confirm settlement-day reference selection/expiry, equivalent/amount rounding, item pricing authority and workshop payment/adjustment rules before enabling workflows. Keep reference-purity matching explicitly PROVISIONAL.
- [ ] Integrate the confirmed configurable 15-Pae jewelry default, active 16-Pae support, independent purity/purpose quote entry and item-purity SHOP_SELL selection into future authorized services/UI, with tests. The interactive preview uses temporary in-memory values only; it does not implement official rate settings or operational service integration.
- [ ] Implement _confirmed_ sale, buyback, exchange and pawn calculators with edge case tests.
- [ ] Check overflow, negative/zero inputs, currency representation, and rounding boundaries.

## Phase 3 — durable local data and access control

- [ ] Add SQLite adapter and migrations for branches, users/roles, customers, rates, owned inventory, transactions, pawn collateral and payments.
- [ ] Add atomic append-only movements/ledger entries, audit events, and reversible correction flows.
- [ ] Add local login/session handling, role checks, manager approvals for enabled sensitive operations.
- [ ] Build encrypted or otherwise adequately protected automated local backup, restore workflow, and restore drill.

## Phase 4 — working single-workstation POS

- [ ] Rates, customers, shop inventory, barcodes/QR, sale and receipt.
- [ ] Buyback and exchange with correct ownership and cash/inventory movements.
- [ ] Pawn issue, collateral storage, payments, extensions, redemption, overdue listing, and tickets.
- [ ] Cash/MMQR/bank and split payments after shop rules are confirmed; basic reconciled reports.
- [ ] End-to-end tests and actual hardware checks for offline use, scanner, printer, power loss, permissions, backup and restore.

## Later releases

- [ ] Supplier, workshop, repairs, expenses, cashier shifts, stock count, photos, richer reports.
- [ ] Design and test sync protocol and conflicts; add API/PostgreSQL, authorized devices, owner dashboard, then mobile apps.
- [ ] Multi-branch stock transfers, advanced analytics, reminders, accounting integrations.

## Current next step

Review the remaining decisions in `docs/open-questions.md`: applicable quote selection/expiry, fractional MMK rounding, final charges/discounts, item/settlement permissions and the provisional workshop/pawn rules. Independent commercial pricing and the customer gold-based component no longer need reconfirmation. Existing domain examples can be reviewed with `npm test -- src/core/gold/rateMatrix src/core/gold/jewelrySalePricing src/core/gold/jewelryWeight src/core/gold/purposeRate src/core/operations/workshopSettlement`; further application work requires its own implementation task. Assay applicability, weight precision and pawn exceptions remain OPEN. Keep workflows non-operational until authorization, atomic local storage, printer, backup and restore are verified.
