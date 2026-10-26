# Compact pawn summary — focused validation

Date: 2026-10-26 (client date). Status: implementation under technical review; no human or deployment acceptance implied.

Tested implementation source: `902d766156bf15a0be3f9042e27ac0957a26b4fd`, based on `de2ff381a930084f2ec5874c6db9468d7733e38c`. Tests/build/native checks ran on those application and harness files before committing; only this report and TASKS are added afterward. No production application source changed after the final checks.

## Scope

The saved pawn detail now starts with current principal. When a payment reversal exists, the summary identifies the latest reversal by its saved revision and shows that exact payment's historical principal alongside its saved cash refund. Original-payment and reversal links focus their corresponding entries in the full history below. Later payments do not replace the historical balance of the reversed payment. Multiple reversals remain in full history.

Without a reversal, reversal fields are omitted. If the linked payment is absent, the summary retains its known identifier/refund but labels the historical principal as not recorded; it neither substitutes another event nor invents zero. All values come from the existing authenticated detail projection. No financial formula, balance transition, persistence, authorization or posting boundary changes. Existing ticket/history text is retained; the ticket projection adds only stable row IDs for screen navigation, and printed ticket content is unchanged.

The historical/refund pair uses two columns when the summary has at least 34rem of content width and stacks otherwise. Current principal stays first. Links follow the amounts so long identifiers do not separate the three figures on narrow screens. Text wraps and keyboard focus is visible, including the history targets.

## Fresh checks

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

## Candidate and deployment limits

This is checkout build/synthetic validation, not acceptance of a new installed release artifact. No portable release candidate was rebuilt or packaged, and the previously tested candidate was not replaced. Earlier artifact hashes/acceptance remain bound to that earlier candidate and do not cover this source change. A future candidate incorporating it needs new file hashes, exact source provenance and affected installed acceptance checks.

Ryan's personal keyboard/IME and wording acceptance, replacement-physical-machine recovery and physical-printer acceptance remain pending. The operational posting/activation boundary still needs implementation/review. Real stock sheets stay empty and assignments UNKNOWN/PENDING until shop information is available; repeated collection requests are on hold. No real inventory/opening cash was entered. Live posting stays disabled; activation and cutover remain unauthorized. No full-suite rerun or fresh personal keyboard test is claimed here.
