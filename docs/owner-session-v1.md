# Owner Sign-in & Session v1

Implementation for review; no live activation, opening-data entry, cutover or merge is authorized. [Validation](validation/owner-session-v1.md) separates fresh results from historical evidence. Stocktaking implementation is separate.

## CONFIRMED owner policy

The owner explicitly approved this complete policy in the implementation request in the Codex conversation. Use the existing enrolled owner and passphrase; sign in after app opening/restart or profile change. No new accounts, shared credentials, PINs, remembered restart login, credential reset or owner transfer.

An active session permits ordinary owner work. Permissions and every explicit transaction review, electronic-payment verification, ticket/customer check and daily rate confirmation remain required. Sign-in never checks attestations or enables posting. An unchanged rate may be explicitly reconfirmed without another passphrase; sign-in never automatically reconfirms it.

Lock after ten minutes without user activity, or eight hours after sign-in regardless of activity. Provide manual Lock. Windows screen lock and suspend lock the POS; OS unlock/resume does not unlock it. Durations are configuration-driven security policy with those approved defaults.

Hide protected views immediately on lock. Preserve supported drafts and encrypted pending identities for authenticated resumption, with review required again. Lock, expiry and denial never silently complete, cancel, replace or repeat a transaction. Existing uncertainty/recovery safeguards remain.

## Operation mapping

| Operation                                                                                                                        | Required authority                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Protected inspection, history, search, saved-document printing                                                                   | Active session; trusted authority revalidated per request                                                     |
| Inventory registration; ordinary sales, buybacks, exchanges; pawn creation, payments, extension and debt settlement; Daily Books | Active session plus all existing review, posting, date, payment, source and atomicity guards                  |
| Stocktaking start/scans/finalization, history, report printing and recovery                                                      | Active session; final trusted checks and explicit review on recovered uncommitted finalization                |
| Unchanged daily rate reconfirmation                                                                                              | Active session plus explicit current Asia/Yangon rate-date and exact-revision confirmation                    |
| Official rate publication/change                                                                                                 | Fresh passphrase bound to that request                                                                        |
| Refund/reversal commit, including identical historical replay                                                                    | Fresh passphrase, determined from trusted stored correction evidence; descriptive corrections use the session |
| Physical collateral return commit, including identical historical replay                                                         | Fresh passphrase, determined from trusted stored pawn evidence, plus original ticket/customer verification    |
| Backup export; enrolled-profile restore; restore continuity confirmation                                                         | Fresh passphrase; backup key and independent original-owner fingerprint remain separate                       |
| Posting designation/preparation, activation/reactivation, deactivation and verified cancellation                                 | Fresh passphrase plus existing candidate, artifact, profile, readiness and final posting guards               |
| Posting review/recovery inspection                                                                                               | Active session; inspection never activates anything                                                           |
| Other security-setting changes                                                                                                   | No new settings API; future approved changes require action-specific fresh confirmation                       |

Preparing a refund or physical-return proposal is routine planning, not permission to commit it. Recovery inspection is routine; completing a sensitive recovered action requires its own fresh confirmation. No approval carries across requests or restart.

An unenrolled replacement cannot sign in locally. Existing supervised restore bootstrap requires the archived owner's passphrase, separate backup passphrase and independently retained fingerprint. It creates a separate disabled, continuity-locked profile. Opening it requires sign-in; continuity confirmation never activates posting. No second owner is provisioned.

## Engineering implementation

`LocalOwnerAuthority` verifies the existing scrypt credential. It retains trusted verifier/identity evidence and an opaque in-memory session, never the typed passphrase. `OwnerSessions` lives in Electron main and binds authority to one profile/window. A private asynchronous request scope captures bounded own-data input and binds temporary reauthentication to its fixed IPC channel and captured action. There is no renderer token, browser credential storage or reusable approval endpoint. Fresh proof lasts at most 30 seconds and only within that request. Final validation reads use the scoped synchronous SQLite executor; existing identity, posting, rate/date, recovery and rollback guards remain.

Monotonic time enforces inactivity/absolute limits; existing UTC/clock-high-water checks remain independent. Only main-process input events from the focused, visible, non-minimized window renew inactivity. Status polling, rate refreshes and renderer heartbeats do not. Main navigation/reload, window close and profile detach invalidate sessions. No session/proof is serialized, migrated, backed up or remembered after restart.

Preload rejects older-generation responses. Page callbacks invalidate on lock/unmount and reset review/busy state without replacing pending identities. Locked content is hidden and inert; supported memory drafts remain mounted. This is application privacy, not memory erasure or protection against a compromised Windows account. Inventory reads, published rate/history reads and quote-review/protection IPC require the trusted main-process session as well as the desktop sign-in gate. Initial protected screens mount only after sign-in, then retain supported drafts while locked; read-only views refresh after authorization resumes. Coarse availability/readiness metadata and supervised fresh-profile restore bootstrap remain separate from protected data access. Browser-only preview remains an unsaved calculator without desktop authority.

Application-owned print documents close on session invalidation; authority is checked before handing a document to the OS. Already-spooled jobs, exported PDFs and paper cannot be recalled. Backup rechecks authority before artifact publication. Existing encrypted records, archive format, enrollment and applied migrations are unchanged.

The optional no-session path remains for existing isolated foundation harnesses and setup/restore workers. Normal desktop main always attaches the session boundary and trusted preload flag before domain IPC; renderer input cannot select the legacy path. Older harnesses do not establish the new session UX.

## Remaining acceptance and scope

This later policy supersedes active wording requiring a typed passphrase for every routine action, not historical test reports or trusted owner/state validation on retries. All financial CONFIRMED rules, OPEN legal/privacy/deployment decisions, PROVISIONAL defaults, [six approved stocktaking rules and handoff provenance](stocktaking-v1.md#confirmed-rules-and-approval-source) and frozen candidates remain unchanged.

Actual Windows screen-lock/suspend/resume, physical keyboard/Burmese IME, native-speaker wording and hardware printing remain human checks. Automated events/clocks are labelled simulated. Existing replacement-machine recovery limits remain. No credential recovery, staff delegation, automatic Windows login or live posting is added.

References: Electron [input events](https://www.electronjs.org/docs/latest/api/web-contents/) and [power-monitor events](https://www.electronjs.org/docs/latest/api/power-monitor/).
