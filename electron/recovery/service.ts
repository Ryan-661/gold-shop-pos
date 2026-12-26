import { captureCountCommand } from "../../src/core/stocktaking.js";
import { StocktakingStore } from "../stocktaking/store.js";
import { GoldExchangeStore } from "../exchange/store.js";
import { CustomerBuybackStore } from "../buyback/store.js";
import { ShopProfileStore } from "../shopProfile/store.js";
import { ShopExpenseStore } from "../expenses/store.js";
import { MediaStore } from "../media/store.js";
import { writeLastBackupMarker } from "./backupMarker.js";
import { verifyPostingJournal } from "../posting/evidence.js";
import { disableRestoredPosting } from "../posting/store.js";
import { OwnerCorrectionsStore } from "../corrections/store.js";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  lstat,
  realpath,
  rename,
} from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import {
  SqliteConnection,
  type SqliteValue,
  type SqliteExecutor,
} from "../storage/sqlite.js";
import {
  applyMigrations,
  verifyMigrationHistory,
} from "../storage/migrations.js";
import {
  publishRecoveryArtifact,
  requireAbsent,
} from "../storage/recoveryArtifact.js";
import { APP_MIGRATIONS } from "../appMigrations.js";
import { GoldRateStore } from "../rates/store.js";
import { PawnStore } from "../pawn/store.js";
import { DailyBooksStore } from "../books/store.js";
import { InventoryStore, captureInventoryRequest } from "../inventory/store.js";
import {
  JewelrySaleStore,
  type SaleEvidenceProtection,
} from "../sales/store.js";
import {
  captureSaleCommand,
  saleFields,
  serializeSale,
} from "../../src/core/gold/jewelryCheckout.js";
import { instant, sameContent } from "../../src/core/gold/shopRateEvidence.js";
import { verifyOwnerCredential } from "../rates/credentials.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import {
  captureOwnerFingerprint,
  ownerFingerprint,
} from "./ownerFingerprint.js";
import {
  encryptArchive,
  decryptArchive,
  archiveLimit,
  RecoveryError,
  recoveryPassphrase,
} from "./archive.js";

// Fixed migration-owned identifiers only. Neither SQL nor paths come from the renderer.
const tables = [
  "rate_identity",
  "rate_publications",
  "rate_current",
  "rate_confirmations",
  "rate_audit",
  "rate_retries",
  "inventory_items",
  "inventory_registration_history",
  "inventory_registration_retries",
  "jewelry_sale_sequence",
  "jewelry_sales",
  "jewelry_sale_movements",
  "jewelry_sale_payments",
  "jewelry_sale_audit",
  "jewelry_sale_retries",
  "recovery_control",
  "recovery_audit",
  "pawn_sequence",
  "pawn_contracts",
  "pawn_events",
  "pawn_payments",
  "pawn_custody",
  "pawn_retries",
  "pawn_pending",
  "pawn_pending_resolutions",
  "book_pending",
  "book_events",
  "book_audit",
  "book_resolutions",
  "correction_pending",
  "correction_records",
  "correction_audit",
  "correction_resolutions",
  "correction_stock",
  "posting_control",
  "posting_requests",
  "posting_events",
  "buyback_sequence",
  "buyback_pending",
  "buyback_records",
  "buyback_payments",
  "buyback_holding",
  "buyback_audit",
  "buyback_resolutions",
  "exchange_pending",
  "exchange_records",
  "exchange_audit",
  "exchange_resolutions",
  "stocktaking_counts",
  "stocktaking_expected",
  "stocktaking_events",
  "stocktaking_retries",
  "shop_profile",
  "shop_profile_audit",
  "inventory_tag_sequence",
  "inventory_tags",
  "expense_sequence",
  "expense_pending",
  "shop_expenses",
  "expense_audit",
  "expense_resolutions",
  "media_attachments",
] as const;
const v15Tables = new Set<string>([
  "shop_profile",
  "shop_profile_audit",
  "inventory_tag_sequence",
  "inventory_tags",
  "expense_sequence",
  "expense_pending",
  "shop_expenses",
  "expense_audit",
  "expense_resolutions",
  "media_attachments",
]);
const protectedTables = new Set<string>([
  "exchange_pending",
  "exchange_records",
  "jewelry_sales",
  "jewelry_sale_payments",
  "pawn_contracts",
  "pawn_events",
  "pawn_payments",
  "pawn_pending",
  "book_pending",
  "book_events",
  "correction_pending",
  "correction_records",
  "posting_requests",
  "buyback_pending",
  "buyback_records",
  "buyback_payments",
  "buyback_holding",
  "expense_pending",
  "shop_expenses",
  "media_attachments",
]);
export const pendingKeys = [
  "pos-jewelry-sale-pending-v1",
  "gold-shop-pos:inventory-pending-v1",
  "pos-stocktaking-request-v1",
] as const;
export interface PendingBrowserState {
  readonly stocktaking?: string | null;
  readonly sale: string | null;
  readonly inventory: string | null;
}
export interface RecoverySummary {
  readonly branchId: string;
  readonly ownerFingerprint: string;
  readonly sales: number;
  readonly items: number;
  readonly nextCounter: string;
  readonly lastReference: string | null;
  readonly lastAtUtc: string | null;
  readonly pendingCount: number;
  readonly locked: boolean;
  readonly pawn?: ReturnType<PawnStore["verifyRecovery"]>;
  readonly stocktaking?: ReturnType<StocktakingStore["verifyRecovery"]>;
  readonly exchanges?: ReturnType<GoldExchangeStore["verifyRecovery"]>;
  readonly buybacks?: ReturnType<CustomerBuybackStore["verifyRecovery"]>;
  readonly corrections?: ReturnType<OwnerCorrectionsStore["verifyRecovery"]>;
  readonly books?: ReturnType<DailyBooksStore["verifyRecovery"]>;
  readonly posting?: Omit<
    ReturnType<typeof verifyPostingJournal>,
    "pendingIds"
  > & { readonly pendingCount: number };
}
type PortableCell =
  | null
  | string
  | { integer: string }
  | { bytes: string }
  | { protected: string };
