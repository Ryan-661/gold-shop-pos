# First Workstation Release — packaging and same-machine rehearsal

Status: **implementation/rehearsal evidence only; release acceptance, live activation and cutover remain unperformed**. This is the single milestone described in the [runbook](../first-workstation-release.md). Opening-data decisions do not prevent synthetic packaging rehearsal. No separate documentation PR, dependency upgrade, production enrollment, historical pawn import or posting enablement is included.

## Draft PR candidate — exact committed source

The candidate submitted for independent review was built from **`efb18726efcb7473d7762c12fa6953c070dded54`**, tree `62421cd1b4e1dc9a6dcd3756a82e589a7f849b66`. This is the implementation commit in the same milestone branch. The later evidence commit adds only documentation/manifests; it does not change candidate application or packaging source. The earlier dirty-tree rehearsal below remains historical and is not substituted for this fresh execution.

A separate detached worktree of that exact commit was checked out with `core.autocrlf=false`; only the existing pinned dependency directory was shared through an ignored local junction. The tracked tree was clean before and after `npm run typecheck`, `npm run workstation:build` and `node scripts/package-workstation.mjs ABSOLUTE_FRESH_OUTPUT`. No rebuilding smoke command ran between that final build and installed rehearsal. The resulting manifest records the exact commit, empty source status and the SHA-256 of an empty source diff. All **284 recorded source files** were independently compared with `git show COMMIT:PATH`: both working-file bytes and recorded SHA-256 match their committed blobs byte-for-byte. The lockfile hash also matches that commit. Root build/configuration files came from the same clean commit. [Source provenance](../release-candidates/first-workstation/source-provenance.json).

The candidate's manifest is checked in **byte-for-byte**, with artifact-only Git attributes preventing Windows newline conversion:

- [Candidate SHA-256 manifest](../release-candidates/first-workstation/candidate-manifest.json)
- [Independent manifest digest](../release-candidates/first-workstation/candidate-manifest.sha256)
- [Sanitized validation summary](../release-candidates/first-workstation/validation-summary.json)

```text
ef70fcefbe8a42696dcf4bf4e68fceed979adef2616f4626af6ea19877b56ccd
```

The complete 242-file portable candidate was copied into a fresh versioned application directory. `workstation:rehearse`/`workstation:verify` used that installed directory and the same independent manifest digest. Those exact installed files passed: financial-posting-disabled UI; native Settings V4 restore into a fresh synthetic destination; preserved recovery lock, references, balances and linked reversal; Open restored profile relaunch; English/Burmese native Print to PDF (two A5 pages each, all four pages visually inspected); and normal close/cold restart using the original rehearsal root without an explicit restored-profile target. Final installed file verification still matched all 242 entries. No candidate file was edited or rebuilt during these checks.

Fresh clean-commit checks: `npm run typecheck`, `npm run lint`, `npm run workstation:build` passed; `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=json --outputFile=.../workstation-review-full-tests.json` passed **2,114 tests / 81 files**, zero failures. The earlier checkout correction/recovery smoke below is supporting historical evidence, not a new execution for this candidate. The synthetic V4 archive used here was the independently captured earlier fixture; new installed recovery/print/restart execution was performed against this candidate. Raw local UI, PDF and source-check evidence is retained in `pos-workstation-review-artifact-evidence` beneath the Windows temporary directory, outside Git.

Only the SHA-256 manifest, provenance and summarized outcomes are included with source/documentation in the PR. Credentials, enrolled profiles, protection keys, customer-bearing output, archive contents, TEST databases and executables are excluded. This remains **same-machine/same-account** recovery and **Print to PDF**, not replacement-machine, physical-printer or human acceptance. Opening-data decisions remain pending. Live posting remains disabled; activation and cutover remain unauthorized and unperformed.

## Implementation

- `workstation:build` builds the application and a separate distribution graph containing the normal main process, sandboxed preload and fixed recovery worker. Enrollment/smoke/fixture entry points are excluded. The runtime Myanmar font package is included for saved-document printing.
- `workstation:package` copies the pinned Electron 44.7.0 Windows x64 runtime and allowlisted built application/font trees into a fresh portable directory. It refuses an existing output, runtime mismatch or symbolic-link source. No owner profile, SQLite database or credentials are copied. It records SHA-256 for every distributed file, lockfile and source inputs, including untracked implementation files, plus baseline commit and dirty status. Dirty source is explicit; this is not a reviewed release freeze.
- `workstation:verify` requires an independently retained manifest digest and rejects missing, extra or changed files. It never rebuilds or repairs a candidate. Hashes establish identity, not authenticity, signing or acceptance.
- `workstation:rehearse` launches that installed executable using a marked temporary namespace and verifies files before/after the launched process. App-initiated restore relaunch creates another process; verify again after closing that process and after any later cold restart. Both the normal package and its rehearsal retain disabled financial posting. `--sales-lab` is not enabled for a packaged app, and combining it with the rehearsal flag is rejected.
- Packaged recovery dispatches only a fixed worker through the packaged entry point. Checkout Electron can execute a JavaScript entry directly; the packaged executable needs the fixed worker selector. Worker credentials still arrive once through private child-process IPC. Restore relaunch omits the checkout app argument and preserves the rehearsal namespace. No new renderer endpoint or financial authority is introduced.

Portable installation is a complete copy to a fresh versioned application directory, followed by verification of the original manifest digest. There is no signed installer, automatic updater, system registration or accepted distribution procedure. Application removal must leave profiles and protected backups intact. Future updates/downgrades require separately verified schema compatibility.

## Earlier checkout validation — historical, not package acceptance

