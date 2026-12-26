import en from "../../locales/en.json";
import my from "../../locales/my.json";
import { exactRational, multiplyExact } from "../common";
import { formatExactPreviewValue } from "../../app/jewelryPreviewModel";
import { formatSaleVoucherTime } from "../gold/saleVoucher";
import type { PawnDetail, PawnPrepared } from "../../services/pawnDesk";
import { shopLetterheadParts } from "../shopLetterhead";
import type { ShopProfileDraft } from "../shopProfile";
import {
  pawnMoney,
  type PawnContract,
  type PawnFinancial,
  type PawnPayment,
} from "./desk";
export const pawnDisplayMoney = (value: string) =>
  formatExactPreviewValue(exactRational(value, "1"));
export const monthlyRatePercent = (contract: PawnContract) =>
  formatExactPreviewValue(
    multiplyExact(
      contract.policy.monthlyInterestRate,
      exactRational("100", "1"),
    ),
  );
export interface PawnTicketSection {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly (readonly [string, string])[];
  readonly rowIds?: readonly string[];
}
export function pawnPaymentRows(
  payment: PawnPayment | null,
  language: "en" | "my",
) {
  if (!payment) return [];
  const t = (language === "my" ? my : en).pawnDesk;
  const rows: (readonly [string, string])[] = [
    [t.cash, pawnDisplayMoney(pawnMoney(payment.cash))],
    [t.tender, pawnDisplayMoney(pawnMoney(payment.tender))],
    [t.mmqr, pawnDisplayMoney(pawnMoney(payment.mmqr))],
    [t.bank, pawnDisplayMoney(pawnMoney(payment.bank))],
  ];
  if (BigInt(pawnMoney(payment.mmqr)) + BigInt(pawnMoney(payment.bank)) > 0n)
    rows.push([
      t.electronicVerified,
      payment.electronicVerified ? t.verifiedYes : t.verifiedNo,
    ]);
  return rows;
}
export function pawnFinancialRows(
  financial: PawnFinancial,
  language: "en" | "my",
) {
  const t = (language === "my" ? my : en).pawnDesk;
  return [
    [t.exactInterest, formatExactPreviewValue(financial.exactInterest)],
    [t.roundedInterest, pawnDisplayMoney(financial.roundedInterest)],
    [t.adjustment, formatExactPreviewValue(financial.roundingAdjustment)],
    [t.interestApplied, pawnDisplayMoney(financial.interestApplied)],
    [t.principalApplied, pawnDisplayMoney(financial.principalApplied)],
    [t.totalApplied, pawnDisplayMoney(financial.totalApplied)],
    [t.change, pawnDisplayMoney(financial.cashChange)],
  ] as const;
}
export function pawnPreparedRows(
  prepared: PawnPrepared,
  language: "en" | "my",
  outcomeUnknown = false,
) {
  const all = language === "my" ? my : en,
    t = all.pawnDesk,
    c = prepared.state.contract;
  return [
    [t.operation, t.actions[prepared.command.operation]],
    [
      t.reference,
      prepared.command.operation === "create"
        ? outcomeUnknown
          ? t.referenceUnknown
          : t.unassignedReference
        : c.reference,
    ],
    [t.rate, monthlyRatePercent(c)],
    [t.date, prepared.command.date],
    [t.name, c.draft.customer.name],
    [t.address, c.draft.customer.address],
    [t.ticketPhone, c.draft.customer.phone ?? t.unknown],
    [t.description, c.draft.description],
    [t.location, c.draft.location],
    [t.dueDate, prepared.state.dueDate],
    [t.originalPrincipal, pawnDisplayMoney(pawnMoney(c.draft.principal))],
    [t.outstanding, pawnDisplayMoney(prepared.state.principal)],
    ...pawnFinancialRows(prepared.financial, language),
    ...pawnPaymentRows(prepared.command.payment, language),
  ] as const;
}
export function pawnTicketSections(
  detail: PawnDetail,
  language: "en" | "my",
): readonly PawnTicketSection[] {
  const all = language === "my" ? my : en,
    t = all.pawnDesk,
    c = detail.state.contract,
    d = c.draft;
  const weights = (["gross", "stone", "netGold"] as const).map((name) => {
    const m = c.measurements[name];
    let reading = t.unknown;
    if (m) {
      const source = m.source;
      const original =
        source.unit === "gram"
          ? `${source.enteredText} g`
          : all.inventory.originalTraditional
              .replace("{{kyattha}}", source.components.kyattha)
              .replace("{{pae}}", source.components.pae)
              .replace("{{yway}}", source.components.yway);
      reading = `${formatExactPreviewValue(m.conversion.exactValue)} g (${original})`;
    }
    return [all.inventory.fields[name], reading] as const;
  });
  const last = [...detail.events]
    .reverse()
    .find((e) => e.command.operation !== "return");
  const reversals = detail.paymentReversals ?? [],
    reversed = new Map(reversals.map((r) => [r.paymentEventId, r])),
    lastReversal = last ? reversed.get(last.id) : undefined;
  const history = [
    ...detail.events.map((e) => {
      const r = reversed.get(e.id);
      return {
        id: `pawn-event-${e.id}`,
        revision: e.revision,
        row: [
          `${t.eventLabels[e.command.operation]}${r ? ` — ${t.paymentReversed}` : ""} — ${formatSaleVoucherTime(e.atUtc, language)}`,
          `${t.totalApplied}: ${pawnDisplayMoney(e.financial.totalApplied)}; ${r ? t.historicalPrincipal : t.outstanding}: ${pawnDisplayMoney(e.principalAfter)}; ${t.dueDate}: ${e.dueDateAfter}${r ? `; ${t.reversedBy}: ${r.id}` : ""}`,
        ] as const,
      };
    }),
    ...reversals.map((r) => ({
      id: `pawn-reversal-${r.id}`,
      revision: r.revision,
      row: [
        `${t.paymentReversed} — ${formatSaleVoucherTime(r.atUtc, language)}`,
        `${t.reversedBy}: ${r.id}; ${t.originalPayment}: ${r.paymentEventId}; ${t.refundCash}: ${pawnDisplayMoney(r.refund)}; ${t.refundPrincipal}: ${pawnDisplayMoney(r.principalRefunded)}; ${t.refundInterest}: ${pawnDisplayMoney(r.interestRefunded)}; ${t.principalAfterReversal}: ${pawnDisplayMoney(r.principalAfter)}; ${t.dueDate}: ${r.dueDateAfter}; ${t.correctionReason}: ${r.reason}`,
      ] as const,
    })),
  ].sort((a, b) =>
    BigInt(a.revision) < BigInt(b.revision)
      ? -1
      : BigInt(a.revision) > BigInt(b.revision)
        ? 1
        : 0,
  );
  return [
    {
      id: "metadata",
      title: t.detail,
      rows: [
        [t.reference, c.reference],
        [t.name, d.customer.name],
        [t.address, d.customer.address],
        [t.ticketPhone, d.customer.phone ?? t.unknown],
        [t.issueDate, c.issueDate],
        [t.dueDate, detail.state.dueDate],
        [t.savedTime, formatSaleVoucherTime(c.atUtc, language)],
        [t.rate, monthlyRatePercent(c)],
        [t.term, `${c.policy.termDays} / ${c.policy.extensionDays}`],
        [t.status, t.statuses[detail.assessment.status]],
      ],
    },
    {
      id: "weights",
      title: t.collateral,
      rows: [
        [t.description, d.description],
        [
          t.ticketPurity,
          c.purity
            ? all.inventory.purityLabel
                .replace("{{pae}}", c.purity.nominalPaeYway.pae)
                .replace("{{yway}}", c.purity.nominalPaeYway.yway)
            : t.unknown,
        ],
        ...weights,
      ],
    },
    {
      id: "amounts",
      title: t.customer,
      rows: [
        [t.originalPrincipal, pawnDisplayMoney(pawnMoney(c.draft.principal))],
        [t.outstanding, pawnDisplayMoney(detail.state.principal)],
        [
          t.exactInterest,
          formatExactPreviewValue(detail.assessment.exactInterest),
        ],
        [
          t.roundedInterest,
          pawnDisplayMoney(detail.assessment.roundedInterest),
        ],
      ],
    },
    {
      id: "payments",
      title: lastReversal
        ? t.paymentReversed
        : last
          ? t.eventLabels[last.command.operation]
          : t.history,
      rows: last
        ? [
            ...pawnFinancialRows(last.financial, language),
            ...pawnPaymentRows(last.command.payment, language),
            ...(lastReversal
              ? [[t.refundCash, pawnDisplayMoney(lastReversal.refund)] as const]
              : []),
          ]
        : [],
    },
    {
      id: "history",
      title: t.history,
      rows: history.map((e) => e.row),
      rowIds: history.map((e) => e.id),
    },
  ];
}
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const css = (s: string) =>
  `"${s.replace(/[\\"<>\n\r\f]/g, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`;
