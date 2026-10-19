import { RATE_MIGRATIONS } from "./rates/migrations.js";
import { INVENTORY_MIGRATION } from "./inventory/migrations.js";
import { JEWELRY_SALE_MIGRATION } from "./sales/migrations.js";

/** Keep the applied rate migration bytes unchanged; append reviewed app schemas. */
export const APP_MIGRATIONS = [
  ...RATE_MIGRATIONS,
  INVENTORY_MIGRATION,
  JEWELRY_SALE_MIGRATION,
] as const;
