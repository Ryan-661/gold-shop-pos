# Localization and printing

Pawn Desk v1 adds `pawnDesk` English/Burmese keys for owner-authenticated forms, review, payments, status, immutable history, errors and saved-ticket printing. Operating-owner labels use `ဆိုင်ရှင်`; customer ownership remains separate. Saved tickets share exact formatters and explicit Asia/Yangon timestamps, embedded Myanmar fonts, A5 payment grouping and reference/page identification. Original entered text is retained across language changes. [Fresh automated layout/PDF evidence and remaining human wording/IME/printer acceptance](validation/pawn-desk-v1.md) are distinct; the new translations have not received native-speaker acceptance.

Supported locales: English (`en`) and Burmese (`my`). Use Unicode for all Burmese storage, search and printing. Avoid Zawgyi internally; any future import conversion must be explicit, reviewed, and preserve the source for audit.

## UI requirements

- Use i18next translation keys in components and shared receipts; keep translations in `src/locales/en.json` and `src/locales/my.json` once code exists. Do not hard-code visible messages, validation, empty states or permission errors.
- Persist each user's language preference. Allow switching language without losing a draft transaction. Default language is a shop decision.
- The current preview uses a browser-local language preference and starts in English when none exists. This is provisional UI behavior, not the final per-user or shop-default policy. The Jewelry Price Preview retains unsaved form values through language changes; it contains no transaction draft. The English and Burmese resource files are bundled for offline use; Burmese wording needs native-speaker review before printing.
- Dashboard, Pawn, Jewelry Price Preview, validation messages and read-only list text use translation keys. The owner reviewed the original Jewelry Price Preview's Burmese labels and confirmed their intended meanings, as recorded in `../TASKS.md`. Semantic review of the revised localized selling-rate wording and numeric guidance was accepted at `eb1e6a4`; personal owner/native-speaker approval is not claimed. Other draft UI wording and receipt/print wording still need native-speaker review before operational printing.
- All numeric Jewelry Price Preview fields accept Myanmar digits `၀–၉`, Western digits, or a mixture. The form retains the entered text; the preview model normalizes digits before existing exact validation/parsing. No separators, punctuation or invalid syntax are silently repaired. Traditional mode uses whole Kyattha/Pae and 0.1-step Yway, or a separate manual grams field with up to three decimal places. Equivalent fields enforce the confirmed increments. Existing exact-decimal syntax uses `.` as the decimal point. Language switching changes labels, not draft text or calculated values.
- Preview results use Western digits with comma grouping. Whole values such as `937500` display as `937,500`; terminating fractions display as complete exact decimals (`3984375/4` → `996,093.75`, `2109375/2` → `1,054,687.5`). Repeating fractions retain a reduced exact numerator/denominator, with grouped integer parts. BigInt formatting applies no rounding or decimal-place cap. This exact-price/traditional-result formatting imposes no source-input limit on converted/calculated results. Manual source-input limits are now separately confirmed below; database/storage precision, settlement rounding and final receipt conventions remain OPEN/TBD. The separately confirmed physical-grams display is described below.
- Use a Burmese-capable font, check glyph shaping, line wrapping, digits, keyboard input and search on target Windows and phones. Do not assume either language fits a fixed-width button.
- Display Settings and the preview quick switch use shared English/Burmese translation keys, including ON/OFF, converted physical weight, exact-value details and the display-only explanation. Converted grams keep Western grouped digits and `g`; the `≈` prefix identifies the compact nearest-0.001 g readout, while complete exact values use the existing rational formatter. Language changes preserve the display preference and draft. The scale's displayed step and this physical-grams display rule are owner-confirmed; separate manual source-input limits are confirmed below, while database/storage precision, financial rounding and receipt conventions remain OPEN. Semantic review of the new Burmese wording accepted at `59cf724`; personal owner/native-speaker approval is not claimed.
- Format dates/times using the selected locale and the branch time zone, while storing a precise UTC timestamp. Keep transaction numbers, weights, units and money unambiguous; **TBD:** Burmese versus Western digits, number separators, unit spellings and print conventions.

## Manual input guidance - technical implementation accepted, wording review pending

Localized preview source labels, hints and field-specific errors reflect [Manual Weight Input](shop-rules.md#manual-weight-input--confirmed): physical grams up to three decimal places, physical traditional weights in 0.1-Yway steps, making equivalents in 0.01-Yway steps and profit equivalents in 0.1-Yway steps. The same semantic limits apply to Myanmar, Western and mixed digits while retaining original entered text/unit; invalid source entries are rejected without rounding or silent repair. No additional syntax or per-component decimal convention is chosen by this decision.

Converted Kyattha/Pae/Yway values, calculated totals and historical snapshots remain exact, with complete conversion evidence, even when they require more precision. Preserve the existing exact-value details and presentation-only grams toggle; do not label a rounded readout as authoritative input or mix pricing equivalents into physical inventory. The preview now supports both manual sources and enforces the named increments, with separate unsaved drafts and an independent grams-display switch. Automated checks exercise the linked source examples, language preservation and accessible error associations. Technical implementation review accepted at `595b1d5`. Semantic/personal review of the new Burmese source/hint/error wording and IME/assistive-technology checks remain pending; technical acceptance and earlier copy reviews do not claim owner/native-speaker approval of these new translations. Stored precision, settlement rounding and final print conventions remain OPEN.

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

## Inventory registration wording — review pending

Inventory list/search, source selection, registration, optional measurement controls, original/exact conversion details, missing-data/page-total warnings, owner/retry messages and immutable history use complete English/Burmese translation keys. Original entered Myanmar/Western/mixed digits remain unchanged in evidence; exact normalized values use the existing Western grouped formatter. Making/profit equivalents remain labelled separately from physical measurements. Native synthetic layout evidence covers both languages at 375, 768 and 1280 px with focus and validation; owner/native-speaker semantics, personal keyboard/IME and assistive-technology acceptance remain pending. See [Inventory v1](inventory-v1.md) and [fresh evidence](validation/inventory-v1.md).

## Receipts and tickets

Allow English, Burmese, or bilingual templates per shop policy. A printout needs shop/branch, unique number, date/time, customer details where appropriate, item/weight/purity, historical rate and price breakdown, payment details and authorized staff. Pawn tickets additionally need the exact contract terms, due date, collateral description, storage/reference number, and legally required wording after owner/legal review. Reprints must use the original immutable snapshot and show a reprint marker. Test real printer paper width and Burmese glyph output.
