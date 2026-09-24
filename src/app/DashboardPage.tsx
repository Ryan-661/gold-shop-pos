import { useTranslation } from "react-i18next";
import { PageFrame } from "./PageFrame";

const metricKeys = [
  "todaySales",
  "shopGold",
  "pawnGold",
  "activePawns",
  "pawnPrincipal",
  "cash",
] as const;

export function DashboardPage() {
  const { t } = useTranslation();
  const title = t("nav.dashboard");
  return (
    <PageFrame title={title}>
      <div className="page-container">
        <p className="eyebrow">{t("app.title")}</p>
        <h1>{title}</h1>
        <p className="offline-note">{t("dashboard.noMetrics")}</p>
        <div className="metric-grid">
          {metricKeys.map((key) => (
            <section
              className="metric-card"
              key={key}
              aria-label={t(`dashboard.${key}`)}
            >
              <h2>{t(`dashboard.${key}`)}</h2>
              <p>{t("dashboard.unavailable")}</p>
            </section>
          ))}
        </div>
      </div>
    </PageFrame>
  );
}
