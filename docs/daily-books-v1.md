# Daily Books and Owner Reconciliation v1

Current authorization is governed by the later owner-approved [Owner Sign-in & Session v1 mapping](owner-session-v1.md): routine actions use a trusted main-process session; listed sensitive actions require fresh request-bound passphrase confirmation. Earlier routine per-attempt passphrase-entry descriptions below are superseded; all final authority/state checks and historical validation evidence remain.

Status: implemented for isolated synthetic lab validation; technical review and human acceptance pending. Live posting remains disabled. [Shop rules](shop-rules.md) remain authoritative; [validation](validation/daily-books-v1.md) separates fresh checks from historical evidence.

## Confirmed policy

The owner authorized this capability and confirmed all six proposed cash rules: owner-only opening/closing; explicitly entered opening and actual closing cash; expected cash = opening + applied cash sales + applied cash pawn repayments − cash loan payouts + additional cash-in − additional cash-out; separate MMQR/bank totals; an amount and reason for every additional cash-in/out; and visible saved discrepancies without automatic adjustment of transactions. Cash-in/out recording is owner-only too.

The owner additionally confirmed Gregorian calendar days in Asia/Yangon (midnight to midnight), no automatic opening-cash carry-forward, and permission for later transactions after a close. Such activity makes that close visibly out of date until another owner reconciliation. This does not choose another workflow's calendar. Unknown opening cash is not zero. This implementation permits one opening per date as an engineering restriction; it does not establish an opening-correction or cashier-shift policy.

## Workflow and accounting

In the separately enrolled sales lab, open **Daily Books** (`/daily-books`). Authenticate each read, preparation, save, recovery or cancellation using the existing owner's passphrase. Choose a date and search customer, item or transaction reference. Search limits displayed transactions to 50; totals include the full verified day. Links lead to the protected sale detail or pawn ledger. Whole-MMK strings and BigInt aggregation preserve exact values; Myanmar/Western manual digits are accepted without rounding.

Transaction-row formatting normalizes Myanmar digits for display only, retaining the saved source text and historical source digests unchanged.

Enter opening cash, then additional cash-in/out with a positive amount and nonempty reason. These are cash movements, not expense classifications or assertions of income/profit. Closing counts may be zero. Prepare the original request, review date/action/amount/reason/basis, then freshly authorize saving. Discrepancy is actual minus expected. Negative expected cash is displayed, not capped. Each close preserves its expected balance, actual count, discrepancy and source identities. Later financial/cash-book activity makes it out of date; another reconciliation appends evidence without repairing transactions.

Sales use saved final amounts and applied cash, excluding tender/change. Pawn payouts are principal outflows; repayments separate principal from interest actually received, including partial interest. Principal is not income. MMQR/bank inflows/outflows remain separate. Collateral return contributes no payment. Sales revenue is not profit; unknown costs are never invented. Pricing, rounding, interest and custody behavior remain unchanged.

### Reconciliation with Buyback, Gold Exchange, and Narrow Corrections

In the synchronized V1 implementation ([`DailyBooksStore.#sources`](../electron/books/store.ts) and [`dailyBooks.ts`](../src/core/operations/dailyBooks.ts)):

- `DailyBooksStore.#sources` aggregates completed records across `sales.bookTransactions(tx)`, `pawns.bookTransactions(tx)`, and `buybacks.bookTransactions(tx)` (`kind: "buyback_out"`), plus cash-only `sale_refund` / `pawn_refund` movements from [Narrow Owner Corrections v1](owner-corrections-v1.md).
- `expectedBookCash` equals `opening + cashSales + cashPawnRepayments - cashLoanPayouts + cashIn - cashOut - cashSaleRefunds - cashPawnRefunds - cashBuybackPayouts`.
- Gold Exchange pairs (`sale` + `buyback_out` sharing `exchangeId` and `atUtc`) verify `exchangeOffset === min(sale.total, buyback.total)` and `cash + mmqr + bank + offset === total` per leg. Only actual net cash, MMQR, and bank settlements enter cash-drawer expected cash (`cashBuybackPayouts`, `cashSales`) and electronic inflows/outflows (`mmqrIn`, `mmqrOut`, `bankIn`, `bankOut`); gross `buybackPurchases` and `exchangeOffset` are tracked separately without inventing double-counted cash movements.
- Protected archive support now extends beyond V3 through V6–V8 alongside [Customer Gold Buyback v1](customer-gold-buyback-v1.md), [Gold Exchange v1](gold-exchange-v1.md), and [Stocktaking v1](stocktaking-v1.md).

