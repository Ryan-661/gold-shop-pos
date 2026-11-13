import { useEffect, useState } from "react";
import { useOwnerView } from "./OwnerSession";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useDisplayPreferences } from "./DisplayPreferences";
import { PageFrame } from "./PageFrame";
import type { InventoryErrorCode, InventoryPage } from "../services/inventory";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { formatExactGoldGrams } from "./operationsPresentation";

export function InventoryListPage() {
  const { allowed, generation } = useOwnerView();
  const { t } = useTranslation();
  const { showPhysicalGrams } = useDisplayPreferences();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({
    search: "",
    after: null as string | null,
  });
  const [page, setPage] = useState<InventoryPage>();
  const [error, setError] = useState<InventoryErrorCode>();
  const [busy, setBusy] = useState(false);
  const api = window.inventory;
  useEffect(() => {
    if (!api || !allowed) return;
    let active = true;
    setBusy(true);
    setError(undefined);
    void api
      .list(query)
      .then(
        (result) => {
          if (!active) return;
          if (result.ok) setPage(result.value);
          else {
            setPage(undefined);
            setError(result.error);
          }
        },
        () => {
          if (active) {
            setPage(undefined);
            setError("inventory_storage_unavailable");
          }
        },
      )
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [api, query, allowed, generation]);
  return (
    <PageFrame title={t("nav.inventory")}>
      <div className="page-container inventory-page">
        <h1>{t("inventory.listTitle")}</h1>
        <p>{t("inventory.boundary")}</p>
        {!api ? (
          <p role="status">{t("inventory.desktopOnly")}</p>
        ) : (
          <>
            <div className="operations-link-row">
              <Link className="inventory-primary-link" to="/inventory/new">
                {t("inventory.new")}
              </Link>
              <Link
                className="operations-action-link operations-action-link-secondary"
                to="/stocktaking"
              >
                {t("nav.stocktaking")}
              </Link>
              <Link
                className="operations-action-link operations-action-link-secondary"
                to="/checkout"
              >
                {t("checkout.open")}
              </Link>
            </div>
            <form
              className="inventory-search"
              onSubmit={(event) => {
                event.preventDefault();
                setQuery({ search, after: null });
              }}
            >
              <label htmlFor="inventory-search">{t("inventory.search")}</label>
              <input
                id="inventory-search"
                value={search}
                maxLength={200}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
              <button disabled={busy}>{t("inventory.searchButton")}</button>
            </form>
            {error && <p role="alert">{t(`inventory.errors.${error}`)}</p>}
            {busy && <p role="status">{t("inventory.loading")}</p>}
            {page && (
              <>
                <p className="inventory-totals" data-inventory-totals>
                  {t("inventory.knownNetTotal", {
                    amount: formatExactPreviewValue(
                      page.totals.knownNetGoldGrams,
                    ),
                    count: page.totals.itemCount,
                  })}{" "}
                  (
                  {formatExactGoldGrams(
                    t,
                    page.totals.knownNetGoldGrams,
                    false,
                  )}
                  )
                </p>
                <p>
                  {t(
                    page.totals.missingNetGold
                      ? "inventory.incompleteTotal"
                      : "inventory.completePageTotal",
                    { count: page.totals.missingNetGold },
                  )}
                </p>
                {!page.items.length && <p>{t("inventory.empty")}</p>}
                <ul className="inventory-list">
                  {page.items.map((item) => (
                    <li key={item.id}>
                      <Link to={`/inventory/${item.id}`}>
                        {item.draft.title}
                      </Link>
                      <p className="inventory-exact">{item.lookupCode}</p>
                      <p>{t(`inventory.sources.${item.draft.source}`)}</p>
                      <p>
                        {t("inventory.fields.netGold")}:{" "}
                        {item.measurements.netGold === null
                          ? t("inventory.unknown")
                          : formatExactGoldGrams(
                              t,
                              item.measurements.netGold.conversion.exactValue,
                              showPhysicalGrams,
                              item.measurements.netGold.conversion
                                .weightStandard,
                            )}
                      </p>
                    </li>
                  ))}
                </ul>
                <div className="inventory-actions">
                  <button
                    type="button"
                    disabled={busy || query.after === null}
                    onClick={() =>
                      setQuery({ search: query.search, after: null })
                    }
                  >
                    {t("inventory.firstPage")}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !page.nextAfter}
                    onClick={() =>
                      setQuery({ search: query.search, after: page.nextAfter })
                    }
                  >
                    {t("inventory.nextPage")}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </PageFrame>
  );
}
