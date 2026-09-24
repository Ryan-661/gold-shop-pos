import { IonSearchbar } from "@ionic/react";
import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";

export type RecordListKind = "inventory" | "customers" | "suppliers";

const columnKeys: Record<RecordListKind, readonly string[]> = {
  inventory: ["itemCode", "category", "purity", "location"],
  customers: ["name", "phone", "history"],
  suppliers: ["name", "contact", "history"],
};

export function RecordListPage({ kind }: { readonly kind: RecordListKind }) {
  const { t } = useTranslation();
  const title = t(`nav.${kind}`);
  const columns = columnKeys[kind];

  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <section className="record-panel" aria-label={title}>
          <IonSearchbar
            disabled
            aria-label={t("list.search")}
            placeholder={t("list.searchUnavailable")}
          />
          <div className="record-table-wrap">
            <table className="record-table">
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column} scope="col">
                      {t(`list.columns.${column}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={columns.length} className="record-empty">
                    {t("list.dataUnavailable")}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <p className="offline-note">{t("list.readOnly")}</p>
      </div>
    </PageFrame>
  );
}
