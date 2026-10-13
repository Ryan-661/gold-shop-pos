# Localization and printing

Supported locales: English (`en`) and Burmese (`my`). Use Unicode for all Burmese storage, search and printing. Avoid Zawgyi internally; any future import conversion must be explicit, reviewed, and preserve the source for audit.

## UI requirements

- Use i18next translation keys in components and shared receipts; keep translations in `src/locales/en.json` and `src/locales/my.json` once code exists. Do not hard-code visible messages, validation, empty states or permission errors.
- Persist each user's language preference. Allow switching language without losing a draft transaction. Default language is a shop decision.
- The current preview uses a browser-local language preference and starts in English when none exists. This is provisional UI behavior, not the final per-user or shop-default policy. The Jewelry Price Preview retains unsaved form values through language changes; it contains no transaction draft. The English and Burmese resource files are bundled for offline use; Burmese wording needs native-speaker review before printing.
- Dashboard, Pawn, Jewelry Price Preview, validation messages and read-only list text use translation keys. The owner reviewed the Jewelry Price Preview's Burmese labels and confirmed their intended meanings, as recorded in `../TASKS.md`. Other draft UI wording and receipt/print wording still need native-speaker review. The jewelry preview shows exact MMK as a whole number or fraction using Western digits and no grouping or rounding; final number and receipt conventions remain TBD.
- Use a Burmese-capable font, check glyph shaping, line wrapping, digits, keyboard input and search on target Windows and phones. Do not assume either language fits a fixed-width button.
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