export function pawnTicketHtml(
  detail: PawnDetail,
  language: "en" | "my",
  font: string,
  live = false,
  shopProfile?: ShopProfileDraft | null,
): string {
  const t = (language === "my" ? my : en).pawnDesk;
  const letterhead = shopLetterheadParts(shopProfile, language);
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"><title>${escape(detail.state.contract.reference)}</title><style>
@font-face{font-family:Myanmar;src:url(${font});unicode-range:U+1000-109F,U+A9E0-A9FF,U+AA60-AA7F}
@page{size:A5;margin:9mm;@top-left{content:${css(detail.state.contract.reference)};font:9pt Arial,Myanmar,sans-serif}@top-right{content:${css(t.page + " ")} counter(page) " / " counter(pages);font:9pt Arial,Myanmar,sans-serif}}
*{box-sizing:border-box}body{margin:0;font:10pt/1.35 Arial,Myanmar,sans-serif;color:#111}h1{font-size:13pt;margin:0 0 2mm}h2{font-size:10pt;margin:1mm 0 0;padding:0.5mm 0;border-bottom:1px solid #666;break-after:avoid}p{font-size:9pt;margin:1mm 0}table{border-collapse:collapse;table-layout:fixed;width:100%}th,td{text-align:left;vertical-align:top;overflow-wrap:anywhere;padding:0.2mm 0.5mm;border-bottom:.3pt solid #ddd}th{width:51%;font-weight:400}tr{break-inside:avoid}.payments{break-inside:avoid}${letterhead.css}
</style></head><body>${letterhead.headerHtml}<h1>${escape(t.ticketTitle)} — ${escape(detail.state.contract.reference)}</h1>${live ? "" : `<p>${escape(t.testNotice)}</p>`}${pawnTicketSections(
    detail,
    language,
  )
    .map(
      (s) =>
        `<section class="${s.id}"><h2>${escape(s.title)}</h2><table>${s.rows.map(([k, v]) => `<tr><th scope="row">${escape(k)}</th><td>${escape(v)}</td></tr>`).join("")}</table></section>`,
    )
    .join(
      "",
    )}<p>${escape(t.policyNote)}</p><p>${escape(t.releaseNote)}</p>${letterhead.footerHtml}</body></html>`;
}
