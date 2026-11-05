# Consolidated synthetic Windows release rehearsal

Status: implementation and rehearsal in progress; review pending. Baseline master
`06376546f393cfc001333d62756b8bac9757e31d`. No merge, live activation or cutover is authorized.

## Candidate boundary

This milestone builds a **separate synthetic-only portable Windows executable**.
It contains fixed test walkthroughs and public synthetic fixtures, not a normal
operational entry. Its visible title, executable name, package name and manifest
identify it as synthetic. The operational verifier rejects its manifest. Normal
packaged `--sales-lab` rejection and posting defaults remain unchanged.

`npm run rehearsal:build` builds the production renderer and the separate fixed
test graph. `npm run rehearsal:package -- ABSOLUTE_FRESH_DIRECTORY --synthetic-rehearsal`
packages it without overwriting a directory. Copy that directory to a new installation,
then run `npm run rehearsal:run -- ABSOLUTE_INSTALLED_DIRECTORY INDEPENDENT_MANIFEST_SHA256`.
The runner checks the exact installed bytes before/after every process. It retains
profiles and evidence instead of deleting them. No real enrollment/profile is selected.

The fixed entry requires a marked, direct temporary directory and rejects unexpected
arguments and nested links before importing a walkthrough. The protected worker remains
a separate fixed IPC entry. Test credentials, seeding, injected clocks and OS events are
test fixtures, not operational authority. User-entered business attestations are exercised
explicitly; signing in does not supply them.

## Evidence scope

One frozen package consolidates eight existing native walkthroughs: sale/lookup,
owner sessions, stocktaking, exchange, buyback, pawn, Daily Books and Operations Desk.
Each uses its own synthetic profile; this is **not a single shared-profile trading day**.
The session walkthrough uses the production session-enabled UI; older capability
walkthroughs also exercise the retained per-attempt credential integration. Those
older paths must not be described as session-enabled UI acceptance.

Native Windows SQLite, DPAPI, protected archives/worker and Chromium A5 PDF generation
are real. Native file-picker choices and OS print completion are substituted where the
existing walkthrough injects them. Some business records are seeded through trusted
test fixtures. Tests that inject future dates do not establish clock provenance. Results
below must identify these distinctions and actual completed phases.

## Remaining acceptance

Human Burmese wording, physical keyboard/IME/scanner comfort, physical printing,
actual Windows screen-lock/suspend and replacement-machine recovery remain pending.
Earlier different-account recovery is historical same-computer evidence, not a fresh
cross-account result here. This package cannot establish readiness for live deployment,
an operational activation path, installation/signing/updater guarantees or cutover.
Counting remains report-only and grants no stock-adjustment authority.

Fresh commands, candidate provenance, outcomes, failures and visual review will be
recorded here after execution. Earlier reports remain historical and are not rewritten
as fresh passes.
