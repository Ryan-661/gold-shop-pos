# Packaged first-run validation

Implementation review pending. Baseline is synchronized master `17300b986266515298cf1f239a16f8b16eb081e9` (merged PR #55); work is isolated on `review/packaged-first-run`. Preserved candidates and real enrolled profiles are not test targets. Live posting, real opening data, cutover and merge remain unauthorized.

## Development checks

Initial focused checks passed 19 tests. A TypeScript failure identified an incorrect setup import path; it was corrected before the normal workstation build. An installed prototype then passed setup/offline/enrollment/repeat-preservation checks. Its external driver initially treated `jewelrySales.enabled()` as a result object rather than a boolean, then raced React's Lock-related secret-clearing update; only the driver assertions/timing changed. Failed diagnostic processes were terminated and are **not** normal-exit evidence. The later prototype completed normal close/reopen without force termination. Final frozen-candidate results are recorded separately below.

The dedicated setup IPC is tested independently for foreign sender, subframe and foreign-origin rejection, pending-close protection and listener/handler cleanup. Read-only profile inspection, first/repeated enrollment, unchanged credentials/files, incomplete enrollment, Unicode bounds, malformed runtime inputs, concurrency and bilingual rendering/secret clearing have focused coverage. Existing session/IPC, credential transport, host security and asset tests are reused as affected regression coverage.

The first clean-source candidate (`8eaa0b9`) was a diagnostic attempt, not an accepted artifact: the driver opened an unenrolled synthetic namespace before setup, creating a posting-isolation event. Setup correctly rejected that nonempty history. The driver now starts enrollment with an untouched profile, matching the first-run procedure; the empty normal-profile unit control still passes. No profile was reset to recover that test. Failure cleanup now terminates the invocation-owned Windows child tree rather than only its command-shell parent. Those forced diagnostic exits are not close/reopen acceptance.

## Final checks and artifact

Pending final clean-source freeze and installed-kit run. No full financial suite or 32-phase consolidated rehearsal is claimed for this delivery-only change. The 2,508-test suite and installed financial/recovery/PDF results in the [maintenance report](targeted-dependency-maintenance.md) remain historical evidence for unchanged financial code.

## Remaining acceptance

A fresh Windows **application** profile under the current account is distinct from a fresh Windows **OS user**. Actual fresh-user/physical offline commissioning, human Burmese wording/keyboard/IME, actual OS lock/suspend, physical printer/scanner, replacement-machine recovery and deployment acceptance remain pending unless separately evidenced. This implementation does not enable financial posting or supersede any confirmed business or recovery requirements. The 11 moderate / zero high audit findings remain tracked; dependencies are unchanged here.