type PortableTables = Record<string, PortableCell[][]>;
function archiveFields(
  value: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  )
    throw new RecoveryError();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (
    Reflect.ownKeys(descriptors).length !== names.length ||
    names.some(
      (name) =>
        !Object.hasOwn(descriptors, name) ||
        !Object.hasOwn(descriptors[name]!, "value"),
    )
  )
    throw new RecoveryError();
  return Object.fromEntries(
    names.map((name) => [name, descriptors[name]!.value]),
  );
}
// Match the reviewed migration columns explicitly; do not widen the adapter's PRAGMA permissions.
const tableColumns: Record<(typeof tables)[number], string> = {
  rate_identity:
    "singleton,branch_id,device_id,owner_id,salt,verifier,staff_active,device_active,membership_active,owner_active,created_at,clock_highwater,blocked_until",
  rate_publications: "id,purity_id,purpose,evidence",
  rate_current: "purity_id,purpose,publication_id,reference",
  rate_confirmations: "id,publication_id,evidence",
  rate_audit: "id,operation,actor_id,evidence",
  rate_retries: "id,publication_id,actor_id,payload,result,outcome",
  inventory_items:
    "id,lookup_code,branch_id,source,title,registered_at,evidence",
  inventory_registration_history:
    "id,item_id,actor_id,branch_id,device_id,evidence",
  inventory_registration_retries: "id,item_id,actor_id,payload,outcome",
  jewelry_sale_sequence: "singleton,next_counter",
  jewelry_sales: "id,branch_id,item_id,reference,counter,at_utc,evidence",
  jewelry_sale_movements: "item_id,sale_id,operation",
  jewelry_sale_payments: "sale_id,evidence",
  jewelry_sale_audit:
    "sale_id,retry_id,actor_id,device_id,branch_id,at_utc,payload_hash",
  jewelry_sale_retries: "id,sale_id,actor_id,payload_hash",
  recovery_control: "singleton,locked,archive_id,restored_at",
  recovery_audit: "id,operation,actor_id,evidence",
  pawn_sequence: "singleton,next_counter",
  pawn_contracts: "id,branch_id,reference,counter,at_utc,evidence",
  pawn_events:
    "id,contract_id,revision,actor_id,device_id,branch_id,at_utc,operation,evidence",
  pawn_payments: "event_id,evidence",
  pawn_custody: "event_id,contract_id,operation",
  pawn_retries: "id,event_id,actor_id,payload_hash",
  pawn_pending: "id,actor_id,branch_id,device_id,at_utc,payload_hash,evidence",
  pawn_pending_resolutions: "id,operation,event_id,actor_id,at_utc",
  correction_pending:
    "id,actor_id,branch_id,device_id,at_utc,payload_hash,evidence",
  correction_records:
    "id,retry_id,kind,target_id,revision,at_utc,actor_id,branch_id,device_id,evidence",
  correction_audit: "id,retry_id,payload_hash",
  correction_resolutions: "id,operation,record_id,actor_id,at_utc",
  correction_stock: "record_id,sale_id,item_id",
  book_pending: "id,actor_id,device_id,branch_id,at_utc,payload_hash,evidence",
  book_events:
    "id,date,revision,operation,at_utc,actor_id,device_id,branch_id,evidence",
  book_audit: "event_id,retry_id,payload_hash",
  book_resolutions: "id,operation,event_id,actor_id,at_utc",
  stocktaking_counts: "id,branch_id,actor_id,device_id,at_utc,baseline",
  stocktaking_expected: "count_id,item_id,evidence",
  stocktaking_events:
    "id,count_id,revision,actor_id,device_id,at_utc,operation,evidence",
  stocktaking_retries: "id,event_id,actor_id,payload",
  exchange_pending:
    "id,actor_id,branch_id,device_id,at_utc,payload_hash,evidence",
  exchange_records: "id,sale_id,buyback_id,at_utc,evidence",
  exchange_audit: "id,actor_id,payload_hash",
  exchange_resolutions: "id,operation,actor_id,at_utc",
  buyback_sequence: "singleton,next_counter",
  buyback_pending:
    "id,actor_id,branch_id,device_id,at_utc,payload_hash,evidence",
  buyback_records:
    "id,retry_id,reference,counter,branch_id,at_utc,linked_sale_id,evidence",
  buyback_payments: "record_id,evidence",
  buyback_holding: "id,record_id,ownership,state,evidence",
  buyback_audit: "record_id,retry_id,payload_hash",
  buyback_resolutions: "id,operation,record_id,actor_id,at_utc",
  posting_control: "singleton,evidence",
  posting_requests: "id,actor_id,payload_hash,evidence",
  posting_events: "id,request_id,at_utc,evidence",
  shop_profile:
    "singleton,revision,actor_id,device_id,branch_id,updated_at,evidence",
  shop_profile_audit:
    "id,revision,actor_id,device_id,branch_id,at_utc,evidence",
  inventory_tag_sequence: "singleton,next_counter",
  inventory_tags:
    "item_id,tag_code,source,counter,actor_id,branch_id,device_id,assigned_at",
  expense_sequence: "singleton,next_counter",
  expense_pending:
    "id,actor_id,branch_id,device_id,at_utc,payload_hash,evidence",
  shop_expenses:
    "id,retry_id,reference,counter,date,category_code,branch_id,actor_id,device_id,at_utc,evidence",
  expense_audit: "expense_id,retry_id,payload_hash",
  expense_resolutions: "id,operation,expense_id,actor_id,at_utc",
  media_attachments:
    "id,target_kind,target_id,revision,operation,content_hash,media_type,byte_size,at_utc,actor_id,device_id,branch_id,evidence",
};
const columns = (table: (typeof tables)[number]) =>
  tableColumns[table].split(",");
