import { useEffect, useState } from "react";
import { useOwnerView } from "./OwnerSession";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useDisplayPreferences } from "./DisplayPreferences";
import { PageFrame } from "./PageFrame";
import { CsvExportButton } from "./CsvExportButton";
import type { JewelryTagLayout } from "../core/gold/jewelryTagPrint";
import type { InventoryErrorCode, InventoryPage } from "../services/inventory";
import { formatExactPreviewValue } from "./jewelryPreviewModel";
import { formatExactGoldGrams } from "./operationsPresentation";

export function InventoryListPage() {
  const { allowed, generation } = useOwnerView();
  const { t, i18n } = useTranslation();
  const { showPhysicalGrams } = useDisplayPreferences();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({
    search: "",
    after: null as string | null,
  });
  const [page, setPage] = useState<InventoryPage>();
  const [error, setError] = useState<InventoryErrorCode>();
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [tagLayout, setTagLayout] =
    useState<JewelryTagLayout>("thermal_rattail");
  const [printingBatch, setPrintingBatch] = useState(false);
  const [tagStatus, setTagStatus] = useState<string | null>(null);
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

  useEffect(() => {
    if (!window.printerRouting || !allowed) return;
    let active = true;
    void window.printerRouting.read().then(
      (r) => {
        if (active && r.ok) setTagLayout(r.value.config.tagLayout);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [allowed, generation]);

  function toggleSelected(itemId: string) {
    setSelectedIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : prev.length < 60
          ? [...prev, itemId]
          : prev,
    );
  }

  async function handleBatchPrintTags() {
    if (!api?.printTags || selectedIds.length === 0 || printingBatch) return;
    setPrintingBatch(true);
    setTagStatus(null);
    try {
      const result = await api.printTags({
        itemIdsCsv: selectedIds.join(","),
        layout: tagLayout,
        symbology: "qr",
        language: i18n.resolvedLanguage === "my" ? "my" : "en",
      });
      if (result.ok) {
        setTagStatus(
          result.value.printed
            ? t("jewelryTags.printed")
            : t("jewelryTags.cancelled"),
        );
      } else {
        setTagStatus(t(`inventory.errors.${result.error}`));
      }
    } catch {
      setTagStatus(t("inventory.errors.inventory_storage_unavailable"));
    } finally {
      setPrintingBatch(false);
    }
  }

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
              <CsvExportButton dataset="inventory" />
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
            {api.printTags && selectedIds.length > 0 && (
              <div className="jewelry-tag-batch-bar" role="status">
                <span>
                  {t("jewelryTags.selectedCount", {
                    count: selectedIds.length,
                  })}
                </span>
                <select
                  aria-label={t("jewelryTags.layout")}
                  value={tagLayout}
                  onChange={(e) =>
                    setTagLayout(e.currentTarget.value as JewelryTagLayout)
                  }
                >
                  <option value="thermal_rattail">
                    {t("jewelryTags.layouts.thermal_rattail")}
                  </option>
                  <option value="a4_sheet">
                    {t("jewelryTags.layouts.a4_sheet")}
                  </option>
                </select>
                <button
                  type="button"
                  disabled={printingBatch}
                  onClick={() => void handleBatchPrintTags()}
                >
                  {printingBatch
                    ? t("jewelryTags.printing")
                    : t("jewelryTags.printSelected")}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setSelectedIds([])}
                >
                  {t("jewelryTags.clearSelection")}
                </button>
                {tagStatus && <span>{tagStatus}</span>}
              </div>
            )}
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
                  {page.items.map((item) => {
                    const tagCode = page.tags?.[item.id];
                    return (
                      <li key={item.id}>
                        <div className="inventory-item-header">
                          {api.printTags && (
                            <input
                              type="checkbox"
                              aria-label={`${t("jewelryTags.selectItem")}: ${item.draft.title}`}
                              checked={selectedIds.includes(item.id)}
                              onChange={() => toggleSelected(item.id)}
                            />
                          )}
                          <Link to={`/inventory/${item.id}`}>
                            {item.draft.title}
                          </Link>
                          {tagCode && (
                            <span className="inventory-tag-badge">
                              {tagCode}
                            </span>
                          )}
                        </div>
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
                    );
                  })}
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
