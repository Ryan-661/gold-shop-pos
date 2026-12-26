import { EXCHANGE_MIGRATION } from "./exchange/migration.js";
import { STOCKTAKING_MIGRATION } from "./stocktaking/migration.js";
import { RATE_MIGRATIONS } from "./rates/migrations.js";
import { INVENTORY_MIGRATION } from "./inventory/migrations.js";
import { JEWELRY_SALE_MIGRATION } from "./sales/migrations.js";
import { RECOVERY_MIGRATION } from "./recovery/migration.js";
import { PAWN_MIGRATION } from "./pawn/migrations.js";
import { BOOK_MIGRATION } from "./books/migrations.js";
import { CORRECTION_MIGRATION } from "./corrections/migrations.js";
import { BUYBACK_MIGRATION } from "./buyback/migration.js";
import { POSTING_MIGRATION } from "./posting/migration.js";
import { V15_SHOP_FLOOR_MIGRATION } from "./v15Migration.js";

/** Keep the applied rate migration bytes unchanged; append reviewed app schemas. */
export const APP_MIGRATIONS = [
  ...RATE_MIGRATIONS,
  INVENTORY_MIGRATION,
  JEWELRY_SALE_MIGRATION,
  RECOVERY_MIGRATION,
  PAWN_MIGRATION,
  BOOK_MIGRATION,
  CORRECTION_MIGRATION,
  POSTING_MIGRATION,
  BUYBACK_MIGRATION,
  EXCHANGE_MIGRATION,
  STOCKTAKING_MIGRATION,
  V15_SHOP_FLOOR_MIGRATION,
] as const;
