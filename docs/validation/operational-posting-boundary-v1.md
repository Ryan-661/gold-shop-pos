# Operational posting boundary v1 — validation

Status: **implementation validation in progress; technical review, real activation and cutover remain pending**. Baseline: `45c491ce012e50cf7a0cedde00f1fcb007a39527`. The owner explicitly approved both policies for implementation only after the design review. No real profile or opening data is used.

## Scope and evidence boundaries

The shared owner/SQLite guard covers operational sale, pawn, Daily Books and correction preparation/commits, including direct store and fixed IPC calls. Separate verified abandonment remains available while paused under owner/clock/recovery checks. Rates and stock retain their existing preparation permissions. Default and synthetic contexts confer no operational authority.

The owner supplies the independent expected manifest hash in authenticated review. Activation binds it, the verified source, exact profile context and acceptance references to protected local state and immutable audit/retry evidence. Full content checkpoints detect persistent changes after startup; they do not claim continuous monitoring between reads/commit or protection against a compromised Windows account.

V5 carries posting state, history and encrypted requests, excludes the local grant, and restores into a new disabled instance with continuity locked. Continuity alone never activates. Nonempty unclassified V1–V4 restores remain ineligible after reconciliation. Source archives and applied migrations 1–7 remain unchanged.

## Development checks

Initial development evidence: 111/113 broader storage tests passed; two tests still assumed the old catalog. Their V2 fixture now omits posting tables/summary and the schema-head assertion expects appended migration 8. A later focused run passed **76/76**, including the new boundary, IPC, artifact, bilingual UI and updated books/correction cases. These are development snapshots; final complete-source checks and any candidate/native evidence will be recorded below before PR delivery.

The first new V5 round trip failed because the existing object-only summary comparator could not compare an exposed pending-ID array. Recovery summaries now expose a bounded pending count; encrypted request identities remain in the verified database. The targeted V5 case passed afterward, followed by the 76-test focused run.

## Complete-source checks before candidate freeze

On 2026-10-28 (client date), the complete suite passed **2,178/2,178** using `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=json --outputFile=PRIVATE_TEMP_REPORT`. Typecheck (`npm run typecheck` and `npx tsc -p tsconfig.electron.json --pretty false`), lint, application/Electron build (`npm run desktop:build`), scoped Prettier and `git diff --check` passed. The first full run was 2,177/2,178: the legacy V1 fixture also needed to omit posting metadata when modelling its original schema; both legacy recovery cases passed after correction. These fixture corrections retain strict archive validation.

The seven-phase native development rehearsal passed: default denial, fixed IPC and actual bilingual Settings review/activation, fresh authentication, synthetic pawn/print, cold active restart, protected V5 worker restore, continuity without automatic activation, separate target activation/restart, pause/historical retry, cold disabled restart and synthetic isolation. This preliminary run used a tiny synthetic V2 artifact stub, **not a release candidate**. Its screenshots sampled 375/768/1280 widths and Tab/Shift+Tab; it does not represent Ryan's personal acceptance. A duplicate fixture enrollment-marker write initially stopped startup; it was removed from the harness (the fixture already writes it).

Final review added explicit startup rejection of an active operational profile copied into either a lab or rehearsal namespace. Supported restore disables before opening. All 28 posting-store regressions passed afterward; a final complete-source run is in progress before delivery. No applied migration 1-7, financial formula, balance computation or business authorization rule was changed; this capability adds an eligibility guard.

## Final source and candidate

The initial clean-source candidate at `0b41ab4b112c4c03418cdc056920c547db23c8b3` failed operational native verification before activation: Electron's patched filesystem exposed `resources/default_app.asar` as a virtual directory, whereas the independent Node packager correctly hashes it as a file. A separate native probe confirmed the discrepancy. The verifier now uses Electron's `original-fs` for raw installed bytes (ordinary Node uses its normal filesystem), retaining all inventory/hash checks. The initial candidate is rejected, preserved privately and superseded; no hashes/files are edited in place. A new clean source commit and candidate follow below. Any new candidate receives a new V2 manifest and SHA-256 digest; the verified `45c491c` candidate/ZIP/install remain historical and unchanged. Checkout commands that rebuild are supporting evidence, never installed-artifact acceptance. The native operational harness is excluded from the packaged graph and uses only temporary synthetic profiles and simulated readiness references. Actual artifact and installed-executable checks will be appended in an evidence-only commit within the same implementation PR.

## Remaining deployment gates

Ryan's personal wording and keyboard/IME acceptance, replacement-physical-machine recovery, physical-printer acceptance, actual opening data/responsibilities, and owner-authorized live activation/cutover remain pending. No automated IME typing is repeated. Test/simulation evidence does not pass those gates. Real shop stock collection remains on hold with empty sheets and unknown assignments until shop information is available.
