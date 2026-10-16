# Isolated Electron shared-service smoke — validation report

Implementation review acceptance is **pending**. Baseline: clean synchronized `master` at `8396274ce67cc374e55fccce99ecf094d136bfb6`. Branch: `review/electron-shared-service-smoke`. Client date: 2026-10-15. Repository commands use Windows x64 Node **24.20.0**.

## Fresh evidence

| Command                                                                                                                                                                                    | Result                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run shared-service:smoke`                                                                                                                                                             | Passed dedicated typecheck, 28-module test-only SSR build, actual Windows x64 Electron **44.7.0** / embedded Node **24.21.0**, all **24 grouped checks**, zero exit, temporary-profile cleanup. No window/web contents. |
| `npm test -- electron/testing/shared-service-checks.test.ts`                                                                                                                               | Passed **1 test / 1 file**, running the same 24 grouped assertions under Node.                                                                                                                                          |
| `npm test -- src/services src/core/security src/core/gold/shopRatePublicationPlan.test.ts src/core/gold/shopRateReconfirmationPlan.test.ts electron/testing/shared-service-checks.test.ts` | Passed **679 tests / 7 files**.                                                                                                                                                                                         |
| `npm test`                                                                                                                                                                                 | Passed **1604 tests / 43 files**.                                                                                                                                                                                       |
| `npm run typecheck`                                                                                                                                                                        | Passed. Dedicated smoke TypeScript check also passes within the smoke command.                                                                                                                                          |
| `npm run lint`                                                                                                                                                                             | Passed, including new smoke TypeScript/launcher.                                                                                                                                                                        |
| `npm run build`                                                                                                                                                                            | Passed; existing client build remains 260 modules.                                                                                                                                                                      |

The initial harness test/typecheck rejected a fixture that supplied a bare resolved quote to the pricing matrix, which requires a captured snapshot. The fixture now explicitly captures it at the supplied evaluation instant through the existing snapshot API; no production source was changed. Final passing results above include the correction.

## Cases and boundaries

The **24 grouped checks** are 11 per purpose plus two selling-price controls, not a count of individual assertions or additional Vitest cases. They use the actual accepted trusted-session/owner checkers and coordinator, publication/reconfirmation planners, current-reference resolver and exact pricing engine. Existing fictional fixture factories are reused; no production rates, sessions, owners or permissions are provided.

Both purposes exercise new publication, next-day reconfirmation, expired previous-day confirmation, a subsequent replacement, historical replay after another midnight under a later synthetic session, unchanged state, payload-mismatch rejection and fresh authorization on both replay operations. They check non-owner/actor/expiry denial before state reads, revocation during lookup, redacted source failures, uninvoked accessor credentials, frozen independent output, Burmese audit text and exact large fractional rates. SHOP_SELL controls assert rational **937500/1** and **3984375/4** MMK from rates 8,000,000 and 8,500,000, with **11 physical / 15 equivalent Yway**. No formatted approximation is used to assert exactness.

The separate Electron main validates `process.type`, pinned version and Windows x64 runtime, and checks that no window/web contents exists. The launcher builds only the isolated ignored subtree, uses a unique temporary profile, clears inherited Electron Node mode, requires success output plus zero exit, times out after 30 seconds and removes its own directory only after exit. No normal startup, renderer, preload/IPC, application storage, SQLite, persistent retries or financial command is connected. No dependency or lockfile changes.

No claim is made that this compatibility smoke authenticates real people/sources/time, publishes a rate, proves actual currentness, commits records, prevents races, verifies operational ordering or enables writes. Separate authorization/state observations and the existing capture/metadata chronology limits remain. Operational owner provisioning, grants, approvals, clock/recovery safeguards and atomic final validation/retry/write binding are still deferred. All CONFIRMED/OPEN/PROVISIONAL classifications remain unchanged; financial writes remain disabled. No new owner visual test is needed for this windowless harness.

## Formatting and historical evidence

Repository-wide formatting initially reported **24 unchanged CRLF-only checkout files**. A read-only comparison verified their LF-normalized content matches HEAD and Prettier. Only scoped documentation was formatted; unrelated files remain untouched. Final `npm run format:check` exits **1** for **22 untouched CRLF-only files**, so no repository-wide formatting pass is claimed:

```text
docs/business-rules.md
docs/open-questions.md
docs/security.md
docs/shop-rules.md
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
```

`npx prettier --check README.md TASKS.md docs/architecture.md docs/gold-rate-management.md docs/validation/shared-service-smoke.md package.json scripts/shared-service-smoke.mjs tsconfig.shared-service-smoke.json smoke/shared-service/main.ts smoke/shared-service/checks.ts electron/testing/shared-service-checks.test.ts` passed. Working `git diff --check` and staged `git diff --cached --check` passed for the reviewed eleven-file scope. Git also reports its existing autocrlf checkout notices for scoped LF-formatted files; they are not whitespace errors or unrelated content changes.

Existing desktop, SQLite/recovery smokes, audit, visual checks and physical-disconnection evidence are **historical, not rerun** for this milestone. Their host/storage/dependency boundaries are unchanged; the new standalone smoke build does not change shared host/build configuration. Physical disconnection remains a separate pending follow-up. Previous PR #15 test/review results remain historical; the table above records fresh runs on this branch.