function boundedJson(text: unknown): unknown {
  if (typeof text !== "string" || Buffer.byteLength(text) > archiveLimit)
    throw new RecoveryError();
  return JSON.parse(text);
}
function cell(
  value: SqliteValue,
  protectedValue: boolean,
  protection: SaleEvidenceProtection,
): PortableCell {
  if (value === null || typeof value === "string") return value;
  if (typeof value === "bigint") return { integer: value.toString() };
  if (value instanceof Uint8Array)
    return protectedValue
      ? { protected: protection.open(value) }
      : { bytes: Buffer.from(value).toString("base64") };
  throw new RecoveryError(); // Current schemas contain no SQLite REAL values.
}
function value(
  input: PortableCell,
  protectedValue: boolean,
  protection: SaleEvidenceProtection,
): SqliteValue {
  if (input === null || typeof input === "string") {
    if (protectedValue) throw new RecoveryError();
    return input;
  }
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1
  )
    throw new RecoveryError();
  if (
    protectedValue &&
    "protected" in input &&
    typeof input.protected === "string"
  )
    return protection.seal(input.protected);
  if (
    !protectedValue &&
    "integer" in input &&
    typeof input.integer === "string" &&
    /^-?(0|[1-9][0-9]*)$/.test(input.integer)
  )
    return BigInt(input.integer);
  throw new RecoveryError();
}
function stores(
  db: SqliteConnection,
  protection: SaleEvidenceProtection,
  catalog: readonly (typeof APP_MIGRATIONS)[number][] = APP_MIGRATIONS,
) {
  const at = db.get(
    "SELECT clock_highwater FROM rate_identity WHERE singleton=1",
  )?.clock_highwater;
  instant(at);
  const clock = () => at as string;
  const rates = new GoldRateStore(db, clock, catalog);
  const inventory = new InventoryStore(db, rates.owner);
  const sales = new JewelrySaleStore(db, rates.owner, rates, protection, true);
  return { rates, inventory, sales };
}
/** Complete application evidence verification; does not migrate an input archive. */
function postingSummary(
  db: SqliteExecutor,
  protection: SaleEvidenceProtection,
) {
  const { pendingIds, ...summary } = verifyPostingJournal(db, protection);
  return { ...summary, pendingCount: pendingIds.length };
}
export function verifyRecoveryDatabase(
  db: SqliteConnection,
  protection: SaleEvidenceProtection,
  catalog: readonly (typeof APP_MIGRATIONS)[number][] = APP_MIGRATIONS,
) {
  if (
    verifyMigrationHistory(db, catalog) !== catalog.length ||
    db.get("PRAGMA integrity_check")?.integrity_check !== "ok" ||
    db.all("PRAGMA foreign_key_check").length
  )
    throw new RecoveryError();
  const includedTables = tables.filter(
    (t) =>
      (catalog.length >= 5 || !t.startsWith("pawn_")) &&
      (catalog.length >= 6 || !t.startsWith("book_")) &&
      (catalog.length >= 7 || !t.startsWith("correction_")) &&
      (catalog.length >= 8 || !t.startsWith("posting_")) &&
      (catalog.length >= 9 || !t.startsWith("buyback_")) &&
      (catalog.length >= 10 || !t.startsWith("exchange_")) &&
      (catalog.length >= 11 || !t.startsWith("stocktaking_")) &&
      (catalog.length >= 12 || !v15Tables.has(t)),
  );
  const known = new Set<string>([
    "_pos_migrations",
    ...includedTables,
    ...(catalog.length >= 8 ? ["posting_local_binding"] : []),
  ]);
  for (const row of db.all(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  ))
    if (
      typeof row.name !== "string" ||
      !known.has(row.name as (typeof tables)[number])
    )
      throw new RecoveryError();
  const { rates, inventory, sales } = stores(db, protection, catalog);
  const buybacks =
    catalog.length >= 9
      ? new CustomerBuybackStore(
          db,
          rates.owner,
          rates,
          sales,
          protection,
          true,
        )
      : undefined;
  const expenses =
    catalog.length >= 12
      ? new ShopExpenseStore(db, rates.owner, protection, true)
      : undefined;
  rates.verifyRecovery();
  const items = inventory.verifyRecovery(),
    saleSummary = sales.verifyRecovery();
  if (catalog.length >= 12) {
    new ShopProfileStore(db, rates.owner).verifyRecovery();
    expenses?.verifyRecovery();
    new MediaStore(db, rates.owner, protection).verifyRecovery();
  }
  const identity = rates.owner.identity();
  if (typeof identity?.branch_id !== "string") throw new RecoveryError();
  const control = db.get("SELECT * FROM recovery_control WHERE singleton=1");
  if (!control || (control.locked !== 0n && control.locked !== 1n))
    throw new RecoveryError();
  if (
    control.archive_id !== null &&
    !db.get(
      "SELECT id FROM recovery_audit WHERE id=? AND operation='restore'",
      [control.archive_id!],
    )
  )
    throw new RecoveryError();
  return {
    ...saleSummary,
    ...(catalog.length >= 11
      ? {
          stocktaking: new StocktakingStore(
            db,
            rates.owner,
            inventory,
          ).verifyRecovery(),
        }
      : {}),
    ...(catalog.length >= 10 && buybacks
      ? {
          exchanges: new GoldExchangeStore(
            db,
            rates.owner,
            sales,
            buybacks,
            protection,
            true,
          ).verifyRecovery(),
        }
      : {}),
    ...(buybacks ? { buybacks: buybacks.verifyRecovery() } : {}),
    ...(catalog.length >= 8 ? { posting: postingSummary(db, protection) } : {}),
    ...(catalog.length >= 7
      ? {
          corrections: new OwnerCorrectionsStore(
            db,
            rates.owner,
            sales,
            new PawnStore(db, rates.owner, protection, true),
            protection,
            true,
          ).verifyRecovery(),
        }
      : {}),
    ...(catalog.length >= 6
      ? {
          books: new DailyBooksStore(
            db,
            rates.owner,
            sales,
            new PawnStore(db, rates.owner, protection, true),
            protection,
            true,
            false,
            buybacks,
            expenses,
          ).verifyRecovery(),
        }
      : {}),
    ...(catalog.length >= 5
      ? {
          pawn: new PawnStore(
            db,
            rates.owner,
            protection,
            true,
          ).verifyRecovery(),
        }
      : {}),
    items,
    branchId: identity.branch_id,
    ownerFingerprint: ownerFingerprint(
      identity.branch_id,
      identity.owner_id,
      identity.salt,
      identity.verifier,
    ),
    locked: control.locked === 1n,
  };
}
function browserState(input: unknown) {
  const has =
    !!input && typeof input === "object" && Object.hasOwn(input, "stocktaking");
  const d = saleFields(
    input,
    has ? ["sale", "inventory", "stocktaking"] : ["sale", "inventory"],
  );
  const state = {
    sale: d.sale,
    inventory: d.inventory,
    stocktaking: has ? d.stocktaking : null,
  };
  for (const v of Object.values(state))
    if (v !== null && typeof v !== "string")
      throw new RecoveryError("recovery_continuity_required");
  return state as {
    sale: string | null;
    inventory: string | null;
    stocktaking: string | null;
  };
}
function capturePending(input: PendingBrowserState, sales: JewelrySaleStore) {
  const data = browserState(input);
  let sale = null,
    inventory = null;
  if (data.sale !== null) sale = sales.recoveryCommand(data.sale);
  if (data.inventory !== null) {
    if (
      typeof data.inventory !== "string" ||
      Buffer.byteLength(data.inventory) > 32768
    )
      throw new RecoveryError();
    inventory = captureInventoryRequest(JSON.parse(data.inventory));
  }
  const stocktaking =
    data.stocktaking === null
      ? null
      : captureCountCommand(boundedJson(data.stocktaking));
  return { sale, inventory, ...(stocktaking ? { stocktaking } : {}) };
}
function beforePawnInput(input: unknown) {
  return (
    !!input &&
    typeof input === "object" &&
    Object.hasOwn(input, "pawnNextCounter")
  );
}
export class ProtectedRecoveryService {
  #busy = false;
  constructor(
    readonly db: SqliteConnection,
    readonly rates: GoldRateStore,
    readonly protection: SaleEvidenceProtection,
    readonly profile: string,
    readonly stage: (
      code:
        | "authorize"
        | "snapshot"
        | "verify"
        | "serialize"
        | "encrypt"
        | "publish",
    ) => void = () => {},
  ) {}
  async backup(
    destination: string,
    ownerPassphrase: string,
    recoveryKey: string,
    pending: PendingBrowserState | (() => Promise<PendingBrowserState>),
  ): Promise<RecoverySummary> {
    if (this.#busy) throw new RecoveryError();
    const key = recoveryPassphrase(recoveryKey);
    if (key === ownerPassphrase) throw new RecoveryError();
    this.#busy = true;
    let maintenance = false,
      directory: string | undefined;
    try {
      this.stage("authorize");
      await this.rates.owner.run(
        "backup_profile",
        ownerPassphrase,
        () => undefined,
      );
      this.rates.owner.beginMaintenance();
      maintenance = true;
      const sourceSales = new JewelrySaleStore(
        this.db,
        this.rates.owner,
        this.rates,
        this.protection,
        true,
      );
      const drafts = capturePending(
        typeof pending === "function" ? await pending() : pending,
        sourceSales,
      );
      directory = await mkdtemp(path.join(tmpdir(), "pos-protected-snapshot-"));
      const snapshot = path.join(directory, "snapshot.sqlite");
      this.stage("snapshot");
      await this.db.backupTo(snapshot, APP_MIGRATIONS);
      const copy = new SqliteConnection(snapshot);
      let payload: string, summary: RecoverySummary;
      try {
        this.stage("verify");
        const checked = verifyRecoveryDatabase(copy, this.protection);
        summary = {
          ...checked,
          pendingCount:
            Number(drafts.sale !== null) +
            Number(drafts.inventory !== null) +
            Number(!!drafts.stocktaking),
        };
        const data: PortableTables = {};
        this.stage("serialize");
        for (const table of tables) {
          const names = columns(table);
          const rows = copy.all(`SELECT * FROM ${table} ORDER BY rowid`);
          if (rows.length > 100000) throw new RecoveryError();
          data[table] = rows.map((row) =>
            names.map((name) =>
              cell(
                row[name]!,
                protectedTables.has(table) && name === "evidence",
                this.protection,
              ),
            ),
          );
        }
        const createdAtUtc = new Date().toISOString();
        payload = JSON.stringify({
          version: "GOLD-PROTECTED-BACKUP-V9",
          archiveId: randomUUID(),
          createdAtUtc,
          migrations: copy
            .all("SELECT * FROM _pos_migrations")
            .map((row) => ({ ...row, version: String(row.version) })),
          data,
          pending: drafts,
          summary,
        });
      } finally {
        copy.close();
      }
      this.stage("encrypt");
      const encrypted = await encryptArchive(payload, key);
      this.rates.owner.sessions?.assertRequest();
      this.stage("publish");
      await publishRecoveryArtifact(
        destination,
        [path.join(this.profile, "rates-v1.sqlite")],
        async (temporary) => {
          await writeFile(temporary, encrypted, { flag: "wx", mode: 0o600 });
          if (
            (await decryptArchive(await readFile(temporary), key)) !== payload
          )
            throw new RecoveryError();
          this.rates.owner.sessions?.assertRequest();
          return {};
        },
      );
      try {
        writeLastBackupMarker(
          this.profile,
          new Date().toISOString(),
          "GOLD-PROTECTED-BACKUP-V9",
        );
      } catch {
        // Marker is an advisory UI reminder only; never fail a published backup.
      }
      return summary;
    } catch (error) {
      if (error instanceof AuthorizationDeniedError) throw error;
      throw new RecoveryError();
    } finally {
      try {
        if (directory) await rm(directory, { recursive: true, force: true });
      } finally {
        if (maintenance) this.rates.owner.endMaintenance();
        this.#busy = false;
      }
    }
  }
  status(): RecoverySummary {
    const summary = verifyRecoveryDatabase(this.db, this.protection);
    return { ...summary, pendingCount: this.pendingCount() };
  }
  pendingCount(): number {
    const pending = this.db.get(
      "SELECT evidence FROM recovery_audit WHERE operation='restore' ORDER BY rowid DESC LIMIT 1",
    )?.evidence;
    if (pending === undefined) return 0;
    const data = saleFields(boundedJson(pending), [
      "archiveId",
      "restoredAtUtc",
      "summary",
      "pendingCount",
    ]);
    if (
      typeof data.pendingCount !== "number" ||
      !Number.isInteger(data.pendingCount) ||
      data.pendingCount < 0 ||
      data.pendingCount > pendingKeys.length
    )
      throw new RecoveryError();
    return data.pendingCount;
  }
  /** Retain this encrypted manifest after installation. Its absence is not evidence of resolution. */
  async restoredPending(): Promise<{
    state: PendingBrowserState;
    installed: boolean;
  } | null> {
    let found: { state: PendingBrowserState; installed: boolean } | null = null;
    for (const [name, installed] of [
      ["restored-pending-v1", false],
      ["restored-pending-installed-v1", true],
    ] as const) {
      const file = path.join(this.profile, name);
      let info;
      try {
        info = await lstat(file);
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "ENOENT"
        )
          continue;
        throw new RecoveryError("recovery_continuity_required");
      }
      if (
        found ||
        !info.isFile() ||
        info.isSymbolicLink() ||
        info.nlink !== 1 ||
        info.size > archiveLimit
      )
        throw new RecoveryError("recovery_continuity_required");
      const data = browserState(
        boundedJson(this.protection.open(await readFile(file))),
      );
      for (const key of ["sale", "inventory"] as const)
        if (data[key] !== null && typeof data[key] !== "string")
          throw new RecoveryError("recovery_continuity_required");
      const state = data as unknown as PendingBrowserState;
      if (
        Number(state.sale !== null) +
          Number(state.inventory !== null) +
          Number(!!state.stocktaking) !==
        this.pendingCount()
      )
        throw new RecoveryError("recovery_continuity_required");
      found = { state, installed };
    }
    if (
      !found &&
      this.db.get("SELECT archive_id FROM recovery_control WHERE singleton=1")
        ?.archive_id !== null
    )
      throw new RecoveryError("recovery_continuity_required");
    return found;
  }
  /** Complete history is verified by status(); exact committed retries are the only resolution evidence. */
  assertPendingPreserved(
    expected: PendingBrowserState,
    observed: unknown,
    tx: SqliteExecutor = this.db,
  ) {
    const current = browserState(observed);
    for (const kind of ["sale", "inventory"] as const)
      if (current[kind] !== null && typeof current[kind] !== "string")
        throw new RecoveryError("recovery_continuity_required");
    const drafts = capturePending(
      expected,
      new JewelrySaleStore(
        this.db,
        this.rates.owner,
        this.rates,
        this.protection,
        true,
      ),
    );
    const owner = this.rates.owner.identity(tx)?.owner_id;
    if (drafts.stocktaking) {
      const command = drafts.stocktaking,
        row = tx.get(
          "SELECT r.*,e.count_id,e.operation FROM stocktaking_retries r JOIN stocktaking_events e ON e.id=r.event_id WHERE r.id=?",
          [command.retryId],
        );
      if (row) {
        if (
          row.actor_id !== owner ||
          row.payload !== JSON.stringify(command) ||
          row.operation !== command.operation ||
          (command.operation !== "start" && row.count_id !== command.countId)
        )
          throw new RecoveryError("recovery_continuity_required");
      } else if (current.stocktaking !== expected.stocktaking)
        throw new RecoveryError("recovery_continuity_required");
    }
    for (const kind of ["sale", "inventory"] as const) {
      const command = drafts[kind];
      if (command === null) continue;
      const retry = tx.get(
        kind === "sale"
          ? "SELECT * FROM jewelry_sale_retries WHERE id=?"
          : "SELECT * FROM inventory_registration_retries WHERE id=?",
        [command.retryId],
      );
      if (retry) {
        if (
          retry.actor_id !== owner ||
          (kind === "sale"
            ? retry.payload_hash !==
              createHash("sha256").update(serializeSale(command)).digest("hex")
            : retry.payload !== JSON.stringify(command))
        )
          throw new RecoveryError("recovery_continuity_required");
      } else if (current[kind] !== expected[kind]) {
        throw new RecoveryError("recovery_continuity_required");
      }
    }
  }
  async confirm(
    input: unknown,
    credential: string,
    observed?: PendingBrowserState,
  ): Promise<RecoverySummary> {
    const stocktakingStore = new StocktakingStore(
      this.db,
      this.rates.owner,
      new InventoryStore(this.db, this.rates.owner),
    );
    const capturedBrowser = browserState(
      observed ?? { sale: null, inventory: null },
    );
    const observedState = {
      sale: capturedBrowser.sale,
      inventory: capturedBrowser.inventory,
      stocktaking: capturedBrowser.stocktaking,
    };
    const stocktakingEvidenceSupplied =
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "stocktakingCounts");
    const exchangeEvidenceSupplied =
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "exchangeCount");
    const buybackEvidenceSupplied =
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "buybackNextCounter");
    const pawnEvidenceSupplied = beforePawnInput(input);
    const correctionEvidenceSupplied =
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "correctionEvents");
    const bookEvidenceSupplied =
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "bookEvents");
    const data = saleFields(input, [
      "lastReference",
      "lastAtUtc",
      "nextCounter",
      "complete",
      "pendingReviewed",
      ...(exchangeEvidenceSupplied ? ["exchangeCount", "exchangeLastId"] : []),
      ...(stocktakingEvidenceSupplied
        ? ["stocktakingCounts", "stocktakingEvents"]
        : []),
      ...(buybackEvidenceSupplied
        ? [
            "buybackCount",
            "buybackLastReference",
            "buybackLastAtUtc",
            "buybackNextCounter",
          ]
        : []),
      ...(correctionEvidenceSupplied
        ? ["correctionEvents", "correctionLastAtUtc"]
        : []),
      ...(bookEvidenceSupplied ? ["bookEvents", "bookLastAtUtc"] : []),
      ...(pawnEvidenceSupplied
        ? [
            "pawnLastReference",
            "pawnLastAtUtc",
            "pawnNextCounter",
            "pawnEvents",
            "pawnLastEventAtUtc",
          ]
        : []),
    ]);
    if (data.complete !== true || data.pendingReviewed !== true)
      throw new RecoveryError("recovery_continuity_required");
    const before = this.status();
    if (
      before.corrections &&
      (before.corrections.events > 0 || before.corrections.pendingCount > 0) &&
      !correctionEvidenceSupplied
    )
      throw new RecoveryError("recovery_continuity_required");
    if (
      before.books &&
      (before.books.events > 0 || before.books.pendingCount > 0) &&
      !bookEvidenceSupplied
    )
      throw new RecoveryError("recovery_continuity_required");
    if (
      before.buybacks &&
      (before.buybacks.count > 0 || before.buybacks.pendingCount > 0) &&
      !buybackEvidenceSupplied
    )
      throw new RecoveryError("recovery_continuity_required");
    if (
      before.exchanges &&
      (before.exchanges.count > 0 || before.exchanges.pendingCount > 0) &&
      !exchangeEvidenceSupplied
    )
      throw new RecoveryError("recovery_continuity_required");
    if (
      before.stocktaking &&
      before.stocktaking.counts > 0 &&
      !stocktakingEvidenceSupplied
    )
      throw new RecoveryError("recovery_continuity_required");
    const pawnFieldsRequired =
      !!before.pawn &&
      (before.pawn.contracts > 0 ||
        before.pawn.pendingCount > 0 ||
        before.pawn.events !== "0");
    if (pawnFieldsRequired && !pawnEvidenceSupplied)
      throw new RecoveryError("recovery_continuity_required");
    const pending = await this.restoredPending();
    if (pending && !pending.installed)
      throw new RecoveryError("recovery_continuity_required");
    if (pending) this.assertPendingPreserved(pending.state, observedState);
    return this.rates.owner.run(
      "confirm_recovery_continuity",
      credential,
      (tx, actor, at) => {
        if (
          before.posting &&
          !sameContent(before.posting, postingSummary(tx, this.protection))
        )
          throw new RecoveryError("recovery_continuity_required");
        if (before.corrections) {
          const salesHere = new JewelrySaleStore(
              this.db,
              this.rates.owner,
              this.rates,
              this.protection,
              true,
            ),
            current = new OwnerCorrectionsStore(
              this.db,
              this.rates.owner,
              salesHere,
              new PawnStore(this.db, this.rates.owner, this.protection, true),
              this.protection,
              true,
            ).verifyRecovery(tx);
          if (
            !sameContent(current, before.corrections) ||
            (correctionEvidenceSupplied &&
              (data.correctionEvents !== String(current.events) ||
                data.correctionLastAtUtc !== current.lastAtUtc))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (before.stocktaking) {
          const current = stocktakingStore.verifyRecovery(tx);
          if (
            !sameContent(current, before.stocktaking) ||
            (stocktakingEvidenceSupplied &&
              (data.stocktakingCounts !== String(current.counts) ||
                data.stocktakingEvents !== current.events))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (before.exchanges) {
          const s = new JewelrySaleStore(
              this.db,
              this.rates.owner,
              this.rates,
              this.protection,
              true,
            ),
            b = new CustomerBuybackStore(
              this.db,
              this.rates.owner,
              this.rates,
              s,
              this.protection,
              true,
            ),
            current = new GoldExchangeStore(
              this.db,
              this.rates.owner,
              s,
              b,
              this.protection,
              true,
            ).verifyRecovery(tx);
          if (
            !sameContent(current, before.exchanges) ||
            (exchangeEvidenceSupplied &&
              (data.exchangeCount !== String(current.count) ||
                data.exchangeLastId !== current.lastId))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (before.buybacks) {
          const current = new CustomerBuybackStore(
            this.db,
            this.rates.owner,
            this.rates,
            new JewelrySaleStore(
              this.db,
              this.rates.owner,
              this.rates,
              this.protection,
              true,
            ),
            this.protection,
            true,
          ).verifyRecovery(tx);
          if (
            !sameContent(current, before.buybacks) ||
            (buybackEvidenceSupplied &&
              (data.buybackCount !== String(current.count) ||
                data.buybackLastReference !== current.lastReference ||
                data.buybackLastAtUtc !== current.lastAtUtc ||
                data.buybackNextCounter !== current.nextCounter))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (before.books) {
          const salesHere = new JewelrySaleStore(
              this.db,
              this.rates.owner,
              this.rates,
              this.protection,
              true,
            ),
            books = new DailyBooksStore(
              this.db,
              this.rates.owner,
              salesHere,
              new PawnStore(this.db, this.rates.owner, this.protection, true),
              this.protection,
              true,
              false,
              new CustomerBuybackStore(
                this.db,
                this.rates.owner,
                this.rates,
                salesHere,
                this.protection,
                true,
              ),
              new ShopExpenseStore(
                this.db,
                this.rates.owner,
                this.protection,
                true,
              ),
            );
          const current = books.verifyRecovery(tx);
          if (
            !sameContent(current, before.books) ||
            (bookEvidenceSupplied &&
              (data.bookEvents !== String(current.events) ||
                data.bookLastAtUtc !== current.lastAtUtc))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (pending)
          this.assertPendingPreserved(pending.state, observedState, tx);
        if (before.pawn) {
          const currentPawn = new PawnStore(
            this.db,
            this.rates.owner,
            this.protection,
            true,
          ).verifyRecovery(tx);
          if (
            !sameContent(currentPawn, before.pawn) ||
            (pawnEvidenceSupplied &&
              (data.pawnLastReference !== currentPawn.lastReference ||
                data.pawnLastAtUtc !== currentPawn.lastAtUtc ||
                data.pawnNextCounter !== currentPawn.nextCounter ||
                data.pawnEvents !== currentPawn.events ||
                data.pawnLastEventAtUtc !== currentPawn.lastEventAtUtc))
          )
            throw new RecoveryError("recovery_continuity_required");
        }
        if (
          !before.locked ||
          data.lastReference !== before.lastReference ||
          data.lastAtUtc !== before.lastAtUtc ||
          data.nextCounter !== before.nextCounter ||
          tx.get(
            "SELECT next_counter FROM jewelry_sale_sequence WHERE singleton=1",
          )?.next_counter !== before.nextCounter ||
          tx.get("SELECT locked FROM recovery_control WHERE singleton=1")
            ?.locked !== 1n
        )
          throw new RecoveryError("recovery_continuity_required");
        tx.run("INSERT INTO recovery_audit VALUES(?,?,?,?)", [
          randomUUID(),
          "confirm_continuity",
          actor.staffId,
          JSON.stringify({ ...data, atUtc: at, branchId: actor.branchId }),
        ]);
        tx.run("UPDATE recovery_control SET locked=0 WHERE singleton=1");
        return { ...before, locked: false };
      },
    );
  }
}

/** Supervised trusted path only. Source archive stays read-only; target must not exist. */
export async function restoreProtectedArchive(
  archive: string,
  destination: string,
  key: string,
  ownerPassphrase: string,
  protection: SaleEvidenceProtection,
  trustedOwnerFingerprint: string,
  stage: (code: "import" | "verify" | "lock" | "publish") => void = () => {},
  syntheticTarget = false,
): Promise<RecoverySummary> {
  recoveryPassphrase(key);
  const expectedOwner = captureOwnerFingerprint(trustedOwnerFingerprint);
  const info = await lstat(archive);
  if (!info.isFile() || info.nlink !== 1 || info.size > archiveLimit)
    throw new RecoveryError();
  const source = await realpath(archive),
    parent = await realpath(path.dirname(destination));
  if (
    !path.isAbsolute(destination) ||
    !/^[a-zA-Z0-9_-]+$/.test(path.basename(destination))
  )
    throw new RecoveryError();
  const target = path.join(parent, path.basename(destination));
  await requireAbsent(target);
  const content = archiveFields(
    boundedJson(await decryptArchive(await readFile(source), key)),
    [
      "version",
      "archiveId",
      "createdAtUtc",
      "migrations",
      "data",
      "pending",
      "summary",
    ],
  );
  if (
    (content.version !== "GOLD-PROTECTED-BACKUP-V1" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V2" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V3" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V4" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V5" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V6" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V7" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V8" &&
      content.version !== "GOLD-PROTECTED-BACKUP-V9") ||
    typeof content.archiveId !== "string" ||
    !/^[0-9a-f-]{36}$/.test(content.archiveId)
  )
    throw new RecoveryError();
  instant(content.createdAtUtc);
  const legacy = content.version === "GOLD-PROTECTED-BACKUP-V1";
  const head = legacy
    ? 4
    : content.version === "GOLD-PROTECTED-BACKUP-V2"
      ? 5
      : content.version === "GOLD-PROTECTED-BACKUP-V3"
        ? 6
        : content.version === "GOLD-PROTECTED-BACKUP-V4"
          ? 7
          : content.version === "GOLD-PROTECTED-BACKUP-V5"
            ? 8
            : content.version === "GOLD-PROTECTED-BACKUP-V6"
              ? 9
              : content.version === "GOLD-PROTECTED-BACKUP-V7"
                ? 10
                : content.version === "GOLD-PROTECTED-BACKUP-V8"
                  ? 11
                  : 12;
  const archiveCatalog = APP_MIGRATIONS.slice(0, head);
  const archiveTables = tables.filter(
    (t) =>
      (head >= 5 || !t.startsWith("pawn_")) &&
      (head >= 6 || !t.startsWith("book_")) &&
      (head >= 7 || !t.startsWith("correction_")) &&
      (head >= 8 || !t.startsWith("posting_")) &&
      (head >= 9 || !t.startsWith("buyback_")) &&
      (head >= 10 || !t.startsWith("exchange_")) &&
      (head >= 11 || !t.startsWith("stocktaking_")) &&
      (head >= 12 || !v15Tables.has(t)),
  );
  const data = archiveFields(content.data, archiveTables);
  const identity = data.rate_identity;
  if (
    !Array.isArray(identity) ||
    identity.length !== 1 ||
    !Array.isArray(identity[0]) ||
    identity[0].length !== 13
  )
    throw new RecoveryError();
  // Never trust a verifier solely because it arrived in a backup-key-authenticated archive.
  // This anchor must come from the owner's independently retained source-profile fingerprint.
  if (
    ownerFingerprint(
      identity[0][1],
      identity[0][3],
      identity[0][4],
      identity[0][5],
    ) !== expectedOwner
  )
    throw new AuthorizationDeniedError();
  if (
    !(await verifyOwnerCredential(
      ownerPassphrase,
      identity[0][4],
      identity[0][5],
    ))
  )
    throw new AuthorizationDeniedError();
  for (const index of [6, 7, 8, 9])
    if (value(identity[0][index] as PortableCell, false, protection) !== 1n)
      throw new AuthorizationDeniedError();
  const directory = await mkdtemp(path.join(parent, ".pos-restore-"));
  let db: SqliteConnection | undefined;
  try {
    db = new SqliteConnection(path.join(directory, "rates-v1.sqlite"));
    applyMigrations(db, archiveCatalog);
    const expected = db
      .all("SELECT * FROM _pos_migrations")
      .map((row) => ({ ...row, version: String(row.version) }));
    if (
      !Array.isArray(content.migrations) ||
      content.migrations.length !== expected.length ||
      expected.some(
        (entry, index) =>
          !sameContent(entry, (content.migrations as unknown[])[index]),
      )
    )
      throw new RecoveryError();
    const hasStocktaking =
      !!content.pending &&
      typeof content.pending === "object" &&
      Object.hasOwn(content.pending, "stocktaking");
    const pending = saleFields(
      content.pending,
      hasStocktaking
        ? ["sale", "inventory", "stocktaking"]
        : ["sale", "inventory"],
    );
    if (head < 11 && hasStocktaking) throw new RecoveryError();
    const pendingStocktaking = hasStocktaking
      ? captureCountCommand(pending.stocktaking)
      : null;
    const pendingSale =
      pending.sale === null ? null : captureSaleCommand(pending.sale);
    const pendingInventory =
      pending.inventory === null
        ? null
        : captureInventoryRequest(pending.inventory);
    stage("import");
    const columnNames = Object.fromEntries(
      archiveTables.map((table) => [table, columns(table)]),
    );
    db.transaction((tx) => {
      for (const table of archiveTables) {
        const names = columnNames[table]!,
          rows = data[table];
        if (!Array.isArray(rows) || rows.length > 100000)
          throw new RecoveryError();
        if (
          table === "jewelry_sale_sequence" ||
          table === "recovery_control" ||
          table === "posting_control" ||
          table === "pawn_sequence" ||
          table === "buyback_sequence" ||
          table === "inventory_tag_sequence" ||
          table === "expense_sequence"
        ) {
          if (rows.length !== 1) throw new RecoveryError();
          const row = rows[0];
          if (!Array.isArray(row) || row.length !== names.length)
            throw new RecoveryError();
          const decoded = row.map((v: PortableCell, index: number) =>
            value(
              v,
              protectedTables.has(table) && names[index] === "evidence",
              protection,
            ),
          );
          if (decoded[0] !== 1n) throw new RecoveryError();
          tx.run(
            `UPDATE ${table} SET ${names
              .slice(1)
              .map((name) => `${name}=?`)
              .join(",")} WHERE singleton=1`,
            decoded.slice(1),
          );
        } else
          for (const row of rows) {
            if (!Array.isArray(row) || row.length !== names.length)
              throw new RecoveryError();
            tx.run(
              `INSERT INTO ${table} (${names.join(",")}) VALUES(${names.map(() => "?").join(",")})`,
              row.map((v: PortableCell, index: number) =>
                value(
                  v,
                  protectedTables.has(table) && names[index] === "evidence",
                  protection,
                ),
              ),
            );
          }
      }
    });
    stage("verify");
    let summary = {
      ...verifyRecoveryDatabase(db, protection, archiveCatalog),
      pendingCount:
        Number(pendingSale !== null) +
        Number(pendingInventory !== null) +
        Number(pendingStocktaking !== null),
    };
    if (!sameContent(summary, content.summary)) throw new RecoveryError();
    // Validate the old archive/history first. Only this fresh operation-owned target is upgraded.
    if (head < APP_MIGRATIONS.length) {
      applyMigrations(db, APP_MIGRATIONS);
      summary = {
        ...verifyRecoveryDatabase(db, protection),
        pendingCount: summary.pendingCount,
      };
    }
    const at = new Date().toISOString();
    stage("lock");
    db.transaction((tx) => {
      disableRestoredPosting(
        tx,
        content.archiveId as string,
        at,
        syntheticTarget,
        head >= 8,
      );
      tx.run(
        "UPDATE recovery_control SET locked=1,archive_id=?,restored_at=? WHERE singleton=1",
        [content.archiveId as string, at],
      );
      tx.run("INSERT INTO recovery_audit VALUES(?,'restore',?,?)", [
        content.archiveId as string,
        String(tx.get("SELECT owner_id FROM rate_identity")!.owner_id),
        JSON.stringify({
          archiveId: content.archiveId,
          restoredAtUtc: at,
          summary,
          pendingCount: summary.pendingCount,
        }),
      ]);
    });
    summary = {
      ...verifyRecoveryDatabase(db, protection),
      pendingCount: summary.pendingCount,
    };
    db.close();
    db = undefined;
    const pendingText = JSON.stringify({
      ...(pendingStocktaking
        ? { stocktaking: JSON.stringify(pendingStocktaking) }
        : {}),
      sale: pendingSale
        ? Buffer.from(
            protection.seal(
              serializeSale({
                version: "SALE-PENDING-V1",
                command: pendingSale,
              }),
            ),
          ).toString("base64")
        : null,
      inventory: pendingInventory ? JSON.stringify(pendingInventory) : null,
    });
    await writeFile(
      path.join(directory, "restored-pending-v1"),
      protection.seal(pendingText),
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(
      path.join(directory, "owner-enrolled-v1"),
      "local-owner-enrolled-v1\n",
      { flag: "wx", mode: 0o600 },
    );
    await requireAbsent(target);
    stage("publish");
    await rename(directory, target);
    return { ...summary, locked: true };
  } catch (error) {
    if (error instanceof AuthorizationDeniedError) throw error;
    throw new RecoveryError();
  } finally {
    db?.close();
    await rm(directory, { recursive: true, force: true });
  }
}