Baseline HEAD: `c9aca11ee6a85d542423c3307cd23981eade2b90`, with the recorded local implementation changes. Host Node 24.20.0; native Electron 44.7.0 / Node 24.21.0 / SQLite 3.53.4.

- Focused `npm test -- electron/workstation.test.ts electron/workstation-package.test.ts electron/recovery/ipc.test.ts --maxWorkers=2 --testTimeout=30000`: **14 passed / 3 files**. Coverage includes namespace rejection, ordinary startup, fixed packaged worker/relaunch arguments, independent digest binding, changed/extra file rejection and no repair.
- `npm test -- --maxWorkers=2 --testTimeout=30000 --reporter=json --outputFile=C:/Users/R/AppData/Local/Temp/workstation-full-tests.json`: **2,114 passed / 81 files**, zero failed.
- `npm run typecheck`, `npm run lint`, `npm run workstation:build`: passed. The final candidate application build followed the rebuilding checkout smoke.
- `npm run corrections:smoke`: passed source/target/reopened and protected worker phases using only fresh synthetic fixtures. Source has 2 corrections/1 unresolved request; target/reopened have 3/0. Evidence: `pos-corrections-smoke-klCyDj`, beneath the Windows temporary directory. These checkout commands rebuild assets and are supporting evidence only.

The initial package attempt rejected the already-created empty output directory when the runtime copy used `errorOnExist`; copying each runtime entry into that exclusively reserved directory fixed the packaging tool. A fresh output was used; no existing installation was overwritten. The installed-artifact evidence below belongs only to the subsequent successful candidate.

## Earlier dirty-tree installed candidate — historical

Candidate directory: `C:\Users\R\AppData\Local\Temp\pos-workstation-candidate-17544e894a554f1ba9e1932ff028ea86`.

Installed copy: `C:\Users\R\Apps\GoldShopPOS-rehearsal-869bd1688e7d4c69a496a30b8beef0f2`.

Manifest SHA-256, retained outside the installation:

```text
305457969c9f2a54cabf53f63e2794817b98f9fab2e18e8af02b10b20f066cfa
```

All **242 distributed files** matched before installed launch, after restore/printing and after the final cold-restart rehearsal. No rebuild, fixture injection, replacement executable, remote debugging endpoint or edited package was used for installed acceptance checks. No claim is made that later source/document edits retroactively change this candidate or make it an accepted release; a future build must receive its own identity and tests.

The installed executable ran from its versioned directory, outside the checkout, with synthetic namespace `pos-workstation-rehearsal-BUqDi4` beneath the Windows temporary directory. Its ordinary packaged Pawn UI explicitly reported financial actions unavailable. No Vite server was required; physical network disconnection was not tested.

## Earlier same-machine V4 recovery and printing — historical

The synthetic V4 archive came from the checkout correction fixture above. Only its encrypted archive was supplied to the installed app, together with the separately captured fixture fingerprint and privately entered fixture credentials. No source Windows `Local State`, protection key, enrolled profile directory or SQLite file was copied into the candidate or restored destination.

Through the installed app's real Settings UI/native file and destination dialogs, the fixed packaged worker restored into a fresh directory inside the synthetic namespace. The summary retained `SALE-000001`, `PAWN-000001`, next counters 2/2, two pawn events, two linked corrections and one unresolved correction request. The recovery lock remained in force. This run did not complete that pending correction or assert new continuity-confirmation coverage.

**This is another folder on the same computer and Windows account. It is not replacement-machine recovery acceptance.** The source account and its machine-wide protection context remained available on this computer. Cutover still requires V4 recovery on a replacement physical machine without the source Windows profile/protection keys, using the independently retained fingerprint and both offline credentials.

The installed app's Open restored profile action relaunched into the correct synthetic destination. Authenticated Pawn detail showed the original event and linked 220,000 refund, historical 800,000 principal, restored 1,000,000 principal and 20,000 interest. No new TEST transaction was entered into an intended live profile; these are restored synthetic fixture records, distinct from the earlier lab's redeemed `PAWN-000001`.

The installed saved-ticket printing endpoint opened the native print dialog. Microsoft Print to PDF produced English and Burmese **two-page A5** tickets, with the packaged Myanmar font, page/reference headers and linked reversal history. All four rendered pages were visually inspected. This verifies the installed printing path and PDF output, **not physical-printer or native-speaker acceptance**. PDFs, rendered pages and masked UI snapshots are retained in `pos-workstation-artifact-evidence` beneath the temporary directory. A max-length fingerprint-input automation issue and an early print-dialog timing retry affected only the external test helper; no application input limits were changed.

A normal close followed by launching the same installed executable with only the original rehearsal-root argument (no explicit restored-profile target) selected the saved destination. Fresh owner inspection again showed the lock, original dates/reference, restored principal/interest and linked reversal. The final file verification matched the same manifest. No live profile was enrolled, restored over or used for printing.

## Remaining acceptance

- Review the implementation and freeze a reviewed candidate from a recorded source state; build/hash/test/install those exact files. Rebuilding produces a new candidate.
- Perform replacement-physical-machine V4 recovery without the source Windows profile or protection keys, plus pending/continuity reconciliation and restart evidence on that machine.
- Complete intended-workstation power/clock/account, human English/Burmese/IME and actual-printer acceptance in synthetic profiles.
- Obtain the owner's opening-data decision. Outstanding paper pawns stay out of new-loan entry: choose continued paper servicing or a separately supported/reviewed migration procedure. Neither option is silently selected here.
- Review distribution/update/support arrangements and supervised handover. Live activation and cutover require later explicit authorization and an approved operational boundary; neither is implemented or performed here.
