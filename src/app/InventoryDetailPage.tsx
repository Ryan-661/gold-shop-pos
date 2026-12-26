import { useEffect, useState } from "react";
import { useOwnerView } from "./OwnerSession";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { InventoryKnownFields } from "./InventoryShared";
import { ItemPhotoPanel } from "./ItemPhotoPanel";
import type {
  JewelryTagLayout,
  JewelryTagSymbology,
} from "../core/gold/jewelryTagPrint";
import type {
  InventoryDetail,
  InventoryErrorCode,
} from "../services/inventory";

export function InventoryDetailPage() {
  const { allowed, generation } = useOwnerView();
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const api = window.inventory;
  const [detail, setDetail] = useState<InventoryDetail>();
  const [error, setError] = useState<InventoryErrorCode>();
  const [tagLayout, setTagLayout] =
    useState<JewelryTagLayout>("thermal_rattail");
  const [symbology, setSymbology] = useState<JewelryTagSymbology>("qr");
  const [startOffset, setStartOffset] = useState(0);
  const [printingTag, setPrintingTag] = useState(false);
  const [tagNotice, setTagNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!api || !id || !allowed) return;
    let active = true;
    setDetail(undefined);
    setError(undefined);
    void api.detail(id).then(
      (result) => {
        if (active) {
          if (result.ok) setDetail(result.value);
          else setError(result.error);
        }
      },
      () => {
        if (active) setError("inventory_storage_unavailable");
      },
    );
    return () => {
      active = false;
    };
  }, [api, id, allowed, generation]);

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

  async function handlePrintTag() {
    if (!api?.printTags || !detail || printingTag) return;
    setPrintingTag(true);
    setTagNotice(null);
    try {
      const result = await api.printTags({
        itemIdsCsv: detail.item.id,
        layout: tagLayout,
        symbology,
        language: i18n.resolvedLanguage === "my" ? "my" : "en",
        ...(tagLayout === "a4_sheet" ? { startOffset } : {}),
      });
      if (result.ok) {
        setTagNotice(
          result.value.printed
            ? t("jewelryTags.printed")
            : t("jewelryTags.cancelled"),
        );
      } else {
        setTagNotice(t(`inventory.errors.${result.error}`));
      }
    } catch {
      setTagNotice(t("inventory.errors.inventory_storage_unavailable"));
    } finally {
      setPrintingTag(false);
    }
  }

  return (
    <PageFrame title={t("nav.inventory")}>
      <div className="page-container inventory-page">
        <Link to="/inventory">{t("inventory.back")}</Link>
        {!api ? (
          <p>{t("inventory.desktopOnly")}</p>
        ) : error ? (
          <p role="alert">{t(`inventory.errors.${error}`)}</p>
        ) : !detail ? (
          <p role="status">{t("inventory.loading")}</p>
        ) : (
          <>
            <h1>{detail.item.draft.title}</h1>
            <p data-inventory-registered>{t("inventory.registered")}</p>
            <p>{t("inventory.boundary")}</p>
            <InventoryKnownFields item={detail.item} tag={detail.tag ?? null} />
            <ItemPhotoPanel targetKind="inventory" targetId={detail.item.id} />
            {api.printTags && (
              <section
                className="jewelry-tag-panel"
                aria-labelledby="jewelry-tag-heading"
              >
                <h2 id="jewelry-tag-heading">{t("jewelryTags.title")}</h2>
                <div className="jewelry-tag-controls">
                  <label>
                    <span>{t("jewelryTags.layout")}</span>
                    <select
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
                  </label>
                  <label>
                    <span>{t("jewelryTags.symbology")}</span>
                    <select
                      value={symbology}
                      onChange={(e) =>
                        setSymbology(
                          e.currentTarget.value as JewelryTagSymbology,
                        )
                      }
                    >
                      <option value="qr">
                        {t("jewelryTags.symbologies.qr")}
                      </option>
                      <option value="code128">
                        {t("jewelryTags.symbologies.code128")}
                      </option>
                    </select>
                  </label>
                  {tagLayout === "a4_sheet" && (
                    <label>
                      <span>{t("jewelryTags.startSlot")}</span>
                      <input
                        type="number"
                        min={0}
                        max={29}
                        value={startOffset}
                        onChange={(e) => {
                          const v = Number(e.currentTarget.value);
                          if (Number.isInteger(v) && v >= 0 && v <= 29)
                            setStartOffset(v);
                        }}
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={printingTag}
                    onClick={() => void handlePrintTag()}
                  >
                    {printingTag
                      ? t("jewelryTags.printing")
                      : t("jewelryTags.printButton")}
                  </button>
                </div>
                {tagNotice && <p role="status">{tagNotice}</p>}
              </section>
            )}
            {detail.sale ? (
              <p>
                {t("checkout.sold")}{" "}
                <Link to={`/sale-history/${detail.sale.saleId}`}>
                  {detail.sale.reference}
                </Link>{" "}
                — {detail.sale.atUtc}
              </p>
            ) : (
              <div className="operations-link-row">
                <Link to={`/checkout?item=${detail.item.id}`}>
                  {t("checkout.open")}
                </Link>
                {" · "}
                <Link to={`/exchange?item=${detail.item.id}`}>
                  {t("nav.exchange")}
                </Link>
              </div>
            )}
            <h2>{t("inventory.history")}</h2>
            <ol className="inventory-history">
              {detail.history.map((event) => (
                <li key={event.retryId}>
                  <p>
                    {t("inventory.registrationEvent", {
                      source: t(`inventory.sources.${event.source}`),
                      at: event.atUtc,
                    })}
                  </p>
                  <dl className="inventory-facts">
                    <dt>{t("inventory.actor")}</dt>
                    <dd>{event.actorId}</dd>
                    <dt>{t("inventory.branch")}</dt>
                    <dd>{event.branchId}</dd>
                    <dt>{t("inventory.device")}</dt>
                    <dd>{event.deviceId}</dd>
                  </dl>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </PageFrame>
  );
}
