# Compact pawn summary — focused validation

Date: 2026-10-26 (client date). Status: **technical review accepted at `5ab17e8`; PR #44 remains draft and unmerged, awaiting explicit merge authorization**. No human or deployment acceptance implied.

Original implementation source: `902d766156bf15a0be3f9042e27ac0957a26b4fd`, based on `de2ff381a930084f2ec5874c6db9468d7733e38c`. The original checks below ran on those application and harness files before committing; `75a2c35` then added only this report and TASKS. The later PR #44 review correction is recorded separately below; original Windows layout evidence is not a fresh run of that correction.

## Scope

The saved pawn detail now starts with current principal. When a payment reversal exists, the summary identifies the latest reversal by its saved revision and shows that exact payment's historical principal alongside its saved cash refund. Original-payment and reversal links focus their corresponding entries in the full history below. Later payments do not replace the historical balance of the reversed payment. Multiple reversals remain in full history.

Without a reversal, reversal fields are omitted. If the linked payment is absent, the summary retains its known identifier/refund but labels the historical principal as not recorded; it neither substitutes another event nor invents zero. All values come from the existing authenticated detail projection. No financial formula, balance transition, persistence, authorization or posting boundary changes. Existing ticket/history text is retained; the ticket projection adds only stable row IDs for screen navigation, and printed ticket content is unchanged.

The historical/refund pair uses two columns when the summary has at least 34rem of content width and stacks otherwise. Current principal stays first. Links follow the amounts so long identifiers do not separate the three figures on narrow screens. Text wraps and keyboard focus is visible, including the history targets.

## Original checks — historical evidence

| Command                                                                                                       | Result                                        |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `npx vitest run src/app/PawnDesk.test.tsx src/core/pawn/ticket.test.ts src/app/OwnerCorrectionsPage.test.tsx` | PASS: 24 tests in 3 files                     |
| `npm run typecheck`                                                                                           | PASS                                          |
| `npm run lint`                                                                                                | PASS                                          |
| `npm run desktop:build`                                                                                       | PASS: application and Electron bundles        |
| `node scripts/corrections-smoke.mjs`                                                                          | PASS: source / target / reopened; six layouts |

Focused English/Burmese cases cover current-principal ordering, exact 1,000,000 / 800,000 / 220,000 evidence, navigation/focus into unchanged original history, missing versus empty reversal projections, missing linked payment history, and multiple unordered reversals with later payments/current balances. Rendering does not mutate supplied evidence or invoke prepare/commit.

The Windows harness uses fresh temporary synthetic profiles and the built checkout renderer with real IPC/storage, linked payment reversal, print projection and protected restore/restart checks. Its layout probes cover both languages at 375, 768 and 1280 CSS pixels: exact amounts, expected grid columns, text/summary/page overflow, nonoverlapping amount cells, valid targets below the summary, Tab/Shift+Tab and Enter navigation. Screenshots and metrics remain local; profiles, archives, credentials and databases are excluded from this PR.

Final native result: **PASS, source / protected target / reopened phases**, Electron 44.7.0, Node 24.21.0, SQLite 3.53.4. All six final screenshots were visually inspected by the agent and show the intended summary, without observed clipping or overlapping labels. English/Burmese both measured:

| Window width (CSS px) | Summary content width (CSS px) | Historical/refund columns | Amounts / overflow / overlap / targets / keyboard |
| --------------------- | ------------------------------ | ------------------------- | ------------------------------------------------- |
| 375                   | 245                            | 1 (stacked)               | PASS                                              |
| 768                   | 609                            | 2                         | PASS                                              |
| 1280                  | 719                            | 2                         | PASS                                              |

Final private evidence is retained under `%TEMP%/pos-corrections-smoke-OW9bMN`: `pawn-summary-{en,my}-{375,768,1280}.png` and corresponding metric JSON. The directory also contains synthetic profiles/archives and is not a PR attachment. Scoped Prettier and `git diff --check` pass.

