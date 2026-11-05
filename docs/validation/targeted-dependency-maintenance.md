# Targeted dependency maintenance

Status: targeted upgrades and validation complete; draft review required. No live activation/cutover.
The owner authorized merging PR #54 at reviewed `250a8dfe73c3c054bf0e4c9bfe3c85ab0c43e088`.
Merge `30a5e8ffadac3958c54062c8514988947493df90` has the exact same tree
`b35c0924b67d02b36ca2ac03f3c1cbb6abd82421`; local clean master was fast-forwarded.
Maintenance starts from that merge on an isolated worktree. PR #30 and frozen candidates
remain unchanged. Historical candidate `d8d3770` still contains Electron 44.7.0;
this maintenance does not update or recertify its immutable bytes.

## Assessment and selected changes — 5 November 2026

The baseline audit reproduces **13 moderate / 3 high** package findings. These are
package-level counts, including vulnerable dependency propagation, not 16 independent
product exploits. Registry versions/engines, upstream advisories and actual import and
packaging paths were inspected before changing the lockfile. No forced audit fix,
major override, blanket update, audit suppression or dependency downgrade is used.

| Root cause / affected baseline                                     | Exposure and compatible action                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Electron 44.7.0, high, below fixed 44.9.1                          | Actual shipped Windows runtime, despite its devDependency classification. eMudhra trust mitigation affects Chromium and embedded Node TLS clients. Upgrade within major 44 to **44.10.2**, retain exact pin; embedded Node becomes 24.22.2 and Chromium 152.0.7977.169. SQLite remains 3.53.4. Offline request restrictions reduce current exposure, not a substitute for the patch.                                               |
| Vite 8.3.1, high, affected 8.3.0–8.3.2; fixed 8.3.3+               | Development server/editor-launch and file-serving issues; not a Vite server shipped with the offline application. Loopback binding does not prove immunity to browser/local attack paths. Upgrade within major/minor to **8.3.6**, raise declared floor; required PostCSS/Rolldown patch dependencies follow.                                                                                                                      |
| Vitest / @vitest/mocker 4.1.11, two moderate package findings      | Test/dev-server mock-registration injection and Windows redirect traversal; not shipped application code. Upgrade the matching Vitest package family to **4.1.12**, raise declared floor. Remain on major 4 instead of adopting unrelated major 5.                                                                                                                                                                                 |
| Undici 7.30.0, high                                                | jsdom 29.1.1's installed test dependency, not the host or Electron built-in fetch implementation. Eight advisories cover EventSource, integrity, decoding, redirects, TLS and WebSockets; 7.30.1 is patched. Resolve **7.30.2** within jsdom's existing `^7.25.0` range, with no new direct dependency or override.                                                                                                                |
| Two minimatch 10.2.6 copies, moderate, plus affected parent chains | Retained at 10.2.6. Published fix is **11.0.1+**, outside `@ts-morph/common@0.29.0`'s `^10.0.1` and `@typescript-eslint/typescript-estree@8.70.1`'s `^10.2.2` ranges. The latest compatible parents checked (Ionic 9.0.10/output-target 1.7.0 and typescript-eslint 8.72.1) still lead to minimatch 10. Forcing major 11 is not a compatible resolution. Unrelated root minimatch 3.1.5 is outside this advisory's affected range. |

