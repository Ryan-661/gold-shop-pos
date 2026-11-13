import { useEffect, useState } from "react";
import { useOwnerView } from "./OwnerSession";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";
import { InventoryKnownFields } from "./InventoryShared";
import type {
  InventoryDetail,
  InventoryErrorCode,
} from "../services/inventory";

export function InventoryDetailPage() {
  const { allowed, generation } = useOwnerView();
  const { t } = useTranslation();
  const { id } = useParams();
  const api = window.inventory;
  const [detail, setDetail] = useState<InventoryDetail>();
  const [error, setError] = useState<InventoryErrorCode>();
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
            <InventoryKnownFields item={detail.item} />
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
