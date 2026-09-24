import { useTranslation } from "react-i18next";
import { NavLink } from "react-router-dom";
import { PageFrame } from "./PageFrame";
import type { RecordListKind } from "./RecordListPage";

export function RecordDetailPage({ kind }: { readonly kind: RecordListKind }) {
  const { t } = useTranslation();
  const title = t(`nav.${kind}`);
  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{t("detail.title", { section: title })}</h1>
        <section className="record-panel">
          <p>{t("detail.unavailable")}</p>
          <NavLink to={`/${kind}`} className="detail-back-link">
            {t("detail.back", { section: title })}
          </NavLink>
        </section>
      </div>
    </PageFrame>
  );
}
