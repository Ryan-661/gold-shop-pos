# Manual weight-input preview — validation report

Technical implementation review **accepted at `595b1d5`**; semantic/personal review of the new Burmese wording and IME/hardware checks remain **pending**. Client date: 2026-10-16. Baseline: clean synchronized `master` at `ec1f161387662fd417f13a2e30c1616695beef55`; branch `review/preview-manual-weight-input`. Repository commands use Windows x64 Node **24.20.0**. Native desktop smokes report Electron **44.7.0**, embedded Node **24.21.0**, Chromium **152.0.7977.130**, Windows x64.

## Independent technical review and acceptance

Technical implementation review accepted at `595b1d50ba5c52bca01af64c95da2c42e2baebc1`, with exact Git tree `7ad3e66714f24fdf530077e9969438ca3d4c9c74` independently matched: 20 files, +1094/-123. No blocking code findings remain. The owner authorized recording technical acceptance and merging PR #19 while keeping personal Burmese wording, IME and hardware checks explicitly pending.

Independent Linux x64 Node **24.21.0** validation passed **277 focused tests in 12 files**, **1645 full-suite tests in 45 files**, ordinary typecheck including the shared-service smoke graph, lint, the 262-module production build, full formatting in the LF review checkout, working/staged whitespace checks and all seven local links in added documentation. Separate actual-module probes passed **600 independently calculated exact source/step cases and 179 runtime-boundary cases**, with no coercion/getter hooks invoked. All **49 core production/support modules** remain byte-identical to the accepted baseline. All three required pricing examples remain exact; selected-source behavior, immutable captured evidence, inactive-source handling and display/language independence were inspected and tested.

Windows desktop smoke and screenshot/layout results below were inspected as author-reported evidence; independent review did not execute Windows Electron or view those local screenshots. The 32 original Windows CRLF-only warnings remain separately documented and were not reproduced in the LF checkout. Technical acceptance does not complete semantic/owner review of new Burmese wording, personal IME/assistive-technology/hardware checks or physical-disconnection testing, and does not establish operational posting readiness.

The acceptance closeout changes documentation only, repeats scoped documentation formatting and whitespace checks, and reruns no application tests or native smokes. No next milestone starts; financial writes and other sensitive operations remain disabled, with every remaining OPEN/PROVISIONAL rule preserved.

## Implemented boundary

`src/config/preview-weight-input.json` supplies preview-only policy `PREVIEW-MANUAL-WEIGHT-INPUT`, version `1`. `manualWeightDecimal` validates primitive text before normalization and exact parsing, checks nonnegative source values and step divisibility using BigInt rational arithmetic, and applies the gram source's three-place limit. No Number/parseFloat/toFixed or floating-point remainder establishes a weight or price. General exact constructors and conversion APIs are untouched.

`calculateJewelryPreview` reads own primitive text fields without invoking ordinary getters/coercion hooks. It validates only the selected physical source. Traditional mode keeps whole Kyattha/Pae and adds exact 0.1-step Yway to the existing whole-component conversion. Gram mode converts its valid exact source through the explicitly captured confirmed standard; the result is never snapped to a manual Yway grid. Making/profit use 0.01/0.1 steps. Successful results retain independently frozen source text/unit, exact values, policy identity/version, capture instant and conversion standard alongside the existing calculation. This evidence is in memory only, not an inventory measurement or persisted financial snapshot.

React owns unsaved text/state and renders localized controls, hints and field-specific accessible errors. It stores both physical drafts, starts in traditional mode and clears results on mode/calculation-input changes. Only the chosen source participates. Language, grams-display preference and separate purity rates retain existing semantics; display OFF does not disable manual gram entry. No settings authority, automatic scale capture or business persistence is introduced.

## Fresh validation

