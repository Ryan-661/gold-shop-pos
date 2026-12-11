import { OwnerSessionProvider } from "./OwnerSession";
import { lazy, Suspense, useEffect } from "react";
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
import type { RecordListKind } from "./RecordListPage";
import { PageFrame } from "./PageFrame";
import { appRoutes } from "./routes";
import { DisplayPreferencesProvider } from "./DisplayPreferences";

const DashboardPage = lazy(() =>
  import("./DashboardPage").then((module) => ({
    default: module.DashboardPage,
  })),
);
const StocktakingPage = lazy(() =>
  import("./StocktakingPage").then((module) => ({
    default: module.StocktakingPage,
  })),
);
const PawnOverviewPage = lazy(() =>
  import("./PawnDeskPage").then((module) => ({
    default: module.PawnDeskPage,
  })),
);
const OwnerCorrectionsPage = lazy(() =>
  import("./OwnerCorrectionsPage").then((module) => ({
    default: module.OwnerCorrectionsPage,
  })),
);
const DailyBooksPage = lazy(() =>
  import("./DailyBooksPage").then((module) => ({
    default: module.DailyBooksPage,
  })),
);
const RecordListPage = lazy(() =>
  import("./RecordListPage").then((module) => ({
    default: module.RecordListPage,
  })),
);
const RecordDetailPage = lazy(() =>
  import("./RecordDetailPage").then((module) => ({
    default: module.RecordDetailPage,
  })),
);
const PlaceholderPage = lazy(() =>
  import("./PlaceholderPage").then((module) => ({
    default: module.PlaceholderPage,
  })),
);
const JewelryPricePreviewPage = lazy(() =>
  import("./JewelryPricePreviewPage").then((module) => ({
    default: module.JewelryPricePreviewPage,
  })),
);
const DisplaySettingsPage = lazy(() =>
  import("./DisplaySettingsPage").then((module) => ({
    default: module.DisplaySettingsPage,
  })),
);
const GoldRatesPage = lazy(() =>
  import("./GoldRatesPage").then((module) => ({
    default: module.GoldRatesPage,
  })),
);
const InventoryListPage = lazy(() =>
  import("./InventoryListPage").then((module) => ({
    default: module.InventoryListPage,
  })),
);
const InventoryRegisterPage = lazy(() =>
  import("./InventoryRegisterPage").then((module) => ({
    default: module.InventoryRegisterPage,
  })),
);
const InventoryDetailPage = lazy(() =>
  import("./InventoryDetailPage").then((module) => ({
    default: module.InventoryDetailPage,
  })),
);

const GoldExchangePage = lazy(() =>
  import("./GoldExchangePage").then((module) => ({
    default: module.GoldExchangePage,
  })),
);
const CustomerBuybackPage = lazy(() =>
  import("./CustomerBuybackPage").then((module) => ({
    default: module.CustomerBuybackPage,
  })),
);
const JewelryCheckoutPage = lazy(() =>
  import("./JewelryCheckoutPage").then((module) => ({
    default: module.JewelryCheckoutPage,
  })),
);
const JewelrySaleHistoryPage = lazy(() =>
  import("./JewelrySaleHistoryPage").then((module) => ({
    default: module.JewelrySaleHistoryPage,
  })),
);
const CustomersPage = lazy(() =>
  import("./CustomersPage").then((module) => ({
    default: module.CustomersPage,
  })),
);
const ReportsPage = lazy(() =>
  import("./ReportsPage").then((module) => ({
    default: module.ReportsPage,
  })),
);
const ShopExpensesPage = lazy(() =>
  import("./ShopExpensesPage").then((module) => ({
    default: module.ShopExpensesPage,
  })),
);
function RouteLoading() {
  const { t } = useTranslation();
  return (
    <PageFrame title={t("app.title")}>
      <div className="page-container" aria-busy="true">
        <progress aria-label={t("app.title")} />
      </div>
    </PageFrame>
  );
}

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
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route path="/corrections" element={<OwnerCorrectionsPage />} />
            <Route path="/daily-books" element={<DailyBooksPage />} />
            <Route path="/checkout" element={<JewelryCheckoutPage />} />
            <Route path="/sale-history" element={<JewelrySaleHistoryPage />} />
            <Route
              path="/sale-history/:id"
              element={<JewelrySaleHistoryPage />}
            />
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/inventory/:id" element={<InventoryDetailPage />} />
            <Route path="/inventory/new" element={<InventoryRegisterPage />} />
            <Route path="/stocktaking" element={<StocktakingPage />} />
            <Route path="/customers/:id" element={<CustomersPage />} />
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
                  ) : route.labelKey === "exchange" ? (
                    <GoldExchangePage />
                  ) : route.labelKey === "buyGold" ? (
                    <CustomerBuybackPage />
                  ) : route.labelKey === "sales" ? (
                    <JewelryPricePreviewPage />
                  ) : route.labelKey === "settings" ? (
                    <DisplaySettingsPage />
                  ) : route.labelKey === "rates" ? (
                    <GoldRatesPage />
                  ) : route.labelKey === "pawn" ? (
                    <PawnOverviewPage />
                  ) : route.labelKey === "inventory" ? (
                    <InventoryListPage />
                  ) : route.labelKey === "customers" ? (
                    <CustomersPage />
                  ) : route.labelKey === "reports" ? (
                    <ReportsPage mode="reports" />
                  ) : route.labelKey === "payments" ? (
                    <ReportsPage mode="payments" />
                  ) : route.labelKey === "expenses" ? (
                    <ShopExpensesPage />
                  ) : route.labelKey === "suppliers" ? (
                    <RecordListPage kind={route.labelKey as RecordListKind} />
                  ) : (
                    <PlaceholderPage route={route} />
                  )
                }
              />
            ))}
            <Route path="*" element={<PlaceholderPage />} />
          </Routes>
        </Suspense>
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
      <OwnerSessionProvider>
        <BrowserRouter>
          <DisplayPreferencesProvider>
            <AppLayout />
          </DisplayPreferencesProvider>
        </BrowserRouter>
      </OwnerSessionProvider>
    </IonApp>
  );
}