Primary references: [Electron advisory](https://github.com/electron/electron/security/advisories/GHSA-jr5w-w6x2-84p9),
[44.10.2 release](https://github.com/electron/electron/releases/tag/v44.10.2),
[Vite editor/file advisory](https://github.com/advisories/GHSA-587h-7wmj-h5pm),
[Vite 8.3.6](https://github.com/vitejs/vite/releases/tag/v8.3.6),
[Vitest mock registration](https://github.com/vitest-dev/vitest/security/advisories/GHSA-qxg6-89mg-rqv8),
[Vitest Windows traversal](https://github.com/vitest-dev/vitest/security/advisories/GHSA-xp26-3454-mjgp),
[Undici patched release](https://github.com/nodejs/undici/releases/tag/v7.30.1),
[7.30.2 follow-up](https://github.com/nodejs/undici/releases/tag/v7.30.2),
[minimatch advisory](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249).
Exact affected ranges and additional Vite/Undici advisory IDs are retained in the local
before/after audit JSON; the report below records the remaining package names explicitly.

## Remaining findings and runtime reachability

After resolution, audit still exits 1: **11 moderate, zero high/critical**. Remaining
packages: `@ionic/react`, `@stencil/react-output-target`, `@ts-morph/common`, `ts-morph`,
`minimatch`, `typescript-eslint`, and `@typescript-eslint/{eslint-plugin,parser,type-utils,typescript-estree,utils}`.
All trace to [GHSA-g3hv-75wg-m249](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249),
two nested minimatch 10 copies. `npm audit --omit=dev` also exits 1, with **five moderate**
Ionic/Stencil/ts-morph/minimatch package findings; it is not a clean production audit.
Audit suggests Ionic 8.8.19/typescript-eslint 8.36.0
downgrades outside the declared ranges; those are not adopted.

The advisory requires attacker-supplied glob patterns with `optimizationLevel >= 2`.
Current tooling uses repository-controlled configuration; customer amounts, names,
searches and item codes are not supplied as minimatch patterns. Do not treat untrusted
repositories/configuration as safe or describe this as a fixed vulnerability.

Ionic imports the output-target **runtime subpath**, not its ts-morph generator.
An instrumented production renderer build captures 285 emitted module IDs and finds no
minimatch, ts-morph, typescript-eslint, Undici or Vitest modules. The actual portable
application copy contains static renderer/Electron bundles plus the Myanmar font package,
not the development installation's entire node_modules. Production npm classification
alone therefore overstates the deployed Node dependency path; it does not erase the
remaining package audit findings. Pending parent-package fixes or a separately justified
major compatibility change remain necessary. No risk-acceptance/deployment approval is granted.

The host Node 24.20.0 and Windows trust store are unchanged. Updating the installed Undici
package does not patch Node's built-in Undici/fetch. An npm audit is not a complete
scan of Chromium, embedded Node or the workstation. Frozen 44.7.0 artifacts retain their
old security characteristics and are not promoted for live deployment.

## Validation

Dependency setup uses `npm ci --ignore-scripts --no-audit --no-fund`, followed by explicit
`node node_modules/electron/install.js` for the new pinned binary. Checks run under host
Node 24.20.0/npm 11.19.0 and actual Windows Electron 44.10.2/Node 24.22.2.
The [machine-readable evidence](targeted-dependency-maintenance-evidence.json) records
the 18 root advisory entries behind the original 16 package findings, all 32 changed
lockfile package entries, before/after audit counts, installed phases and PDF hashes.
Updates to the matching Vitest family, Chai/Tinyrainbow and Vite's PostCSS/Nanoid,
Rolldown/OXC/native optional packages stay within those dependency closures. Ionic,
its generator, the linter, React, jsdom, application code and schemas are unchanged.
Only Windows x64 is tested; the optional platform bindings in the lockfile are not
cross-platform validation evidence.

| Fresh check / exact command                                                                                                                                                                                                                          | Result                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm install --package-lock-only --ignore-scripts --no-audit --no-fund`; `npm update undici --package-lock-only --ignore-scripts --no-audit --no-fund`                                                                                               | Targeted manifest floors/exact Electron pin resolved; no forced fix or override.                                                                                                                                                                                                                                                                 |
| `npm ci --ignore-scripts --no-audit --no-fund`; `node node_modules/electron/install.js`; `npm ls --all --json`                                                                                                                                       | Passed, including explicit download/installation of pinned 44.10.2. Existing checkouts' node_modules untouched.                                                                                                                                                                                                                                  |
| `npm audit --package-lock-only --json` before/after, then `npm audit --json` on installed graph                                                                                                                                                      | Baseline **13 moderate / 3 high**; final **11 moderate / 0 high**, exit 1 remains. `npm audit --omit=dev --json`: five moderate, exit 1.                                                                                                                                                                                                         |
| `npm test -- --maxWorkers=1 --testTimeout=30000`                                                                                                                                                                                                     | **2,508 tests / 114 files passed**, 339.48 seconds, Vitest 4.1.12. Run once; subsequent changes only affect smoke readiness/version checks and documentation.                                                                                                                                                                                    |
| `npm run typecheck`; `npx tsc -p tsconfig.electron.json --pretty false`; `npm run lint`                                                                                                                                                              | Passed; repeated after the smoke changes, not another financial-suite run.                                                                                                                                                                                                                                                                       |
| `npm run desktop:build`; `npm run rehearsal:build`; `node scripts/build-workstation.mjs`                                                                                                                                                             | Passed renderer, Electron, separate synthetic and normal workstation graphs with Vite 8.3.6/Rolldown 1.2.16.                                                                                                                                                                                                                                     |
| `node scripts/sqlite-smoke.mjs`; `node scripts/sqlite-recovery-smoke.mjs`                                                                                                                                                                            | Passed actual Windows Unicode/exact TEXT, transactions/rollback, migrations/reopen, WAL, backup/restore and unchanged-history guards. The two explicit expected-runtime pins are updated, not removed.                                                                                                                                           |
| `npm run shared-service:smoke`                                                                                                                                                                                                                       | Initial failure exposed its third old 44.7.0 assertion; updating that explicit expected pin yields **24 service checks and 13 bound TEXT round trips passed** on 44.10.2, with actual SQLite version 3.53.4 and no window/file database.                                                                                                         |
| `node scripts/desktop-run.mjs --smoke`                                                                                                                                                                                                               | Initial narrow-layout failure; diagnosed/fixed harness settling below. Final **two-process pass**: exact/manual precision, language/grams preferences, Ctrl+R, sandbox/origin/CSP/network/permission checks and restart.                                                                                                                         |
| Instrumented Vite renderer build, `write:false`                                                                                                                                                                                                      | **285 emitted module IDs**, none from the flagged minimatch/ts-morph/linter/Undici/Vitest paths. This validates renderer reachability, not every possible future integration.                                                                                                                                                                    |
| Vite `createServer` on fresh `127.0.0.1:0`                                                                                                                                                                                                           | HTML, transformed `/src/main.tsx` and `/@vite/client` return 200; server closes in `finally`. This is an isolated HTTP/transform check, not a full Electron development/HMR acceptance. Port 5174 belongs to the existing development process, which was preserved; `desktop:smoke:dev` was not run against or substituted with that old server. |
| jsdom 29.1.1 `JSDOM.fromURL` through installed Undici 7.30.2                                                                                                                                                                                         | Owned ephemeral loopback server serves gzip HTML; decoded Burmese title/text and Unicode digits match exactly; window/server close in `finally`. No external network or security exploit is attempted.                                                                                                                                           |
| `npm run rehearsal:package -- <ROOT>/candidate --synthetic-rehearsal`, fresh directory copy to `<ROOT>/installed`, then `npm run rehearsal:run -- <ROOT>/installed 572f99743ba5f2e1e20f35d87309a239c40c3f3710f1152c1c10bd6b90e8dfc7 <ROOT>/evidence` | **32 installed phases passed**, once on the upgraded runtime. Verified 276-file artifact before/after each phase; no timeout/runner-issued kill or installed phase retry.                                                                                                                                                                        |
| PDFium/Pillow A5 inspection                                                                                                                                                                                                                          | **18 PDFs / 41 nonblank A5 pages**, same page-count matrix as PR #54; 154 native PNG captures. Representative fresh Burmese sale and continuation-payment pages reviewed. Sale PDFs remain one page in both languages. Human/physical printing acceptance is not inferred.                                                                       |
| `npm run format:check`                                                                                                                                                                                                                               | **Failed on 441 unchanged baseline files**. Read-only comparisons prove every file matches baseline after CRLF-pair normalization and passes Prettier after that normalization. No unrelated files normalized; PR #30 untouched. Scoped formatting and working/staged whitespace pass separately.                                                |

`<ROOT>` is `%TEMP%/pos-dependency-maintenance-49d4Nh`. Exact logs, audit/registry
snapshots, renderer-module inventory, original failure geometry, manifest, installed copy
and native/PDF evidence remain there. The source for the temporary compatibility package
is clean commit `da912186fce092fd7b51ca230448fbe9a11c96b6`. Its 276-file manifest SHA-256 is
`572f99743ba5f2e1e20f35d87309a239c40c3f3710f1152c1c10bd6b90e8dfc7`;
the executable SHA-256 is `05e472fd3b2159c8965e7113cbea05ef3c1ca3419f779ea3af4e2da8e40f13be`.
This new temporary fixture is not a replacement operational release candidate.

### Harness compatibility correction and evidence limits

The initial desktop failure checked the form immediately after `innerWidth` changed to
375 while Ionic still allocated the desktop sidebar: page client width 90px and form
controls 24px wide. Diagnostic runs showed the settled layout has normal geometry.
This is a timing-sensitive smoke assumption exposed during the upgrade, not an isolated
proof of which dependency caused it. The helper now waits until the hydrated split
pane's visibility matches its own declared media query, then waits for paint. All original
focus, outline, overflow, hit-target and error-clearance assertions remain. No application
CSS, financial parsing, UI text or business behavior is changed, and no increased fixed
sleep or reduced assertion is used to obtain a pass. Diagnostic probes are not acceptance
passes; their failure logs remain retained.

The installed suite reuses the accepted synthetic driver: eight separate profiles;
the session walkthrough uses the session-enabled UI while older capability walkthroughs
retain per-attempt credentials. It covers authenticated routine sale/printing, Lock and
normal close/reopen, trade/pawn/book effects, report-only stocktaking, protected pending
restore/replay and numbering. Owner-session close/quit is normal-close evidence; legacy
`app.exit(0)` completions are not. Pickers and OS print completion are substituted, date
transitions and OS lock/suspend events are simulated, and recovery is same-account on
one computer. No exploit-proof, cross-account/replacement-machine or operational release
claim follows from these checks. Earlier reports, including PR #54's full run, remain historical.

## Preservation and rollout limits

Read-only before/after snapshots preserve both stashes and all **19 pre-existing worktrees**
(HEAD/status/staged and unstaged binary-diff hashes), allowing only the specifically
authorized master fast-forward. The seven unrelated Operations Desk edits and frozen
candidate worktrees remain unchanged. Existing development processes and real enrolled
profiles were not selected, reset or stopped. PR #30 remains draft at its prior head.

This PR changes the reviewed checkout's dependency graph only. Existing installed/frozen
copies and the already-running old development server remain on their original bytes.
After a future authorized merge, a fresh install/download and rebuild are needed; hashes
change, so any future operational candidate still needs its own verification and existing
activation safeguards. No update or activation of a real profile occurred here.

Human wording/IME/scanner/printer checks, actual Windows lock/suspend, replacement-machine
recovery, legal/privacy and other deployment gates remain pending. No new financial,
inventory-adjustment, ownership, migration or permission rule is introduced. Keep this
maintenance PR draft and unmerged; live activation and cutover remain unauthorized.
