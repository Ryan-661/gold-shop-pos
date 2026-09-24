import { useEffect } from "react";
import {
  IonApp,
  IonContent,
  IonHeader,
  IonMenu,
  IonMenuToggle,
  IonSplitPane,
  IonToolbar,
} from "@ionic/react";
import { useTranslation } from "react-i18next";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  Route,
  Routes,
} from "react-router-dom";
import { PlaceholderPage } from "./PlaceholderPage";
import { RecordListPage, type RecordListKind } from "./RecordListPage";
import { DashboardPage } from "./DashboardPage";
import { PawnOverviewPage } from "./PawnOverviewPage";
import { RecordDetailPage } from "./RecordDetailPage";
import { appRoutes } from "./routes";

function AppLayout() {
  const { t, i18n } = useTranslation();

  useEffect(() => {
    document.documentElement.lang =
      i18n.resolvedLanguage === "my" ? "my" : "en";
    document.title = t("app.title");
  }, [i18n.resolvedLanguage, t]);

  return (
    <IonSplitPane contentId="main-content" when="(min-width: 900px)">
      <IonMenu contentId="main-content" menuId="main-menu" type="overlay">
        <IonHeader>
          <IonToolbar className="menu-toolbar">
            <div className="menu-brand">{t("app.title")}</div>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <nav aria-label={t("app.menu")} className="menu-links">
            {appRoutes.map((route) => (
              <IonMenuToggle key={route.path} autoHide={false}>
                <NavLink
                  to={route.path}
                  className={({ isActive }) =>
                    `menu-link${isActive ? " active" : ""}`
                  }
                >
                  {t(`nav.${route.labelKey}`)}
                </NavLink>
              </IonMenuToggle>
            ))}
          </nav>
        </IonContent>
      </IonMenu>
      <main id="main-content" className="main-content">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/inventory/:id"
            element={<RecordDetailPage kind="inventory" />}
          />
          <Route
            path="/customers/:id"
            element={<RecordDetailPage kind="customers" />}
          />
          <Route
            path="/suppliers/:id"
            element={<RecordDetailPage kind="suppliers" />}
          />
          {appRoutes.map((route) => (
            <Route
              key={route.path}
              path={route.path}
              element={
                route.labelKey === "dashboard" ? (
                  <DashboardPage />
                ) : route.labelKey === "pawn" ? (
                  <PawnOverviewPage />
                ) : route.labelKey === "inventory" ||
                  route.labelKey === "customers" ||
                  route.labelKey === "suppliers" ? (
                  <RecordListPage kind={route.labelKey as RecordListKind} />
                ) : (
                  <PlaceholderPage route={route} />
                )
              }
            />
          ))}
          <Route path="*" element={<PlaceholderPage />} />
        </Routes>
        <nav aria-label={t("app.menu")} className="mobile-bottom-nav">
          {appRoutes
            .filter((route) => "primary" in route && route.primary)
            .map((route) => (
              <NavLink
                key={route.path}
                to={route.path}
                className={({ isActive }) =>
                  `mobile-link${isActive ? " active" : ""}`
                }
              >
                {t(`nav.${route.labelKey}`)}
              </NavLink>
            ))}
        </nav>
      </main>
    </IonSplitPane>
  );
}

export function App() {
  return (
    <IonApp>
      <BrowserRouter>
        <AppLayout />
      </BrowserRouter>
    </IonApp>
  );
}
