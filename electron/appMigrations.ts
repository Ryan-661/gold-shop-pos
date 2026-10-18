import { RATE_MIGRATIONS } from "./rates/migrations.js";
import { INVENTORY_MIGRATION } from "./inventory/migrations.js";

/** Keep the applied rate migration bytes unchanged; append reviewed app schemas. */
export const APP_MIGRATIONS = [
  ...RATE_MIGRATIONS,
  INVENTORY_MIGRATION,
] as const;
