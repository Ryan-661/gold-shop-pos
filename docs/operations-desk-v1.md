# Operations Desk v1 — Morning Readiness, Customer History & Reconciled Reports

Current authorization is governed by the later owner-approved [Owner Sign-in & Session v1 mapping](owner-session-v1.md): routine actions use a trusted main-process session; listed sensitive actions require fresh request-bound passphrase confirmation. Earlier routine per-attempt passphrase-entry descriptions below are superseded; all final authority/state checks and historical validation evidence remain.

Status: implemented on `review/operations-desk-v1` for technical review and synthetic/lab validation; human wording, IME, and real deployment acceptance remain pending. Live financial posting remains disabled by default unless activated through the separate operational posting boundary. [Shop rules](shop-rules.md) remain authoritative; [business rules](business-rules.md), [open questions](open-questions.md), and [security](security.md) govern calculation and privacy boundaries; [validation](validation/operations-desk-v1.md) records exact fresh checks and limitations.

## Scope and confirmed rules relied upon

Operations Desk v1 replaces the disconnected static placeholders on `/dashboard`, `/customers`, `/customers/:id`, `/reports`, and `/payments` with a read-only cross-store operational projection built strictly on already-confirmed shop rules:

- **Independent commercial rates and Asia/Yangon rate day (`shop-rules.md` #4):** Morning readiness checks today's `Asia/Yangon` business date across the four active commercial slots (`15-pae` and `16-pae` × `SHOP_BUY` and `SHOP_SELL`) without auto-deriving `15-pae` from `16-pae` or mutating historical snapshots.
- **Exact weights and physical net gold integrity (`shop-rules.md` #1, #7, #8, #24):** All physical weights aggregate exact `ExactRational` grams converted to traditional `Kyattha / Pae / Yway` (preserving exact fractional `Yway` remainders and respecting the shared `showPhysicalGrams` preference). Items whose physical net gold weight (`netGold`) was not recorded are counted explicitly (`unknownNetGoldCount`) and never substituted with gross weight (`gross`) or inflated by workshop making (`makingYway`) or shop profit (`profitYway`) equivalents.
- **Strict ownership separation (`shop-rules.md` #19, #20):** Sellable shop-owned inventory (`ownership: "shop"`) and held customer pawn collateral (`ownership: "customer"`) are projected as separate pools. Combined on-site physical gold is labeled explicitly for safe/physical security inspection only and never presented as sellable shop stock. Collateral remains counted as held while a contract is `active`, `overdue`, or `paid_awaiting_return`, leaving custody only after owner-confirmed physical return (`redeemed`).
- **Exact integer MMK accounting and principal/interest separation (`shop-rules.md` #9–#16, #26, Daily Books v1, Narrow Owner Corrections v1):** Sales totals use saved final payable MMK and applied cash (excluding cash tender surplus/change), deduct linked all-cash sale refunds separately without deleting original `SALE-…` records, and never claim net profit or invent unknown costs. Pawn principal movements (loan payouts, principal repayments, principal refunds) stay strictly separated from pawn interest received and refunded. Daily Books reconciliation displays `Unknown (opening cash not recorded)` (`null`) rather than `0 MMK` when opening cash has not been entered for the selected business date, and flags saved closes that became stale after subsequent transactions or cash movements.
- **Descriptive correction linking without rewriting history (`shop-rules.md` Narrow Owner Corrections v1):** Customer search and customer detail apply append-only descriptive annotations (`customer_name`, `customer_address`, `customer_phone`, `item_title`, `collateral_description`) to locate effective records while retaining and displaying original voucher/ticket fields alongside correction provenance.
- **Customer Gold Buyback and Gold Exchange history (`shop-rules.md` #27, #28):** Completed standalone customer gold buybacks (`BUY-######`) and atomic gold exchanges (opaque `exchangeId` linking the `BUY-######` buyback leg and `SALE-######` sale leg, with no separate exchange number sequence) are indexed into `/customers` (`buybackCount`, `buybackTotalMmk`) and `/customers/:id` (`data-customer-buybacks` and exchange-annotated `data-customer-sales`), enforcing `cashMmk + mmqrMmk + bankMmk + exchangeOffsetMmk === finalMmk` via `captureBuybackCommand` and preserving exact `ExactRational` physical net-gold weights without merging `used_holding` into sellable retail stock.

No `OPEN`, `TBD`, or `PROVISIONAL` financial rule (such as workshop metal ledger settlement, staff role delegation, expense categories, or pawn forfeiture) is invented or enabled.

## Privacy, authorization, and recovery-lock boundaries

1. **Unauthenticated morning readiness (`pos-operations:readiness`):**
   - Safe for initial `/dashboard` load without an owner passphrase.
   - Exposes only non-sensitive operational readiness: `Asia/Yangon` business date, owner enrollment status, system-clock high-water block state, operational posting mode/status, recovery continuity lock status, the four public counter rate slots (`15-pae` / `16-pae` × `SHOP_BUY` / `SHOP_SELL`), and aggregate available shop-owned stock count and known physical net gold weight.
   - Never decrypts or returns customer names, phones, addresses, voucher/contract details, sales revenue, pawn principal/interest totals, or cash drawer balances.
2. **Per-action owner passphrase inspection (`pos-operations:inspect`):**
   - Protected dashboard metrics, `/customers`, `/customers/:id`, `/reports`, and `/payments` require a fresh owner passphrase on every inspection (`LocalOwnerOperation`: `"read_operations_desk"`).
   - Passphrases are cleared from React input state immediately on submit and never persisted in renderer memory, `localStorage`, URLs, logs, or session tokens. Navigating between `/customers` and `/customers/:id` or between `/reports` and `/payments`, or clicking **Lock protected figures**, immediately clears unlocked figures from the view.
   - **Privacy correction from merged `e02c846` (review pending):** Lock hides protected figures and clears passphrase/error/loading state immediately, including during the first inspection or a refresh. A shared view-scoped request generation invalidates pending success, denial, exception and completion handlers on Lock, route/customer/mode changes and unmount. Navigation clears protected state before the next view paints; each newly opened view requires fresh owner authorization. An old completion cannot release a newer request's busy guard. This discards stale renderer results; it does not cancel a main-process inspection or change trusted authorization.
   - Guarded by `isLocalMainFrameSender` in Electron IPC before reading payloads and by `posting.canRead(tx)` plus `owner.run("read_operations_desk", ..., () => false)` inside a single synchronous SQLite transaction across rates, inventory, sales, pawns, corrections, and Daily Books.
3. **Read-only safety on restored and recovery-locked profiles:**
   - Because `owner.run` executes with `writes: () => false`, authenticated inspection works safely on supervised restored read-only profiles and recovery-locked profiles (`continuity_lock.locked = 1`) so the owner can inspect customer history, physical gold pools, and cash reconciliation while verifying continuity, without advancing `clock_highwater` or mutating any table.

## Customer identity and disambiguation

Because bounded Jewelry Sale v1 and Pawn Desk v1 capture customer fields per voucher/contract rather than maintaining a separate mutable customer master table:

- Operations Desk v1 derives deterministic opaque customer directory keys (`cust-<16hex>-<16hex>`) from normalized effective phone numbers when present, or normalized `(name, address)` pairs when no phone number was recorded, without placing PII in route URLs.
- Records with distinct addresses under the same name without a phone number remain separate directory rows rather than silently merging different customers.
- Bounded engineering limits (`MAX_OPERATIONS_RECORDS = 5,000` per store, `MAX_CUSTOMER_DIRECTORY_ROWS = 200`, `MAX_PAWN_ATTENTION_ITEMS = 100`, 160-character search bound) fail closed (`operations_limit_exceeded` / `invalid_operations_query`) rather than truncating financial totals silently.

## Schema and backup compatibility

Operations Desk v1 introduces **zero new SQLite migrations** (`APP_MIGRATIONS` remains at head migration 8) and zero new persistent tables. Existing V1–V5 protected backup archives, restore verification workers, and packaged workstation bundles remain 100% compatible without archive format changes.

## Limitations

- Read-only operational projection only: no export/printing from `/reports`, no multi-branch sync, no staff sub-roles, no automated profit/cost-of-goods margin calculation, and no expense categorization.
- Automated unit, SQLite/DPAPI integration, and Windows Electron layout smoke checks do not substitute for personal owner workflow review, native-speaker Burmese wording sign-off, physical IME testing, or replacement-machine drills.
