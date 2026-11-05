# Packaged first-run validation

Implementation review pending. Baseline is synchronized master `17300b986266515298cf1f239a16f8b16eb081e9` (merged PR #55); work is isolated on `review/packaged-first-run`. Preserved candidates and real enrolled profiles are not test targets. Live posting, real opening data, cutover and merge remain unauthorized.

## Development checks

Initial focused checks passed 19 tests. A TypeScript failure identified an incorrect setup import path; it was corrected before the normal workstation build. An installed prototype then passed setup/offline/enrollment/repeat-preservation checks. Its external driver initially treated `jewelrySales.enabled()` as a result object rather than a boolean, then raced React's Lock-related secret-clearing update; only the driver assertions/timing changed. Failed diagnostic processes were terminated and are **not** normal-exit evidence. The later prototype completed normal close/reopen without force termination. Final frozen-candidate results are recorded separately below.

The dedicated setup IPC is tested independently for foreign sender, subframe and foreign-origin rejection, pending-close protection and listener/handler cleanup. Read-only profile inspection, first/repeated enrollment, unchanged credentials/files, incomplete enrollment, Unicode bounds, malformed runtime inputs, concurrency and bilingual rendering/secret clearing have focused coverage. Existing session/IPC, credential transport, host security and asset tests are reused as affected regression coverage.

The first clean-source candidate (`8eaa0b9`) was a diagnostic attempt, not an accepted artifact: the driver opened an unenrolled synthetic namespace before setup, creating a posting-isolation event. Setup correctly rejected that nonempty history. The driver now starts enrollment with an untouched profile, matching the first-run procedure; the empty normal-profile unit control still passes. No profile was reset to recover that test. Failure cleanup now terminates the invocation-owned Windows child tree rather than only its command-shell parent. Those forced diagnostic exits are not close/reopen acceptance.

## Final checks and artifact

**Frozen source:** clean commit `729ba2edd9b277d1fd50f65684bfb4d147048ce7` (empty `git status`). `npm run workstation:build` then `node scripts/package-workstation.mjs <fresh absolute directory>` produced an unsigned portable Windows x64 rehearsal candidate of **267 files**, manifest SHA-256 `6fbd1459e6f66f6172c0a10e112db1cbb80b131ac6a2e4b18a31103921dddd24` (retained independently of the kit). `node scripts/verify-workstation.mjs <candidate> <digest>` verified all 267 files unchanged. **Bundled runtime:** Electron 44.10.2, Node 24.22.2, Chromium 152.0.7977.169, SQLite 3.53.4.

Selected installed artifact hashes (SHA-256):

| File                                  | SHA-256                                                            |
| ------------------------------------- | ------------------------------------------------------------------ |
| `GoldShopPOS.exe` (246,294,016 bytes) | `05e472fd3b2159c8965e7113cbea05ef3c1ca3419f779ea3af4e2da8e40f13be` |
| `OwnerSetup.cmd`                      | `71e3b64dbf3a9b7b8d632bfc23f576882c8f43e45b69dcdd7cde355c2682b13d` |
| `FIRST-RUN.txt`                       | `baccc8a23c6c416e97acae5bdb212efbf41cb910a8a6e846c06e68d11be060d3` |
| `candidate-manifest.json`             | `6fbd1459e6f66f6172c0a10e112db1cbb80b131ac6a2e4b18a31103921dddd24` |

**Installed-kit run** (`node scripts/first-run-smoke.mjs <candidate> <digest> <fresh evidence directory>`): **passed**. The driver copied the verified kit into a path containing spaces, re-verified it, and used a fresh isolated application profile under Windows account `R`, CDP offline/cache-disabled rendering and a System32-only child `PATH`. A transient synthetic passphrase was generated inside the external driver only; it never appeared in arguments, logs, manifests or the retained evidence. Ordered results:

1. `bundled_runtime` — versions above, no Node/npm/Vite/network dependency.
2. `offline_setup` — `OwnerSetup.cmd` opened the dedicated setup window showing the Windows account and intended profile path before accepting input.
3. `setup_excludes_normal_app` — the normal app could not open the profile while setup held it.
4. `first_enrollment` — one owner enrolled.
5. `repeat_preservation` — a second enrollment was rejected; all 11 profile files were byte-identical afterward.
6. `normal_signin_routine_lock` — the normal app opened the same profile, required sign-in (no automatic login), routine session use needed zero further credential prompts, Lock cleared the session and posting remained **disabled**.
7. `normal_excludes_setup` — setup could not open the profile while the normal app held it.
8. `normal_restart` — normal close exited `0`; reopening required fresh sign-in.

Bilingual setup screenshots (English/Burmese, desktop and narrow) and a signed-in normal-app screenshot were inspected: the full profile path wraps without clipping and labels are readable. Evidence remains local in `%TEMP%\pos-packaged-first-run-VOdJ3K\installed-729ba2e` (synthetic only; not committed).

**Targeted checks at the frozen commit:** `npx vitest run electron/ownerSetup electron/rates/ownerSetupProtocol.test.ts electron/rates/runtime.test.ts src/ownerSetup electron/ownerSessionIpc.test.ts electron/security.test.ts electron/assets.test.ts` → **89 passed in 8 files**; `npm run typecheck`, `npx tsc -p tsconfig.electron.json --pretty false` and `npm run lint` → **passed**. Scoped Prettier and `git diff --check` passed; repository-wide `npm run format:check` still fails only on **440 unchanged CRLF-only baseline files** (proved by in-memory LF comparison against `HEAD`; none normalized). 155 local documentation links resolved.

No full financial suite or 32-phase consolidated rehearsal is claimed for this delivery-only change. The 2,508-test suite and installed financial/recovery/PDF results in the [maintenance report](targeted-dependency-maintenance.md) remain historical evidence for unchanged financial code.

## Remaining acceptance

A fresh Windows **application** profile under the current account is distinct from a fresh Windows **OS user**. Actual fresh-user/physical offline commissioning, human Burmese wording/keyboard/IME, actual OS lock/suspend, physical printer/scanner, replacement-machine recovery and deployment acceptance remain pending unless separately evidenced. This implementation does not enable financial posting or supersede any confirmed business or recovery requirements. The 11 moderate / zero high audit findings remain tracked; dependencies are unchanged here.
