import type { ShopProfileDraft } from "./shopProfile";

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

const escapeMultiline = (text: string) =>
  escapeHtml(text).replace(/\n/g, "<br>");

export interface ShopLetterheadParts {
  readonly css: string;
  readonly headerHtml: string;
  readonly footerHtml: string;
}

const EMPTY_PARTS: ShopLetterheadParts = Object.freeze({
  css: "",
  headerHtml: "",
  footerHtml: "",
});

/**
 * Compact A5 shop letterhead & terms footer. Returns empty strings when profile
 * is absent or blank so existing HTML/test snapshots stay byte-identical.
 */
export function shopLetterheadParts(
  profile: ShopProfileDraft | null | undefined,
  language: "en" | "my",
  options: { readonly includeFooter?: boolean } = {},
): ShopLetterheadParts {
  if (!profile) return EMPTY_PARTS;
  const includeFooter = options.includeFooter !== false;
  const primaryName =
    language === "my"
      ? profile.nameMy || profile.nameEn
      : profile.nameEn || profile.nameMy;
  const secondaryName =
    language === "my"
      ? profile.nameMy && profile.nameEn && profile.nameMy !== profile.nameEn
        ? profile.nameEn
        : ""
      : profile.nameEn && profile.nameMy && profile.nameEn !== profile.nameMy
        ? profile.nameMy
        : "";
  const address =
    language === "my"
      ? profile.addressMy || profile.addressEn
      : profile.addressEn || profile.addressMy;
  const phone = profile.phone;
  const footer = includeFooter
    ? language === "my"
      ? profile.footerMy || profile.footerEn
      : profile.footerEn || profile.footerMy
    : "";

  const hasHeader = Boolean(primaryName || address || phone);
  if (!hasHeader && !footer) return EMPTY_PARTS;

  const subParts: string[] = [];
  if (address) subParts.push(escapeMultiline(address));
  if (phone) subParts.push(escapeHtml(phone));

  const headerHtml = hasHeader
    ? `<header class="shop-letterhead">${primaryName ? `<div class="shop-name">${escapeHtml(primaryName)}${secondaryName ? ` <span class="shop-subname">(${escapeHtml(secondaryName)})</span>` : ""}</div>` : ""}${subParts.length ? `<div class="shop-meta">${subParts.join(" · ")}</div>` : ""}</header>`
    : "";

  const footerHtml = footer
    ? `<footer class="shop-footer">${escapeMultiline(footer)}</footer>`
    : "";

  const css =
    `.shop-letterhead{border-bottom:1px solid #222;margin:0 0 1.4mm;padding:0 0 1mm;break-inside:avoid}` +
    `.shop-name{font-size:11pt;font-weight:700;line-height:1.25}` +
    `.shop-subname{font-size:8.5pt;font-weight:400}` +
    `.shop-meta{font-size:8pt;line-height:1.3;margin-top:.4mm;overflow-wrap:anywhere}` +
    `.shop-footer{margin-top:1.5mm;padding-top:1mm;border-top:.5pt solid #777;font-size:7.8pt;line-height:1.3;break-inside:avoid;overflow-wrap:anywhere}`;

  return { css, headerHtml, footerHtml };
}
