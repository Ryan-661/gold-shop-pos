# Refreshed operational-posting candidate — synthetic rehearsal

Recorded 2026-10-29. The validation below was performed by the author after the source merge. This evidence-only commit publishes that saved report and the exact frozen manifest for independent review. It adds no application changes and is not the source used to build the candidate. The exact build source remains `6c299e1bcd4184ca0b27de6c493a6533039fbf1e`; no rebuild, activation or cutover was performed to publish this evidence. No separate documentation PR is opened.

PR [#45](https://github.com/Ryan-661/gold-shop-pos/pull/45) was merged with an expected-head guard at accepted `1ebcae7b872b371eccdff481ded6a94e81415bda`. Merge/master commit `6c299e1bcd4184ca0b27de6c493a6533039fbf1e` has the identical tree `7129fc5ec1b38d36337dc6b8fa97b70b92dfd126`.

## Frozen candidate and independent hashes

| Record                     | Value                                                              |
| -------------------------- | ------------------------------------------------------------------ |
| Exact build source         | `6c299e1bcd4184ca0b27de6c493a6533039fbf1e`                         |
| Version / pinned Electron  | `0.1.0` / `44.7.0`                                                 |
| Platform                   | `win32-x64`                                                        |
| Manifest SHA-256           | `0e4b68d01fed5374e8226c98cadd2f7ac690c4371b25062c4572cf1323a52b17` |
| Software ZIP SHA-256       | `63489d8df9c1079a0ab778fec1908f31916e722fe9b3cbbdb92ac120c6d50938` |
| Lockfile SHA-256           | `2249eb6c4d2e22a65a305bfcb25385d69ef073701a22afecba0fba12c35bb74e` |
| Recorded application files | 242, plus the separately hashed manifest                           |
| Recorded source hashes     | All 300 match Git blobs at the exact source commit                 |

ZIP: `C:/Users/R/Desktop/GoldShopPOS-SYNTHETIC-6c299e1-89594ca3.zip`.
Installed directory: `C:/Users/R/Apps/GoldShopPOS-SYNTHETIC-6c299e1-89594ca3`.
Clean detached source: `C:/Dev/Projects/gold-shop-pos-candidate-6c299e1-89594ca3`.

The candidate was built and packaged once from that clean checkout, then frozen before installed testing. No rebuild or alteration followed. Final checks recomputed the manifest and all 242 application hashes in both candidate and installed directories, and the ZIP hash. ZIP membership is exactly those 242 files plus the same manifest; every member was verified. The software ZIP contains no test profiles, databases, protected archives, customer records or credentials. The adjacent manifest is copied byte-for-byte; `candidate-manifest.sha256`, `candidate-zip.sha256` and `source-provenance.json` retain independent expectations outside the installation. This evidence does not approve live activation.

## Fresh source validation

| Check                                              | Result                                       |
| -------------------------------------------------- | -------------------------------------------- |
| Full suite                                         | 2,186 passed, 0 failed, across 86 test files |
| `npm run typecheck`                                | Passed                                       |
| `npx tsc -p tsconfig.electron.json --pretty false` | Passed                                       |
| `npm run lint`                                     | Passed                                       |
| Scoped Prettier and diff whitespace checks         | Passed                                       |
| `npm run desktop:build`                            | Passed, before candidate freeze              |
| `npm run workstation:build`                        | Passed, before candidate freeze              |
| `npm run workstation:package -- <new-candidate>`   | Passed; manifest above                       |

The desktop/source checks build checkout assets; installed acceptance below used the frozen packaged executable. Seven fresh native operational phases passed with real owner authentication, IPC, atomic transactions and artifact verification: default-denial/activation, cold restart, V5 restore/target activation, target restart, pause, paused restart and rehearsal isolation. These phases use an unbundled checkout harness with temporary synthetic operational fixtures and simulated readiness references. They support the backend checks; they are distinct from the installed synthetic UI checks. Across 37 complete content checks, verification took approximately 418–511 ms (mean 448 ms). Verification occurs at the documented startup/write checkpoints; it is not continuous file monitoring.

## Actual installed executable

The exact installed executable ran only inside a newly marked temporary synthetic rehearsal root. It used fixed production IPC and the packaged recovery worker. Private setup tools stayed outside the source and software bundle. No real opening data or real operational profile was used.

- **Legacy V4 history:** the packaged worker restored the retained synthetic archive into a fresh protection context. The target stayed synthetic, disabled and continuity-locked. English and Burmese displayed the payment reversal with current principal 1,000,000 MMK, historical principal 800,000 and refund 220,000; the full-settlement reversal displayed current principal 1,000,000, historical principal **0** and refund 1,020,000. Both original-event and reversal links reached the retained evidence. A cold process restart preserved selection, known zero and links and required fresh owner authentication. New pawn posting remained disabled.
- **Pending activation review, initial recovery and cold restart:** a private unbundled synthetic fixture prepared a newer candidate review and deliberately discarded the prepare reply. A V5 protected archive retained that unresolved request and older accepted-candidate metadata. The actual packaged worker restored it into a fresh synthetic, disabled, continuity-locked target with no local activation grant. Before authenticated inspection, Commit was absent and recovery required a fresh credential. Through the actual installed recovery IPC, both languages displayed all **11 captured fields**, including the new manifest/source and all five simulated readiness references, read-only and separate from the earlier accepted candidate. The captured heading received focus. Final authorization still required a new credential; confirmation started unchecked. A cold process restart repeated the discovery, authenticated inspection and bilingual comparison, preserving the same request/review and resetting confirmation. This is retained-request and discarded-reply fixture coverage, not a fresh installed prepare/transport-fault injection or successful installed activation.
- **Rejected synthetic activation:** one fresh synthetic authorization/confirmation attempt against that restored source request returned `posting_stale`. Read-only structural snapshots before the attempt and after the final restart matched: posting control remained synthetic/disabled, all four posting events and the unresolved request were retained, local grants stayed absent, the recovery lock remained set and inventory/sale/pawn/book/correction row counts remained zero. This compares posting evidence and financial counts, not whole database bytes; owner-authentication throttling can legitimately update its own state.
- **Printing:** four saved-ticket actions through the installed application's actual native print path produced Microsoft Print to PDF output: both contracts in both languages. All four PDFs contain two A5 pages (419.52 × 595.32 pt per page). Their eight rendered pages were visually inspected by the agent for references, current/historical principal, refunds, history, Burmese glyphs and clipping. The driver output has no extractable text, so a text assertion is not claimed. PDF hashes and dimensions are in `validation-summary.json`; the synthetic PDFs remain outside this software/evidence package.

The V4/V5 restore work used the current physical PC and Windows account. Source protection keys/profile files were not copied. Private fixture publication/selection is not a fresh restore-dialog UI walkthrough and does not satisfy replacement-machine recovery. All readiness references used in tests are explicitly simulated and identify the actual gates as pending.

Private automation needed two corrections: the print helper now waits for native controls and finds the Save dialog by the exact installed process, including its hidden ticket-window owner; the SQLite comparison normalizes row-object prototypes before comparing values. All four PDF jobs ultimately completed. The activation attempt was not repeated to fix the comparison helper. Neither correction changed application source or the frozen files.

## Preserved state and outstanding acceptance

Final integrity checks also passed for the preserved `8f085a4` posting candidate and `45c491c` summary candidate, their installed copies, manifests and ZIPs. All 12 original uncommitted note files still match their separately retained backup byte-for-byte. The original working checkout remains at `45c491c` with those notes untouched; it was not reset, stashed or synchronized. The new detached build checkout remains clean at `6c299e1`.

Replacement physical-machine/account recovery, Ryan's personal wording and keyboard/IME acceptance, physical printer/A5 acceptance, actual opening records and assigned stock counter/register custodian/checker remain pending. Stock sheets remain empty; unknown information is not represented as zero. Final opening cash must be counted at the eventual cutover. Continued paper servicing and the approved generic Daily Books cash-in/out procedure remain the agreed approach; no historical paper pawn was recreated as a new loan.

Live posting remains disabled for the installed rehearsal. Real activation and cutover remain unauthorized. Temporary native operational fixtures exercised activation only with synthetic data and simulated gates; that is not approval of any real workstation.

## Local evidence

[Validation summary](../release-candidates/refreshed-posting-6c299e1/validation-summary.json) records the sanitized results, PDF hashes and final integrity checks. The [byte-for-byte manifest](../release-candidates/refreshed-posting-6c299e1/candidate-manifest.json), [manifest digest](../release-candidates/refreshed-posting-6c299e1/candidate-manifest.sha256), [ZIP digest](../release-candidates/refreshed-posting-6c299e1/candidate-zip.sha256) and [source provenance](../release-candidates/refreshed-posting-6c299e1/source-provenance.json) are committed together with this report. Raw logs, UI Automation snapshots, screenshots, synthetic PDFs and private fixture tools are retained separately at `C:/Users/R/AppData/Local/Temp/pos-postmerge-evidence-6c299e1-89594ca3`; native phase evidence is at `C:/Users/R/AppData/Local/Temp/pos-posting-smoke-MbDoVn`. Profiles, protected archives and fixture credentials are excluded from this report folder and software ZIP.

For this evidence publication only, both candidate and installed copies were verified again against the independently retained manifest digest: all 242 files remained unchanged. The ZIP and all three manifest copies (evidence, candidate and installed) retained the SHA-256 values above. Application tests were not rerun for the publication; their results above are the saved refreshed-rehearsal results.
