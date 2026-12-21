import type en from "../locales/en.json";

type NavigationKey = keyof typeof en.nav;

export interface AppRoute {
  readonly path: string;
  readonly labelKey: NavigationKey;
  readonly primary?: boolean;
}

export const appRoutes = [
  { path: "/dashboard", labelKey: "dashboard", primary: true },
  { path: "/checkout", labelKey: "checkout", primary: true },
  { path: "/sale-history", labelKey: "saleHistory" },
  { path: "/sales", labelKey: "sales" },
  { path: "/buy-gold", labelKey: "buyGold" },
  { path: "/exchange", labelKey: "exchange" },
  { path: "/pawn", labelKey: "pawn", primary: true },
  { path: "/inventory", labelKey: "inventory", primary: true },
  { path: "/stocktaking", labelKey: "stocktaking" },
  { path: "/rates", labelKey: "rates" },
  { path: "/daily-books", labelKey: "dailyBooks" },
  { path: "/customers", labelKey: "customers" },
  { path: "/reports", labelKey: "reports" },
  { path: "/payments", labelKey: "payments" },
  { path: "/corrections", labelKey: "corrections" },
  { path: "/settings", labelKey: "settings" },
] as const satisfies readonly AppRoute[];
