import { useOwnerCredential, useOwnerAttempt } from "./OwnerSession";
import { useLiveOperationalMode } from "./useLiveOperationalMode";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import { saleVoucherSections } from "../core/gold/saleVoucher";
import type {
  SavedJewelrySale,
  SaleHistoryPage,
} from "../services/jewelrySale";

export function SavedSaleVoucher({
  sale,
}: {
  readonly sale: SavedJewelrySale;
}) {
  const { t, i18n } = useTranslation(),
    live = useLiveOperationalMode(),
    { secret, setSecret, canAuthorize, showPassphrase } = useOwnerCredential(),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const language = i18n.resolvedLanguage === "my" ? "my" : "en";
  const printing = useRef(false);
  const ownerAttempt = useOwnerAttempt(() => {
    printing.current = false;
    setBusy(false);
  });

  async function print() {
    const sessionValid = ownerAttempt();

    if (!window.jewelrySales || printing.current || !canAuthorize) return;
    printing.current = true;
    setBusy(true);
    const passphrase = secret;
    setSecret("");
    try {
      const result = await window.jewelrySales.print(
        { id: sale.id, language },
        passphrase,
      );
      if (!sessionValid()) return;

      setStatus(
        result.ok
          ? result.value.printed
            ? "printed"
            : "printFailed"
          : result.error,
      );
    } catch {
      if (!sessionValid()) return;

      setStatus("sale_print_failed");
    } finally {
      if (sessionValid()) {
        printing.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <article className="sale-voucher" data-sale-voucher>
        <h2>
          {t("voucher.title")} — {sale.reference}
        </h2>
        {!live && <p>{t("voucher.testNotice")}</p>}
        {saleVoucherSections(sale, language).map((section) => (
          <section
            key={section.id}
            className={`voucher-section voucher-${section.id}`}
          >
            <h3>{section.title}</h3>
            <dl className="inventory-facts">
              {section.rows.map(([label, value], index) => (
                <div key={index}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {section.note && <p>{section.note}</p>}
          </section>
        ))}
      </article>
      <Link
        to={`/corrections?kind=sale&reference=${encodeURIComponent(sale.reference)}`}
      >
        {t("corrections.title")}
      </Link>
      <form
        aria-label={t("checkout.print")}
        onSubmit={(event) => {
          event.preventDefault();
          void print();
        }}
      >
        {showPassphrase && (
          <>
            <label htmlFor="sale-print-passphrase">
              {t("rates.passphrase")}
            </label>
            <input
              id="sale-print-passphrase"
              type="password"
              value={secret}
              autoComplete="off"
              maxLength={1024}
              disabled={busy}
              onChange={(e) => setSecret(e.currentTarget.value)}
            />
          </>
        )}

        <button id="sale-print" type="submit" disabled={busy || !canAuthorize}>
          {t("checkout.print")}
        </button>
      </form>
      {status && <p role="status">{t(`checkout.${status}`)}</p>}
    </>
  );
}
export function JewelrySaleHistoryPage() {
  const { t } = useTranslation(),
    { id } = useParams(),
    [params] = useSearchParams(),
    initialReference = params.get("reference")?.trim() ?? "",
    api = window.jewelrySales;
  const { secret, setSecret, canAuthorize, showPassphrase } =
      useOwnerCredential(),
    [search, setSearch] = useState(initialReference),
    [page, setPage] = useState<SaleHistoryPage>(),
    [sale, setSale] = useState<SavedJewelrySale>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const requestGeneration = useRef(0);
  const ownerAttempt = useOwnerAttempt(() => {
    requestGeneration.current += 1;
    setBusy(false);
  });

  useEffect(() => {
    requestGeneration.current += 1;
    setSearch(initialReference);
    setPage(undefined);
    setSale(undefined);
    setError("");
    setBusy(false);
  }, [id, initialReference]);

  async function load(detailId?: string, after: string | null = null) {
    const sessionValid = ownerAttempt();

    if (!api || busy) return;
    const request = ++requestGeneration.current;
    setBusy(true);
    setError("");
    setSale(undefined);
    setPage(undefined);
    const passphrase = secret;
    setSecret("");
    try {
      if (detailId) {
        const result = await api.detail(detailId, passphrase);
        if (!sessionValid() || request !== requestGeneration.current) return;

        if (result.ok) setSale(result.value);
        else setError(result.error);
      } else {
        const result = await api.history({ search, after }, passphrase);
        if (!sessionValid() || request !== requestGeneration.current) return;

        if (result.ok) {
          setPage(result.value);
          if (
            !after &&
            initialReference &&
            search.trim() === initialReference
          ) {
            const matched = result.value.items.find(
              (item) => item.reference === initialReference,
            );
            if (matched) setSale(matched);
          }
        } else setError(result.error);
      }
    } catch {
      if (!sessionValid() || request !== requestGeneration.current) return;

      setError("sale_storage_unavailable");
    } finally {
      if (sessionValid() && request === requestGeneration.current) {
        setBusy(false);
      }
    }
  }
  return (
    <PageFrame title={t("checkout.history")}>
      <div className="page-container inventory-page checkout-page">
        <h1>{t("checkout.history")}</h1>
        <div className="operations-link-row">
          <Link to="/checkout">{t("checkout.open")}</Link>
          <CsvExportButton dataset="sales" />
        </div>
        <p>{t("checkout.locked")}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(search.trim() ? undefined : id);
          }}
        >
          <label htmlFor="sale-search">{t("checkout.search")}</label>
          <input
            id="sale-search"
            value={search}
            maxLength={160}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />

          {showPassphrase && (
            <>
              <label htmlFor="sale-history-passphrase">
                {t("rates.passphrase")}
              </label>
              <input
                id="sale-history-passphrase"
                type="password"
                autoComplete="off"
                maxLength={1024}
                value={secret}
                disabled={busy}
                onChange={(e) => setSecret(e.currentTarget.value)}
              />
            </>
          )}

          <button id="sale-history-load" disabled={busy || !canAuthorize}>
            {t("checkout.load")}
          </button>
        </form>
        {busy && <p role="status">{t("checkout.loading")}</p>}
        {error && <p role="alert">{t(`checkout.${error}`)}</p>}
        {page && (
          <>
            <ul>
              {page.items.map((item) => (
                <li key={item.id}>
                  <span>
                    {item.reference} — {item.command.customer.name} —{" "}
                    {item.command.review.item.draft.title}
                  </span>{" "}
                  <button
                    type="button"
                    disabled={busy || !canAuthorize}
                    onClick={() => void load(item.id)}
                  >
                    {t("checkout.detail")}
                  </button>
                </li>
              ))}
            </ul>
            {!page.items.length && <p>{t("checkout.empty")}</p>}
            {page.nextAfter && (
              <button
                type="button"
                disabled={busy || !canAuthorize}
                onClick={() => void load(undefined, page.nextAfter)}
              >
                {t("checkout.next")}
              </button>
            )}
          </>
        )}
        {sale && <SavedSaleVoucher sale={sale} />}
      </div>
    </PageFrame>
  );
}