An initial native run passed before moving identity links below the figures. A later screenshot review found compositor timing races, despite passing geometry assertions: some captures showed the previously focused history. The harness now waits for the summary's visible position, two animation frames and a short compositor delay before capture; the final run above supersedes those captures. The final Electron build and lint passed again after the harness correction. An initial lint run also found an unused test-fixture binding, corrected before the passing checks above. No failed application behavior was masked.

## PR #44 review correction — reversed full settlements

The reviewer identified that the summary matched only `payment`, although existing reversal eligibility also includes `redeem`. A reversed full 1,020,000-MMK settlement has known historical principal **0**; it was incorrectly labelled not recorded and its original-event link was absent in both languages. The summary now accepts either eligible operation while retaining the exact linked event ID. No financial/reversal eligibility or authorization rule changes.

Added two English/Burmese integration regressions using the existing domain planner to produce a genuine full-settlement event. Before the fix, both failed with the translated not-recorded text instead of `0`. After the fix, they verify current principal **1,000,000**, refund **1,020,000**, historical principal **0**, the original settlement's retained history text, link/focus navigation and unchanged supplied evidence; no prepare/commit is invoked. Existing missing-history tests still require not recorded rather than an invented zero.

Fresh follow-up validation:

- `npx vitest run src/app/PawnDesk.test.tsx -t 'reversed full settlement'`: before fix, **2 failed** (15 unrelated cases skipped).
- `npx vitest run src/app/PawnDesk.test.tsx src/core/pawn/ticket.test.ts src/app/OwnerCorrectionsPage.test.tsx`: after fix, **26 passed in 3 files**.
- `npm run typecheck` and `npm run lint`: **PASS**.
- `npm run desktop:build`: **PASS**, application and Electron bundles.
- Scoped Prettier and `git diff --check`: **PASS**.

Independent review reported the original 24 tests, typecheck, lint and scoped formatting passed at `75a2c35`, with two additional bilingual regressions failing. That is supplied independent evidence, not a fresh agent rerun of the original head. Windows layout/restore results above remain historical author-reported evidence; no fresh Windows layout, full-suite, personal keyboard/IME or installed-candidate acceptance is claimed for this lookup correction. PR #44 remains draft; live posting stays disabled.

## Independent technical acceptance

The owner requested recording acceptance of PR #44 after reporting independent passes for **28 focused tests, including both original review regressions**, typecheck, lint and scoped formatting. Reversed settlements now show known historical principal **0** and link to the original event; genuinely missing history still displays as unknown. GitHub was checked at this closeout: reviewed head `5ab17e857222fb3de2ba7812c0ad25b2a281a319`, draft, open and unmerged.

These are supplied independent-review results, distinct from the author-run 26-test result above. No application tests, build, Windows layout or installed-candidate checks were rerun to record acceptance. This closeout changes TASKS and this report only. Windows layout/restore evidence remains historical and author-reported; no new packaged candidate was tested. Personal wording/keyboard/IME, replacement-machine recovery, physical printing and opening-data gates remain pending. Technical acceptance does not authorize merge, live activation or cutover; PR #44 stays draft and unmerged until an explicit source-merge instruction.

## Candidate and deployment limits

This is checkout build/synthetic validation, not acceptance of a new installed release artifact. No portable release candidate was rebuilt or packaged, and the previously tested candidate was not replaced. Earlier artifact hashes/acceptance remain bound to that earlier candidate and do not cover this source change. A future candidate incorporating it needs new file hashes, exact source provenance and affected installed acceptance checks.

Ryan's personal keyboard/IME and wording acceptance, replacement-physical-machine recovery and physical-printer acceptance remain pending. The operational posting/activation boundary still needs implementation/review. Real stock sheets stay empty and assignments UNKNOWN/PENDING until shop information is available; repeated collection requests are on hold. No real inventory/opening cash was entered. Live posting stays disabled; activation and cutover remain unauthorized. No full-suite rerun or fresh personal keyboard test is claimed here.
