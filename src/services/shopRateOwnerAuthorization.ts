import type { BranchId, StaffId } from "../core/common";
import type { AuthenticatedContext } from "./ports";
import {
  AuthorizationDeniedError,
  type SessionReferenceRequest,
  type TrustedAuthorizationService,
} from "./trustedAuthorization";

export type ShopRateOwnerOperation =
  "publish_shop_rate" | "reconfirm_shop_rate";

/** Requested bindings plus an opaque credential; no caller identity or grants. */
export interface ShopRateOwnerRequest extends SessionReferenceRequest {
  readonly operation: ShopRateOwnerOperation;
}

/** Engineering source contract only, not an owner provisioning workflow. */
export interface TrustedShopRateOwnerBinding {
  readonly staffId: StaffId;
  readonly branchId: BranchId;
  readonly active: boolean;
}

/** Injected by trusted application code; only synthetic tests supply it today. */
export interface TrustedShopRateOwnerSource {
  findOwnerBinding(branchId: BranchId): Promise<unknown>;
}

/** Neither a reusable permission token nor authority to publish or write. */
export interface ShopRateOwnerContext extends AuthenticatedContext {
  readonly scope: "shop_rate_owner_binding_only";
  readonly operation: ShopRateOwnerOperation;
}

function deny(): never {
  throw new AuthorizationDeniedError();
}

/** Local, exact-shape own-data validation; never read ordinary accessors. */
function fields(
  value: unknown,
  required: readonly string[],
): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    deny();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) deny();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (
      typeof key !== "string" ||
      !required.includes(key) ||
      !Object.hasOwn(descriptors, key)
    )
      deny();
    const descriptor = descriptors[key]!;
    if (!Object.hasOwn(descriptor, "value")) deny();
    result[key] = descriptor.value;
  }
  if (required.some((key) => !Object.hasOwn(result, key))) deny();
  return result;
}

function id(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.trim() !== value ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    })
  )
    deny();
  return value;
}

function requestCopy(value: unknown): ShopRateOwnerRequest {
  const data = fields(value, [
    "operation",
    "sessionReference",
    "branchId",
    "deviceId",
  ]);
  if (
    data.operation !== "publish_shop_rate" &&
    data.operation !== "reconfirm_shop_rate"
  )
    deny();
  return Object.freeze({
    operation: data.operation,
    sessionReference: id(data.sessionReference),
    branchId: id(data.branchId),
    deviceId: id(data.deviceId),
  });
}

function contextCopy(value: unknown): AuthenticatedContext {
  const data = fields(value, ["sessionId", "staffId", "branchId", "deviceId"]);
  return Object.freeze({
    sessionId: id(data.sessionId),
    staffId: id(data.staffId),
    branchId: id(data.branchId),
    deviceId: id(data.deviceId),
  });
}

function ownerCopy(value: unknown): TrustedShopRateOwnerBinding {
  const data = fields(value, ["staffId", "branchId", "active"]);
  if (data.active !== true) deny();
  return Object.freeze({
    staffId: id(data.staffId),
    branchId: id(data.branchId),
    active: true,
  });
}

/** Validates a supplied trusted binding; callers must establish its provenance. */
export function validateShopRateOwnerBinding(
  value: unknown,
  context: AuthenticatedContext,
): TrustedShopRateOwnerBinding {
  const owner = ownerCopy(value);
  if (owner.staffId !== context.staffId || owner.branchId !== context.branchId)
    deny();
  return owner;
}

/**
 * Disconnected narrow owner-binding check, not a publication/approval service.
 * Final authorization, retry lookup, reference/date checks and writes still need
 * an appropriate trusted consistency boundary; this check cannot close that race.
 */
export class ShopRateOwnerAuthorizationService {
  readonly #resolveSession: (
    request: SessionReferenceRequest,
  ) => Promise<AuthenticatedContext>;
  readonly #findOwnerBinding: (branchId: BranchId) => Promise<unknown>;

  constructor(
    sessions: TrustedAuthorizationService,
    owners: TrustedShopRateOwnerSource,
  ) {
    try {
      this.#resolveSession = sessions.resolveSession.bind(sessions);
      this.#findOwnerBinding = owners.findOwnerBinding.bind(owners);
    } catch {
      throw new AuthorizationDeniedError();
    }
  }

  async assertOwner(
    input: ShopRateOwnerRequest,
  ): Promise<ShopRateOwnerContext> {
    try {
      // Capture all public fields and operation before the first await.
      const request = requestCopy(input);
      const sessionRequest = Object.freeze({
        sessionReference: request.sessionReference,
        branchId: request.branchId,
        deviceId: request.deviceId,
      });
      const initial = contextCopy(await this.#resolveSession(sessionRequest));
      if (
        initial.branchId !== request.branchId ||
        initial.deviceId !== request.deviceId
      )
        deny();
      validateShopRateOwnerBinding(
        await this.#findOwnerBinding(request.branchId),
        initial,
      );
      // Fresh session/staff/device/membership checks after the asynchronous owner read.
      const final = contextCopy(await this.#resolveSession(sessionRequest));
      if (
        final.sessionId !== initial.sessionId ||
        final.staffId !== initial.staffId ||
        final.branchId !== initial.branchId ||
        final.deviceId !== initial.deviceId
      )
        deny();
      return Object.freeze({
        scope: "shop_rate_owner_binding_only",
        operation: request.operation,
        ...final,
      });
    } catch {
      // Do not forward credentials, source records, causes or underlying errors.
      throw new AuthorizationDeniedError();
    }
  }
}