| Command                                                                                                                                                                                                    | Result                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm test -- src/app src/locales src/core/gold/weightConversion.test.ts src/core/gold/jewelryWeight.test.ts src/core/gold/jewelrySalePricing.test.ts src/core/common.test.ts src/core/money/money.test.ts` | **277 tests / 12 files passed**.                                                   |
| `npm test`                                                                                                                                                                                                 | **1645 tests / 45 files passed**.                                                  |
| `npm run typecheck`                                                                                                                                                                                        | Passed, including the existing dedicated shared-service smoke configuration.       |
| `npm run lint`                                                                                                                                                                                             | Passed.                                                                            |
| `npm run build`                                                                                                                                                                                            | Passed; **262 client modules**, also built by production smoke.                    |
| `npm run desktop:smoke`                                                                                                                                                                                    | Passed in the actual runtime above, with renderer networking disabled before load. |
| `npm run desktop:smoke:dev`                                                                                                                                                                                | Passed in the actual runtime above against its owned Vite server.                  |

Each desktop smoke retains actual focused Ctrl+R main-frame load/document replacement, language/display persistence through reload and a second Electron process, unsaved draft clearing, independent purity rates, Myanmar/mixed digits, exact old prices, grams details/halfway display and all existing applicable security probes. No application interaction console errors occurred. New source checks exercise both languages, retained source drafts, display-independent grams, precision rejection and exact fractional results. Existing layouts cover ten widths from 375 to 1280 CSS px; an additional **36 manual-source/validation layouts per host** cover both languages, two valid sources and all four invalid-source/equivalent fields at 375, 768 and 1280 CSS px, including focused input outlines, accessible errors, usable controls and no horizontal overflow.

An initial typecheck identified that the old model-test factory needed the newly required source fields; fixtures were updated before the passing runs. Model comparisons now compare calculations separately from deliberately distinct original-text evidence. Preview quarter-Yway profit fixtures were updated to permitted steps, with explicit equivalent general-core quarter-Yway pricing coverage retained. Initial screenshot inspection prompted a narrow full-width exact-price row for long gram-source fractions; error spacing also preserves the focused outline and full Burmese text. Screenshot capture waits after Ionic scrolling so evidence reflects the intended input/result. Both desktop commands were repeated after layout/capture changes.

## Exact regressions and input preservation

| Source at 8,000,000 MMK/Kyattha                | Exact result                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Traditional 1 Pae + 3 Yway, making 3, profit 1 | Physical **11 Yway**, selling equivalent **15 Yway**, price **937500/1 MMK**.                 |
| Physical 11.1 Yway, making 3.25, profit 1.2    | Physical **111/10 Yway**, selling equivalent **311/20 Yway** (15.55), price **971875/1 MMK**. |
| Physical 1.403 g, making 3, profit 1           | Physical **7183360/653173 Yway**, price **612253250000/653173 MMK**.                          |

All four permitted/rejected pairs from the owner contract run with Western, Myanmar and mixed digits. Tests also exercise zero, overflow, large exact inputs, original whitespace/text preservation, malformed syntax, unintended runtime numbers/bigint/boxed strings/arrays/null/undefined/coercible objects and getter/inherited fields. Hooks remain uncalled, source objects unchanged, inactive fields ignored and returned evidence frozen. Existing physical unsigned-component and equivalent decimal/sign/zero behavior remain, except for the explicitly changed precision rules. Exact constructors, arbitrary scalar fractions and the whole-component API retain their prior contracts, including rejection of fractional component strings by that API. Existing historical/captured-standard display regressions remain part of the focused/full suite.

## Formatting, review and limitations

Repository `npm run format:check` initially reported **39 baseline CRLF-only files** and finally exits **1 for 32 untouched CRLF-only files** after formatting the seven affected existing documents. A fresh read-only check verifies each remaining file matches HEAD after LF normalization and passes Prettier with that normalization; no file is rewritten by the comparison. Scoped formatting passes for all 20 milestone files. Working `git diff --check` and staged `git diff --cached --check` pass. Git also emits its expected LF-to-CRLF checkout notices; these are separate from whitespace errors. No unrelated normalization is included or repository-wide formatting success implied.

Final native screenshots are retained locally with `POS_PREVIEW_SCREENSHOTS=1`: production `C:/Users/R/AppData/Local/Temp/pos-grams-preview-out9rg`, development `C:/Users/R/AppData/Local/Temp/pos-grams-preview-UhMlE2`. Inspected examples include Burmese focused gram errors at 375 px, English exact gram-source results at 375 px, both languages' focused traditional/gram controls at 768 px and both languages' full-width exact prices at 1280 px. Agent inspection covers English/Burmese at narrow and desktop widths, focused inputs, validation and exact results; it does not establish personal owner/native-speaker acceptance, physical scale accuracy, keyboard/IME/assistive-technology behavior or physical laptop disconnection. New Burmese source/hint/error translations still require semantic/owner review; personal IME/hardware checks remain pending. Technical implementation review is accepted at `595b1d5`.

No dependencies, SQLite/schema/migration/persistence, login/authorization, official rate management, approvals, scale drivers, financial rounding, pricing-formula or pawn changes are included. Financial writes remain disabled. Broader component syntax, database representation/storage precision, numbering/privacy, scale capture/calibration, clock/recovery, final settlement and all other OPEN/PROVISIONAL decisions remain unchanged. Database native smoke and audit are historical, not rerun; the fresh full suite includes the existing storage unit tests. No next milestone begins here.

## Scoped review commands

The final scope is the following 20 files; no dependency/lockfile or core production arithmetic source changes. The array below is used for scoped formatting and explicit staging (PowerShell):

```powershell
$milestoneFiles = @(
  "README.md", "TASKS.md",
  "docs/shop-rules.md", "docs/business-rules.md",
  "docs/open-questions.md", "docs/features.md", "docs/localization.md",
  "docs/validation/preview-manual-weight-input.md",
  "electron/smoke.ts",
  "src/app/JewelryPricePreviewPage.tsx",
  "src/app/JewelryPricePreviewPage.test.tsx",
  "src/app/jewelryPreviewModel.ts", "src/app/jewelryPreviewModel.test.ts",
  "src/app/previewWeightInput.ts", "src/app/previewWeightInput.test.ts",
  "src/config/preview-weight-input.json",
  "src/core/gold/jewelrySalePricing.test.ts",
  "src/locales/en.json", "src/locales/my.json", "src/theme.css"
)
npx prettier --check @milestoneFiles
git diff --check
git add -- @milestoneFiles
git diff --cached --check
```

Scoped formatting and both whitespace commands exit 0. Repository `npm run format:check` exits 1 for the unchanged files below (all confirmed CRLF-only using the read-only comparison):

```text
docs/architecture.md
docs/gold-rate-management.md
docs/rate-command-consistency.md
docs/security.md
docs/validation/shared-service-smoke.md
electron/testing/shared-service-checks.test.ts
electron/testing/shared-service-launcher.test.ts
package.json
scripts/shared-service-smoke.mjs
smoke/shared-service/checks.ts
smoke/shared-service/launcher.ts
smoke/shared-service/main.ts
smoke/shared-service/sqliteCompatibility.ts
src/core/common.test.ts
src/core/common.ts
src/core/gold/shopRateCurrent.test.ts
src/core/gold/shopRateCurrent.ts
src/core/gold/shopRateDay.test.ts
src/core/gold/shopRateDay.ts
src/core/gold/shopRateEvidence.ts
src/core/gold/shopRatePlanEvidence.ts
src/core/gold/shopRatePublicationPlan.test.ts
src/core/gold/shopRatePublicationPlan.ts
src/core/gold/shopRateReconfirmationPlan.test.ts
src/core/gold/shopRateReconfirmationPlan.ts
src/core/money/money.test.ts
src/core/money/money.ts
src/services/ownerCheckedShopRatePlanning.test.ts
src/services/ownerCheckedShopRatePlanning.ts
src/services/shopRateOwnerAuthorization.test.ts
src/services/shopRateOwnerAuthorization.ts
tsconfig.shared-service-smoke.json
```
