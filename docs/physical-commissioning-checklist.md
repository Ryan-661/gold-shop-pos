# Physical & Human Commissioning Checklist (Steps 1–4)

> **Scope & Safety Boundary — Synthetic Drills Only**
>
> - This printable checklist & evidence template covers **Steps 1–4 physical hardware, offline OS-user, human/peripheral, and replacement-machine recovery drills** using **synthetic test data only**.
> - **Never record** owner passphrases, backup passphrases, credential hashes/salts, or real customer PII in this document, screenshots, printer test captures, or terminal logs.
> - **Live financial posting remains disabled by default.** Passing Steps 1–4 establishes physical/human commissioning evidence only; it does **not** authorize real opening data entry, operational designation/activation, or shop cutover (see [Step 5 Out-of-Scope Governance Boundary](#5-findings-log-stop-conditions--step-5-boundary)).

---

## 0. Candidate & Workstation Identity

Pre-populated reference values below match the currently prepared durable kit on `master` (`13faf26c7f97796b7d3f538243079dd252487464`). If a newer candidate kit is frozen later, replace these values with that kit's clean manifest identity before starting Steps 1–4.

| Field                                                           | Reference Value (`13faf26`) / Fill-In Entry                                                                                                  |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Source commit (`master`)                                        | `13faf26c7f97796b7d3f538243079dd252487464`                                                                                                   |
| Kit format & policy                                             | `gold-shop-workstation-candidate-v2` (`owner-authorized-operational-v1`, `defaultPosting: disabled`)                                         |
| Bundled runtime                                                 | Electron `44.10.2`, Node `24.22.2`, Chromium `152.0.7977.169`, SQLite `3.53.4`                                                               |
| Prepared kit directory (non-`%TEMP%`)                           | `C:\Dev\Projects\gold-shop-pos-kits\GoldShopPOS-COMMISSIONING-13faf26`                                                                       |
| Independent manifest digest (`candidate-manifest.json` SHA-256) | `2f03b4d05fc13df9ecce7b88790c6d5e3953a64b6830b94d2ee5801efb5dc3dc`                                                                           |
| `GoldShopPOS.exe` (`246,294,016` bytes) SHA-256                 | `05e472fd3b2159c8965e7113cbea05ef3c1ca3419f779ea3af4e2da8e40f13be`                                                                           |
| Distributed file count                                          | `273` manifest-tracked payload files (`274` files on disk including `candidate-manifest.json`; `118` modules in `normal-entry-modules.json`) |
| Target laptop hostname & serial/asset ID                        | `_fill in_`                                                                                                                                  |
| Replacement machine hostname (for Step 4)                       | `_fill in_`                                                                                                                                  |
| Windows edition & build                                         | `_fill in_`                                                                                                                                  |
| Non-developer Windows account name                              | `_fill in_`                                                                                                                                  |
| Free disk space on target drive                                 | `_fill in_`                                                                                                                                  |
| `Asia/Yangon` date & time at start                              | `_fill in_`                                                                                                                                  |
| Operator & native-speaker reviewer name(s)                      | `_fill in_`                                                                                                                                  |

---

## 1. Step 1 — Target Laptop Health, Clock, Security Software & Real OS Lock/Suspend

Run on the **target shop laptop** before relying on it for offline POS checks. See [First Workstation Release](first-workstation-release.md) and [Owner Session v1](owner-session-v1.md).

| ID    | Check                                    | Method & Expected Outcome                                                                                                                                                                                                       | Status (`PASS` / `FAIL`) | Observed Notes / Evidence Ref |
| ----- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------- |
| `1.1` | Abrupt shutdown diagnosis                | Inspect Windows Event Viewer (`Kernel-Power` / reliability history), battery/AC adapter, thermal throttling, and storage SMART health. Underlying shutdown cause resolved; laptop stays stable across load & sleep cycles.      | `[ ]`                    |                               |
| `1.2` | Clock & timezone stability               | Confirm Windows clock accuracy and timezone (`UTC+06:30 Asia/Yangon`), reboot laptop cleanly, and confirm clock does not step backward (`LocalOwnerAuthority` blocks backward clock drift).                                     | `[ ]`                    |                               |
| `1.3` | SmartScreen / AV handling (unsigned kit) | Launch `OwnerSetup.cmd` and `GoldShopPOS.exe` under normal Windows Defender / SmartScreen settings. Document exact prompt behavior and explicit owner-approved allowance if needed—never disable OS security software globally. | `[ ]`                    |                               |
| `1.4` | Real `Win+L` OS lock invalidates session | Sign in to `GoldShopPOS.exe`, open a protected view, press `Win+L`, unlock Windows, and observe POS: active owner session is locked/invalidated and protected data requires fresh sign-in before display.                       | `[ ]`                    |                               |
| `1.5` | Real Sleep / Suspend & Resume            | Sign in again, put laptop into real Windows Sleep/Suspend (`> 10` seconds), wake laptop, and observe POS: session is invalidated (`sign_in_required` / lock trigger) and protected reads are denied until fresh sign-in.        | `[ ]`                    |                               |

---

## 2. Step 2 — Physically Offline Setup on Fresh Non-Developer Windows OS User (Synthetic Profile)

Execute on a **fresh non-developer Windows OS account** with **physically disconnected networking** (Wi-Fi switched off / Airplane mode and Ethernet cable unplugged). CDP browser offline emulation does **not** satisfy this section. See [Packaged First-Run](packaged-first-run.md).

| ID    | Check                                              | Method & Expected Outcome                                                                                                                                                                                                                                                                                                                     | Status (`PASS` / `FAIL`) | Observed Notes / Evidence Ref |
| ----- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------- |
| `2.1` | Kit copy & pre-run hash check                      | Copy all `273` files into a fresh non-`%TEMP%` application folder on the target account; verify `candidate-manifest.json` SHA-256 equals `2f03b4d05fc13df9ecce7b88790c6d5e3953a64b6830b94d2ee5801efb5dc3dc` (or current kit digest).                                                                                                          | `[ ]`                    |                               |
| `2.2` | Physical network disconnect                        | Physically disconnect Ethernet and turn off Wi-Fi/hotspot; confirm OS reports no internet/LAN connection before running setup or app.                                                                                                                                                                                                         | `[ ]`                    |                               |
| `2.3` | `OwnerSetup.cmd` enrollment (synthetic)            | Launch `OwnerSetup.cmd`. Confirm displayed Windows account matches this OS user, displayed application profile path (`%APPDATA%\gold-shop-pos-v1`) wraps legibly in both English and Burmese, check acknowledgement, and enroll a **synthetic** private passphrase (`>= 15` Unicode chars, `<= 1,024` UTF-8 bytes). Do not record passphrase. | `[ ]`                    |                               |
| `2.4` | Repeat setup preservation                          | Close setup and reopen `OwnerSetup.cmd` on the same profile. Confirm repeat enrollment is rejected/disabled and existing profile files remain untouched.                                                                                                                                                                                      | `[ ]`                    |                               |
| `2.5` | Normal app launch, mutual exclusion & session flow | Open `GoldShopPOS.exe` while `OwnerSetup.cmd` is closed: sign-in is required (no auto-login). Open `OwnerSetup.cmd` while POS runs: setup shows profile busy/excluded. Navigate routine views with zero extra passphrase prompts; click **Lock** to verify protected figures clear immediately. Confirm Settings shows `posting: disabled`.   | `[ ]`                    |                               |
| `2.6` | Normal close, restart & post-exit integrity        | Close `GoldShopPOS.exe` normally (no crash/error dialog), reopen `GoldShopPOS.exe` while still physically offline, confirm fresh sign-in is required, and re-verify unchanged `candidate-manifest.json` / `273`-file kit hashes after exit.                                                                                                   | `[ ]`                    |                               |

> **Profile hygiene before Step 5:** Step `2.3` enrolls a synthetic owner into `%APPDATA%\gold-shop-pos-v1` on this Windows account, and `OwnerSetup.cmd` intentionally refuses to replace or re-enroll an existing profile. Before any future separately authorized Step 5 operational cutover, either switch to a dedicated clean Windows account or remove/archive that synthetic rehearsal profile directory first.

---

## 3. Step 3 — Human Wording, Physical Myanmar IME, Barcode Scanner & Physical A5 Printer (Synthetic Data Only)

Perform interactive UI/IME checks in the synthetic profile from Step 2 (never enter real customer/shop data). Because packaged `GoldShopPOS.exe` ignores `--sales-lab` (`!app.isPackaged` in `electron/main.ts`) and, with `defaultPosting: disabled`, only writes Rates, Inventory, and Stocktaking—not new financial sales, buybacks, exchanges, or pawns—use the supported V8 restore flow for saved financial print samples: generate and export a rich synthetic V8 `.posbackup` (covering synthetic `SALE-…`, `BUY-…`, Gold Exchange, `PAWN-…`, Corrections, Daily Books close, and Stocktaking counts) from an isolated checkout `npm run sales:lab` profile on the source machine, log its pre-export totals/counters and public owner-verification fingerprint in Section `4.1`, and restore that synthetic archive into packaged `GoldShopPOS.exe` on the physically separate machine (Section `4.2`; restored synthetic archives preserve `purpose: synthetic` and `state: disabled`). Once authenticated, physically print all five saved A5 document types (`3.4.1`–`3.4.5`) directly from packaged `GoldShopPOS.exe` while `posting: disabled`. Print to PDF does **not** satisfy item `3.4`.

### 3.1 Native-Speaker English & Burmese UI Wording Review

Reviewer verifies clarity, gold-shop terminology accuracy, no English/Burmese mixed fragments, and readable text wrapping at desktop & narrow widths:

| Route / Surface                                                         | EN Clear (`[ ]`) | MY Clear (`[ ]`) | Observed Wording Notes / Proposed Text |
| ----------------------------------------------------------------------- | ---------------- | ---------------- | -------------------------------------- |
| Owner Setup window (`OwnerSetup.cmd`)                                   | `[ ]`            | `[ ]`            |                                        |
| Sign-in & Lock (`OwnerSession`) / Settings                              | `[ ]`            | `[ ]`            |                                        |
| Dashboard (`/dashboard`) & Readiness                                    | `[ ]`            | `[ ]`            |                                        |
| Gold Rates (`/rates`) & Price Preview (`/preview`)                      | `[ ]`            | `[ ]`            |                                        |
| Inventory List, New & Detail (`/inventory`)                             | `[ ]`            | `[ ]`            |                                        |
| Jewelry Checkout (`/checkout`) & Sale History (`/sale-history`)         | `[ ]`            | `[ ]`            |                                        |
| Customer Gold Buyback (`/buy-gold`) & Gold Exchange (`/exchange`)       | `[ ]`            | `[ ]`            |                                        |
| Pawn Desk (`/pawn`) & Owner Corrections (`/corrections`)                | `[ ]`            | `[ ]`            |                                        |
| Daily Books (`/daily-books`) & Physical Stocktaking (`/stocktaking`)    | `[ ]`            | `[ ]`            |                                        |
| Customers (`/customers`), Reports (`/reports`) & Payments (`/payments`) | `[ ]`            | `[ ]`            |                                        |

### 3.2 Physical Keyboard & Myanmar IME Input

| ID      | Check                                                                                                                                                                                            | Status (`PASS` / `FAIL`) | IME / Keyboard Model & Notes |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ | ---------------------------- |
| `3.2.1` | Burmese text entry (`customer`, `item`, `address`, `notes`, search fields) via physical keyboard/IME (`Pyidaungsu` / Windows Myanmar keyboard) shows zero dropped keystrokes or garbled Unicode. | `[ ]`                    |                              |
| `3.2.2` | Myanmar digits (`၀-၉`) and mixed Western/Myanmar digits in weights, rates, payments, and opening/closing cash keep exact input text and compute exact expected totals.                           | `[ ]`                    |                              |
| `3.2.3` | Passphrase fields under EN & MY keyboard layouts handle non-ASCII/long passphrases accurately and clear immediately on submit/Lock.                                                              | `[ ]`                    |                              |

### 3.3 Physical Barcode Scanner Checks

Scanner Make/Model & Interface (e.g., USB HID + Enter suffix): `_fill in_`

| ID      | Check                                   | Expected Behavior                                                                                                                                                                                                      | Status (`PASS` / `FAIL`) | Notes |
| ------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----- |
| `3.3.1` | Fast Checkout Lookup (`/checkout`)      | Scanning registered item `ITEM-…` barcode + Enter populates lookup and loads exact item cleanly without submitting sale or dropping customer/payment drafts.                                                           | `[ ]`                    |       |
| `3.3.2` | Stocktaking (`/stocktaking`) scan cases | Scanning expected `ITEM-…` marks found; duplicate `ITEM-…` scan records duplicate without inflating found count; unknown barcode & out-of-scope `PAWN-…` / `BUY-…` scan stay unidentified without modifying inventory. | `[ ]`                    |       |

### 3.4 Physical A5 Printer Checks (Both English & Burmese Physical Paper)

Print saved synthetic vouchers and reports (`3.4.1`–`3.4.5`) directly from the restored synthetic V8 profile in packaged `GoldShopPOS.exe` (`purpose: synthetic`, `state: disabled`).

Printer Model, Driver, Paper Size (`A5`), Tray/Margin Settings: `_fill in_`

| ID      | Saved Document Type                          | Physical EN (`[ ]`) | Physical MY (`[ ]`) | Key Verification Criteria (Paper Output)                                                                                                                             | Notes / Page Count |
| ------- | -------------------------------------------- | ------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `3.4.1` | Jewelry Sale voucher (`SALE-…`)              | `[ ]`               | `[ ]`               | Legible Myanmar fonts, A5 framing without clipped margins/totals, displays combined retail `အလျော့တွက်` only (never internal workshop cost split or supplier notes). |                    |
| `3.4.2` | Customer Gold Buyback voucher (`BUY-…`)      | `[ ]`               | `[ ]`               | Physical net weight, purity, `SHOP_BUY` rate, deductions, and payout allocation readable cleanly on A5.                                                              |                    |
| `3.4.3` | Gold Exchange statement (`SALE-…` + `BUY-…`) | `[ ]`               | `[ ]`               | Both legs, non-cash offset, net settlement, and linked references align cleanly on A5.                                                                               |                    |
| `3.4.4` | Pawn ticket (`PAWN-…`)                       | `[ ]`               | `[ ]`               | Initial & reversed/extended history legible; multi-page continuation headers/footers print cleanly without clipping.                                                 |                    |
| `3.4.5` | Stocktaking discrepancy report               | `[ ]`               | `[ ]`               | Draft/stale/finalized state badge, found/missing/duplicate/unknown totals, exact grams, and repeated headers across A5 page breaks are clear.                        |                    |

---

## 4. Step 4 — Physical Replacement-Machine V8 Protected Backup & Restore Drill (Synthetic Data Only)

Must run between **two physically separate machines** (never count a same-machine folder/account drill as replacement-machine acceptance). See [Protected Backup & Restore v1](protected-backup-restore-v1.md).

### 4.1 Source Machine Pre-Export Log (Synthetic Source Profile)

To exercise all V8 tables (`SALE-…`, `BUY-…`, Gold Exchange, `PAWN-…`, Corrections, Daily Books close, and Stocktaking counts) without activating operational posting, create and export the synthetic `.posbackup` from an isolated checkout `npm run sales:lab` profile on the source machine before transferring only the portable kit (`273` files) and `.posbackup` to the physically separate replacement machine.

| Field                                                         | Pre-Export Recorded Value (Independent of `.posbackup`) |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| Export `Asia/Yangon` timestamp                                | `_fill in_`                                             |
| Backup filename & byte size (`.posbackup`)                    | `_fill in_`                                             |
| `.posbackup` SHA-256                                          | `_fill in_`                                             |
| Separately recorded original owner-verification fingerprint   | `_fill in_` _(never copy solely from the archive)_      |
| Backup passphrase custody verified offline (yes/no)           | `[ ]` _(never write passphrase here)_                   |
| Last `SALE-…`, `PAWN-…`, `BUY-…` references & next counters   | `_fill in_`                                             |
| Latest Daily Book date/close & Stocktaking count/event totals | `_fill in_`                                             |

### 4.2 Replacement-Machine Verification Checklist

| ID    | Check                                             | Method & Expected Outcome                                                                                                                                                                                                                                                                                                                                                        | Status (`PASS` / `FAIL`) | Observed Notes |
| ----- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | -------------- |
| `4.1` | Clean transfer boundary                           | Copy **only** the verified portable kit (`273` files) and `.posbackup` to the physically separate replacement computer. Do **not** copy `%APPDATA%` SQLite files, Chromium storage, or Windows DPAPI keys. Re-verify kit manifest SHA-256 on the destination machine.                                                                                                            | `[ ]`                    |                |
| `4.2` | Unenrolled fresh-target restore                   | Launch `GoldShopPOS.exe` on the replacement machine without enrolling a fake replacement owner; click **Restore** directly on the **Owner Sign-In / Lock screen** (Settings is locked when unenrolled) using backup passphrase + source owner passphrase + independently recorded owner-verification fingerprint. Negative control: verify wrong/missing fingerprint is refused. | `[ ]`                    |                |
| `4.3` | Continuity lock stays active post-restore         | Confirm target opens with restored history, `defaultPosting: disabled`, and `recovery_control.locked = 1` blocking new writes and number issuance until continuity is reconciled.                                                                                                                                                                                                | `[ ]`                    |                |
| `4.4` | Authenticated reconciliation across all V8 tables | Authenticate inspection and match every restored record count, latest UTC timestamp, `SALE-`/`PAWN-`/`BUY-` counter, Exchange link, Correction, Daily Book close, and Stocktaking count/event against the independent source log (`4.1`); confirm continuity. Verify continuity confirmation still leaves `defaultPosting: disabled`.                                            | `[ ]`                    |                |
| `4.5` | Cold restart & archive format integrity           | Close POS cleanly (`exit 0`), relaunch `GoldShopPOS.exe`, confirm restored profile stays selected, fresh sign-in is required, history/counters match, and kit manifest SHA-256 remains unchanged.                                                                                                                                                                                | `[ ]`                    |                |

---

## 5. Findings Log, Stop Conditions & Step 5 Boundary

### 5.1 Commissioning Findings Log

| Finding ID | Step (`1–4`) | Severity (`Blocker` / `Major` / `Minor`) | Screen / Printout / Flow | Observed Behavior & Reproduction | Disposition / Retest Status |
| ---------- | ------------ | ---------------------------------------- | ------------------------ | -------------------------------- | --------------------------- |
| `F-01`     |              |                                          |                          |                                  |                             |
| `F-02`     |              |                                          |                          |                                  |                             |

### 5.2 Mandatory Stop Conditions

Stop commissioning immediately and resolve before proceeding if any of the following occurs:

- Unresolved abrupt shutdowns, battery/power instability, or backward clock jumps on the target laptop.
- Any `candidate-manifest.json` or `GoldShopPOS.exe` SHA-256 mismatch before or after testing.
- Any unexpected persistence of owner session across `Win+L`, Sleep/Resume, Lock button, or close/reopen.
- Any leakage of passphrases, credential hashes, internal workshop cost, or supplier notes in UI, logs, evidence, or physical A5 printouts.
- Any failed or incomplete replacement-machine V8 restore or discrepancy against Section `4.1` independent source totals.

### 5.3 Steps 1–4 Physical Commissioning Sign-Off (No Cutover Authority)

| Role                                    | Name | Steps Witnessed (`1–4`) | Date (`Asia/Yangon`) | Outcome (`ACCEPTED` / `BLOCKED`) |
| --------------------------------------- | ---- | ----------------------- | -------------------- | -------------------------------- |
| Technical Operator                      |      |                         |                      |                                  |
| Native-Speaker Burmese/English Reviewer |      |                         |                      |                                  |
| Shop Owner                              |      |                         |                      |                                  |

### 5.4 Step 5 Out-of-Scope Governance & Live Cutover Boundary

Completing Sections `1`–`4` records physical & human commissioning evidence on **synthetic** profiles only. Real operational cutover (Step 5) remains a separate, explicitly owner-authorized phase following [First Workstation Release](first-workstation-release.md#supervised-cutover-sequence--not-yet-executable) and [Operational Posting Boundary v1](operational-posting-boundary-v1.md):

1. Complete local legal/KYC review and owner sign-off on opening stock sheets, cutover-day opening cash, paper-pawn supporting register custodianship, and backup destination/cadence.
2. On a **fresh empty operational profile** (never reusing any synthetic/lab profile—if the target Windows account was used for Step 2, switch to a dedicated clean Windows account or remove/archive the synthetic `%APPDATA%\gold-shop-pos-v1` directory first because `OwnerSetup.cmd` refuses re-enrollment on an existing profile): enroll owner via `OwnerSetup.cmd` → designate profile `operational` while empty → register approved opening stock & confirm daily rates → complete owner-authenticated posting activation with the independently verified candidate digest → record Daily Books opening cash and take an immediate Day-0 protected backup.
