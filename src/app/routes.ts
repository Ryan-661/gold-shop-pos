import type en from "../locales/en.json";

type NavigationKey = keyof typeof en.nav;

export interface AppRoute {
  readonly path: string;
  readonly labelKey: NavigationKey;
  readonly primary?: boolean;
}

export const appRoutes = [
  { path: "/dashboard", labelKey: "dashboard", primary: true },
  { path: "/sales", labelKey: "sales", primary: true },
  { path: "/buy-gold", labelKey: "buyGold" },
  { path: "/exchange", labelKey: "exchange" },
  { path: "/pawn", labelKey: "pawn", primary: true },
  { path: "/inventory", labelKey: "inventory", primary: true },
  { path: "/stocktaking", labelKey: "stocktaking" },
  { path: "/rates", labelKey: "rates" },
  { path: "/customers", labelKey: "customers" },
  { path: "/suppliers", labelKey: "suppliers" },
  { path: "/workshop", labelKey: "workshop" },
  { path: "/repairs", labelKey: "repairs" },
  { path: "/payments", labelKey: "payments" },
  { path: "/expenses", labelKey: "expenses" },
  { path: "/reports", labelKey: "reports" },
  { path: "/corrections", labelKey: "corrections" },
  { path: "/daily-books", labelKey: "dailyBooks" },
  { path: "/staff", labelKey: "staff" },
  { path: "/settings", labelKey: "settings" },
] as const satisfies readonly AppRoute[];
