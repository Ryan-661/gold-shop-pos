# Targeted dependency maintenance

Status: validation in progress; draft review required. No live activation/cutover.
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
| Vite 8.3.1, high, affected 8.3.0–8.3.2                             | Development server/editor-launch and file-serving issues; not a Vite server shipped with the offline application. Loopback binding does not prove immunity to browser/local attack paths. Upgrade within major/minor to **8.3.6**, raise declared floor; required PostCSS/Rolldown patch dependencies follow.                                                                                                                      |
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
two nested minimatch 10 copies. Audit suggests Ionic 8.8.19/typescript-eslint 8.36.0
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
Detailed results, failures and remaining limitations are recorded after completion.
