# Localization and printing

Supported locales: English (`en`) and Burmese (`my`). Use Unicode for all Burmese storage, search and printing. Avoid Zawgyi internally; any future import conversion must be explicit, reviewed, and preserve the source for audit.

## UI requirements

- Use i18next translation keys in components and shared receipts; keep translations in `src/locales/en.json` and `src/locales/my.json` once code exists. Do not hard-code visible messages, validation, empty states or permission errors.
- Persist each user's language preference. Allow switching language without losing a draft transaction. Default language is a shop decision.
- The current preview uses a browser-local language preference and starts in English when none exists. This is provisional UI behavior, not the final per-user or shop-default policy. The Jewelry Price Preview retains unsaved form values through language changes; it contains no transaction draft. The English and Burmese resource files are bundled for offline use; Burmese wording needs native-speaker review before printing.
- Dashboard, Pawn, Jewelry Price Preview, validation messages and read-only list text use translation keys. The owner reviewed the original Jewelry Price Preview's Burmese labels and confirmed their intended meanings, as recorded in `../TASKS.md`. Semantic review of the revised localized selling-rate wording and numeric guidance was accepted at `eb1e6a4`; personal owner/native-speaker approval is not claimed. Other draft UI wording and receipt/print wording still need native-speaker review before operational printing.
- All numeric Jewelry Price Preview fields accept Myanmar digits `၀–၉`, Western digits, or a mixture. The form retains the entered text; the preview model normalizes digits before existing exact validation/parsing. No separators, punctuation or invalid syntax are silently repaired. Whole physical counts and exact-decimal rate/equivalent restrictions remain unchanged; use `.` for the decimal point. Language switching changes labels, not draft text or calculated values.
- Preview results use Western digits with comma grouping. Whole values such as `937500` display as `937,500`; terminating fractions display as complete exact decimals (`3984375/4` → `996,093.75`, `2109375/2` → `1,054,687.5`). Repeating fractions retain a reduced exact numerator/denominator, with grouped integer parts. BigInt formatting applies no rounding or decimal-place cap. This exact-price/traditional-result formatting does not choose operational input/storage precision, settlement rounding or final receipt conventions; those remain OPEN/TBD. The separately confirmed physical-grams display is described below.
- Use a Burmese-capable font, check glyph shaping, line wrapping, digits, keyboard input and search on target Windows and phones. Do not assume either language fits a fixed-width button.
- Display Settings and the preview quick switch use shared English/Burmese translation keys, including ON/OFF, converted physical weight, exact-value details and the display-only explanation. Converted grams keep Western grouped digits and `g`; the `≈` prefix identifies the compact nearest-0.001 g readout, while complete exact values use the existing rational formatter. Language changes preserve the display preference and draft. The scale's displayed step and this physical-grams display rule are owner-confirmed; broader input/storage precision, financial rounding and receipt conventions remain OPEN. Semantic review of the new Burmese wording accepted at `59cf724`; personal owner/native-speaker approval is not claimed.
- Format dates/times using the selected locale and the branch time zone, while storing a precise UTC timestamp. Keep transaction numbers, weights, units and money unambiguous; **TBD:** Burmese versus Western digits, number separators, unit spellings and print conventions.

## Example keys (draft wording for native-speaker review)

| Key             | English       | Burmese draft  |
| --------------- | ------------- | -------------- |
| `nav.sale`      | New Sale      | အရောင်းအသစ်    |
| `nav.buyGold`   | Buy Gold      | ရွှေဝယ်        |
| `nav.exchange`  | Gold Exchange | ရွှေလဲလှယ်     |
| `nav.pawn`      | Pawn          | ရွှေပေါင်      |
| `nav.inventory` | Inventory     | ပစ္စည်းစာရင်း  |
| `nav.customer`  | Customers     | ဖောက်သည်များ   |
| `nav.rate`      | Gold Rate     | ရွှေဈေး        |
| `nav.reports`   | Reports       | အစီရင်ခံစာများ |

## Receipts and tickets

Allow English, Burmese, or bilingual templates per shop policy. A printout needs shop/branch, unique number, date/time, customer details where appropriate, item/weight/purity, historical rate and price breakdown, payment details and authorized staff. Pawn tickets additionally need the exact contract terms, due date, collateral description, storage/reference number, and legally required wording after owner/legal review. Reprints must use the original immutable snapshot and show a reprint marker. Test real printer paper width and Burmese glyph output.
