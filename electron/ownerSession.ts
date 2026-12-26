import { AsyncLocalStorage } from "node:async_hooks";
import policy from "../src/config/owner-session-policy.json";
import { freezeInventory } from "../src/core/gold/inventoryRegistration.js";
import { saleData } from "../src/core/gold/jewelryCheckout.js";
import {
  AuthorizationDeniedError,
  type TrustedSession,
} from "../src/services/trustedAuthorization.js";
import type { SqliteRow } from "./storage/sqlite.js";
import type {
  OwnerLockReason,
  OwnerSessionState,
} from "../src/services/ownerSession.js";
import type { LocalOwnerOperation } from "./localOwner.js";
export interface OwnerProof {
  readonly before: SqliteRow;
  readonly session: TrustedSession;
}
type Operation =
  | LocalOwnerOperation
  | "backup_profile"
  | "confirm_recovery_continuity"
  | "restore_profile";
const channels: Readonly<Record<string, readonly Operation[]>> = {
  "pos-stocktaking:list": ["read_stocktaking"],
  "pos-stocktaking:detail": ["read_stocktaking"],
  "pos-stocktaking:recover": ["read_stocktaking"],
  "pos-stocktaking:write": ["write_stocktaking"],
  "pos-stocktaking:print": ["read_stocktaking"],
  "pos-rates:read": [],
  "pos-rates:history": [],
  "pos-inventory:list": [],
  "pos-inventory:detail": [],
  "pos-inventory:resolve": [],
  "pos-inventory:save-template": [],
  "pos-inventory:print-tags": [],
  "pos-shop-profile:read": [],
  "pos-shop-profile:save": ["write_shop_profile"],
  "pos-printers:read": [],
  "pos-printers:save": [],
  "pos-sale:review": [],
  "pos-sale:protect": [],
  "pos-buyback:review": [],
  "pos-exchange:review": [],
  "pos-rates:write": ["publish_shop_rate", "reconfirm_shop_rate"],
  "pos-inventory:register": ["register_inventory"],
  "pos-inventory:register-bulk": ["register_inventory_bulk"],
  "pos-export:csv": ["export_csv"],
  "pos-expenses:read": ["read_expenses"],
  "pos-expenses:prepare": ["write_expense"],
  "pos-expenses:commit": ["write_expense"],
  "pos-expenses:recover": ["read_expenses"],
  "pos-expenses:abandon": ["abandon_expense"],
  "pos-media:read": ["read_media"],
  "pos-media:attach": ["write_media"],
  "pos-media:remove": ["write_media"],
  "pos-sale:finalize": ["finalize_jewelry_sale"],
  "pos-sale:recover": ["read_jewelry_sales"],
  "pos-sale:history": ["read_jewelry_sales"],
  "pos-sale:detail": ["read_jewelry_sales"],
  "pos-sale:print": ["print_jewelry_sale"],
  "pos-pawn:list": ["read_pawns"],
  "pos-pawn:detail": ["read_pawns"],
  "pos-pawn:pending": ["read_pawns"],
  "pos-pawn:recover": ["read_pawns"],
  "pos-pawn:review": ["read_pawns"],
  "pos-pawn:prepare": ["prepare_pawn"],
  "pos-pawn:commit": ["commit_pawn"],
  "pos-pawn:abandon": ["abandon_pawn"],
  "pos-pawn:print": ["print_pawn"],
  "pos-books:read": ["read_books"],
  "pos-books:prepare": ["write_books"],
  "pos-books:commit": ["write_books"],
  "pos-books:recover": ["read_books"],
  "pos-books:abandon": ["abandon_books"],
  "pos-buyback:read": ["read_buybacks"],
  "pos-buyback:prepare": ["write_buyback"],
  "pos-buyback:commit": ["write_buyback"],
  "pos-buyback:recover": ["read_buybacks"],
  "pos-buyback:abandon": ["abandon_buyback"],
  "pos-buyback:print": ["print_buyback"],
  "pos-exchange:read": ["read_exchanges"],
  "pos-exchange:prepare": ["write_exchange"],
  "pos-exchange:commit": ["write_exchange"],
  "pos-exchange:recover": ["read_exchanges"],
  "pos-exchange:abandon": ["abandon_exchange"],
  "pos-exchange:print": ["print_exchange"],
  "pos-corrections:read": ["read_corrections"],
  "pos-corrections:prepare": ["write_corrections"],
  "pos-corrections:commit": ["write_corrections"],
  "pos-corrections:recover": ["read_corrections"],
  "pos-corrections:abandon": ["abandon_corrections"],
  "pos-operations:inspect": ["read_operations_desk"],
  "pos-recovery:inspect": ["read_jewelry_sales"],
  "pos-recovery:backup": ["backup_profile"],
  "pos-recovery:confirm": ["confirm_recovery_continuity"],
  "pos-recovery:restore": ["restore_profile"],
  "pos-posting:review": ["inspect_posting"],
  "pos-posting:prepare": ["prepare_posting"],
  "pos-posting:commit": ["change_posting"],
  "pos-posting:recover": ["inspect_posting"],
  "pos-posting:abandon": ["change_posting"],
  "pos-posting:activate-live": ["change_posting"],
  "pos-posting:deactivate-live": ["change_posting"],
};
const freshOperations: readonly Operation[] = [
  "publish_shop_rate",
  "register_inventory_bulk",
  "backup_profile",
  "confirm_recovery_continuity",
  "restore_profile",
  "prepare_posting",
  "change_posting",
];
const publicChannels = new Set([
  "pos-sale:enabled",
  "pos-pawn:status",
  "pos-posting:status",
  "pos-operations:readiness",
  "pos-recovery:restore",
  "pos-recovery:open",
]);
interface RequestScope {
  readonly channel: string;
  readonly generation: number;
  readonly publicRequest: boolean;
  proof?: OwnerProof;
  verifiedAt?: number;
  closed?: boolean;
}
export class OwnerSessions {
  #current: OwnerProof | undefined;
  #started = 0;
  #lastActivity = 0;
  #generation = 0;
  #reason: OwnerLockReason = "sign_in_required";
  readonly #context = new AsyncLocalStorage<RequestScope>();
  readonly #listeners = new Set<(state: OwnerSessionState) => void>();
  constructor(
    readonly profile: string,
    readonly windowId: number,
    readonly backend: {
      authenticate: (
        credential: string,
        lifetime: number,
      ) => Promise<OwnerProof>;
      validate: (proof: OwnerProof) => void;
      enrolled: () => boolean;
    },
    readonly clock: () => number = () => performance.now(),
    readonly limits = policy,
  ) {
    if (
      !profile ||
      !Number.isInteger(windowId) ||
      windowId < 1 ||
      limits.version !== "OWNER-SESSION-V1" ||
      ![
        limits.idleMilliseconds,
        limits.absoluteMilliseconds,
        limits.reauthenticationMilliseconds,
      ].every((n) => Number.isSafeInteger(n) && n > 0) ||
      limits.idleMilliseconds > limits.absoluteMilliseconds
    )
      throw new AuthorizationDeniedError();
  }
  onChanged(listener: (state: OwnerSessionState) => void) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
  #emit() {
    const s = this.status();
    for (const listener of this.#listeners) listener(s);
  }
  lock(reason: OwnerLockReason = "manual") {
    this.#current = undefined;
    this.#generation++;
    this.#reason = reason;
    this.#emit();
  }
  status(): OwnerSessionState {
    if (this.#current)
      try {
        this.assert();
      } catch {
        /* assert synchronously locks on expiry/revocation. */
      }
    return Object.freeze({
      active: !!this.#current,
      enrolled: this.backend.enrolled(),
      generation: this.#generation,
      reason: this.#reason,
      idleMilliseconds: this.limits.idleMilliseconds,
      absoluteMilliseconds: this.limits.absoluteMilliseconds,
    });
  }
  assert(): OwnerProof {
    const p = this.#current;
    if (!p) throw new AuthorizationDeniedError();
    const now = this.clock();
    const reason =
      now < this.#lastActivity
        ? "revoked"
        : now - this.#started >= this.limits.absoluteMilliseconds
          ? "absolute"
          : now - this.#lastActivity >= this.limits.idleMilliseconds
            ? "idle"
            : null;
    if (reason) {
      this.lock(reason);
      throw new AuthorizationDeniedError();
    }
    try {
      this.backend.validate(p);
    } catch {
      this.lock("revoked");
      throw new AuthorizationDeniedError();
    }
    return p;
  }
  async signIn(credential: string) {
    const generation = this.#generation;
    const p = await this.backend.authenticate(
      credential,
      this.limits.absoluteMilliseconds,
    );
    credential = "";
    if (generation !== this.#generation) throw new AuthorizationDeniedError();
    this.backend.validate(p);
    this.#current = p;
    this.#started = this.clock();
    this.#lastActivity = this.#started;
    this.#generation++;
    this.#reason = "sign_in_required";
    this.#emit();
    return this.status();
  }
  activity() {
    try {
      this.assert();
      this.#lastActivity = this.clock();
    } catch {
      /* User input never unlocks. */
    }
  }
  async request<T>(
    windowId: number,
    channel: string,
    input: unknown,
    work: (captured: unknown) => T | Promise<T>,
  ): Promise<T> {
    if (windowId !== this.windowId) throw new AuthorizationDeniedError();
    const publicRequest =
      !Object.hasOwn(channels, channel) ||
      (channel === "pos-recovery:restore" && !this.backend.enrolled());
    if (publicRequest && !publicChannels.has(channel))
      throw new AuthorizationDeniedError();
    if (!publicRequest) this.assert();
    // Reuse the supported bounded evidence copier (including encrypted sale
    // envelopes). Endpoint-specific validators still enforce their own limits.
    const captured =
      input === undefined ? undefined : freezeInventory(saleData(input));
    const scope: RequestScope = {
      channel,
      generation: this.#generation,
      publicRequest,
    };
    return this.#context.run(scope, async () => {
      try {
        const value = await work(captured);
        this.assertRequest();
        return value;
      } finally {
        scope.closed = true;
        delete scope.proof;
      }
    });
  }
  assertRequest() {
    const scope = this.#context.getStore();
    if (!scope || scope.closed || scope.generation !== this.#generation)
      throw new AuthorizationDeniedError();
    if (!scope.publicRequest) this.assert();
    if (
      scope.proof &&
      this.clock() - scope.verifiedAt! >=
        this.limits.reauthenticationMilliseconds
    )
      throw new AuthorizationDeniedError();
  }
  async proof(operation: Operation, credential: string): Promise<OwnerProof> {
    this.assertRequest();
    const scope = this.#context.getStore()!;
    if (!channels[scope.channel]?.includes(operation))
      throw new AuthorizationDeniedError();
    if (credential) {
      if (!scope.proof) {
        scope.proof = await this.backend.authenticate(
          credential,
          this.limits.reauthenticationMilliseconds,
        );
        credential = "";
        scope.verifiedAt = this.clock();
        this.assertRequest();
      }
    }
    if (freshOperations.includes(operation)) this.requireFresh();
    return scope.proof ?? this.assert();
  }
  requireFresh() {
    this.assertRequest();
    if (!this.#context.getStore()?.proof) throw new AuthorizationDeniedError();
  }
}