## Schema, consistency and recovery — engineering decisions

Migration **6, `isolated-daily-books-v1`**, leaves migrations 1–5 byte-identical. Four STRICT tables hold Windows-protected pending requests, immutable book events, audit bindings and committed/abandoned resolutions. Branch/owner/device foreign keys, per-day revision uniqueness, one opening per date, payload hashes, bound SQL and immutable-history triggers enforce this narrow schema. Original reasons and normalized whole-MMK values survive unchanged. This reconciles the cash-book-specific schema gate only; unrelated schema and privacy/retention prerequisites remain OPEN.

Requests capture date, operation, amount/reason, retry identity, expected revision and complete verified source-basis digest before asynchronous credential work. The existing owner authority revalidates identity, device, membership, credential revision, clock and restore lock within the synchronous SQLite transaction and before commit. That transaction binds retry lookup, revision/source validation, event/audit/resolution writes and final date checks. New writes are lab-only; restored ordinary profiles permit authenticated read-only inspection.

Preparation durably encrypts the request without changing a count or movement. One unresolved book request is allowed. It survives restart independently of browser storage; the renderer retains only an opaque pointer. Lost responses, denial and throttling preserve editing locks and original evidence. Authenticated recovery returns the historical outcome or original uncommitted review. Changed date/basis never silently rebases a request. The owner may cancel a verified uncommitted request by appending resolution evidence. Identical committed retries, including after midnight, add no effects. Existing sale/pawn retries and numbering remain unchanged.

If a cancellation response is lost, authenticated read/recovery can return the verified cancelled outcome after reload or restart. Only a resolution bound to the original protected request, owner and valid chronology releases that request's browser pointer; recovery posts no cash-book event. Missing request evidence or contradictory resolution evidence fails closed. Cancellation never makes the original request committable again.

Finite technical bounds: 64 characters per manual amount, 300 per reason, 160 per lookup, 2,000 source financial events and 1,000 book events per day, 100,000 book events/pending rows per profile and 256-KiB protected envelopes. These are fail-closed engineering constraints, not shop principal limits or unlimited-capacity promises. Historical aggregation reuses existing validators and is synchronous/bounded; larger workloads require a reviewed read-model design.

Protected archive **V3** includes all four book tables and verifies source bindings, snapshots, audit, pending requests and retry resolutions. Restores remain separate, owner/fingerprint/key checked and write-locked. With book activity, continuity confirmation also requires independently reconciled book event count and latest UTC event time. Pending evidence remains in the protected journal. V1/V2 archives are verified against their original catalogs before upgrading only a fresh target; input archives and applied history remain unchanged. Saved rates, inventory, sales, pawns and numbering stay covered.

## Limitations

No scheduled close, automatic carry, discrepancy correction, reversal, expense classification, profit calculation, cashier delegation, printing/export, multi-writer or synchronization is added. Customer-data access remains owner-only. Legal/privacy retention, external clock trust, cash custody and replacement-machine recovery remain deployment requirements. A system-clock high-water safeguard is not an external time authority. Native-speaker wording, IME comfort and actual shop reconciliation acceptance remain pending. Validation uses fresh synthetic profiles; existing enrolled profiles and PR #30 are untouched. Live posting remains disabled.
