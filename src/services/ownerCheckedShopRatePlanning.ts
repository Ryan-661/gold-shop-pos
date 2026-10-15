import type {
  BranchId,
  DeviceId,
  RecordId,
  UtcTimestamp,
} from "../core/common";
import { definition, instant } from "../core/gold/shopRateEvidence";
import type { ShopRatePurpose } from "../core/gold/shopRateDay";
import {
  captureShopRatePublicationCommand,
  captureShopRatePublicationState,
  planShopRatePublication,
  type ShopRatePublicationPlan,
  type SyntheticShopRatePublicationCommand,
} from "../core/gold/shopRatePublicationPlan";
import {
  captureShopRateReconfirmationCommand,
  captureShopRateReconfirmationState,
  planShopRateReconfirmation,
  type ShopRateReconfirmationPlan,
  type SyntheticShopRateReconfirmationCommand,
} from "../core/gold/shopRateReconfirmationPlan";
import {
  type ShopRateOwnerAuthorizationService,
  type ShopRateOwnerContext,
  type ShopRateOwnerRequest,
} from "./shopRateOwnerAuthorization";
import { AuthorizationDeniedError } from "./trustedAuthorization";

type Command =
  SyntheticShopRatePublicationCommand | SyntheticShopRateReconfirmationCommand;
type Plan = ShopRatePublicationPlan | ShopRateReconfirmationPlan;

export interface ShopRatePlanningRequest<C extends Command> {
  readonly sessionReference: string;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly command: C;
}

/** Exact slot definition plus existing retry identity; never credentials or expected state. */
export interface ShopRatePlanningLookup {
  readonly branchId: BranchId;
  readonly purity: Readonly<ReturnType<typeof definition>>;
  readonly purpose: ShopRatePurpose;
  readonly retryId: RecordId;
}

/** Injected by trusted code. Only synthetic tests implement these reads today. */
export interface ShopRatePlanningStateReader {
  readPublication(lookup: ShopRatePlanningLookup): Promise<unknown>;
  readReconfirmation(lookup: ShopRatePlanningLookup): Promise<unknown>;
}

export interface OwnerCheckedShopRatePlan<P extends Plan> {
  readonly scope: "owner_checked_rate_planning_only";
  readonly owner: ShopRateOwnerContext;
  readonly plan: P;
}

/** No dependency message, credential, raw record or cause is forwarded. */
export class ShopRatePlanningSourceError extends Error {
  readonly code = "shop_rate_planning_source_failure";
  constructor() {
    super("shop_rate_planning_source_failure");
    this.name = "ShopRatePlanningSourceError";
  }
}

function deny(): never {
  throw new AuthorizationDeniedError();
}

/** Local boundary shapes only; commands/states use the existing planner captures. */
function fields(
  value: unknown,
  required: readonly string[],
): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    deny();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) deny();
  const result: Record<string, unknown> = Object.create(null);
  const descriptors = Object.getOwnPropertyDescriptors(value);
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
    !value ||
    value.trim() !== value ||
    Array.from(value).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    deny();
  return value;
}

/** Preserve known fixed state-validation contracts; redact unexpected capture failures too. */
function captureState<S>(value: unknown, capture: (value: unknown) => S): S {
  try {
    return capture(value);
  } catch (error) {
    let code: unknown;
    try {
      const descriptor =
        error instanceof Error
          ? Object.getOwnPropertyDescriptor(error, "message")
          : undefined;
      if (descriptor && Object.hasOwn(descriptor, "value"))
        code = descriptor.value;
    } catch {
      /* Uninspectable exceptions are redacted below. */
    }
    if (
      typeof code === "string" &&
      [
        "invalid_shop_rate_data",
        "invalid_shop_rate_plan_data",
        "invalid_shop_rate_quote",
        "invalid_shop_rate_instant",
        "invalid_shop_rate_publication_retry_result",
        "invalid_shop_rate_reconfirmation_retry_result",
      ].includes(code)
    )
      throw new Error(code);
    throw new ShopRatePlanningSourceError();
  }
}

/** No writes or atomicity: a future command/storage boundary must close the later race. */
export class OwnerCheckedShopRatePlanningService {
  readonly #assertOwner: (
    request: ShopRateOwnerRequest,
  ) => Promise<ShopRateOwnerContext>;
  readonly #readPublication: ShopRatePlanningStateReader["readPublication"];
  readonly #readReconfirmation: ShopRatePlanningStateReader["readReconfirmation"];
  readonly #clock: () => UtcTimestamp;

  constructor(
    owners: ShopRateOwnerAuthorizationService,
    reader: ShopRatePlanningStateReader,
    clock: () => UtcTimestamp,
  ) {
    try {
      if (typeof clock !== "function") throw new ShopRatePlanningSourceError();
      this.#assertOwner = owners.assertOwner.bind(owners);
      this.#readPublication = reader.readPublication.bind(reader);
      this.#readReconfirmation = reader.readReconfirmation.bind(reader);
      this.#clock = clock;
    } catch {
      throw new ShopRatePlanningSourceError();
    }
  }

  planPublication(
    request: ShopRatePlanningRequest<SyntheticShopRatePublicationCommand>,
  ): Promise<OwnerCheckedShopRatePlan<ShopRatePublicationPlan>> {
    return this.#plan(
      request,
      captureShopRatePublicationCommand,
      this.#readPublication,
      captureShopRatePublicationState,
      planShopRatePublication,
    );
  }

  planReconfirmation(
    request: ShopRatePlanningRequest<SyntheticShopRateReconfirmationCommand>,
  ): Promise<OwnerCheckedShopRatePlan<ShopRateReconfirmationPlan>> {
    return this.#plan(
      request,
      captureShopRateReconfirmationCommand,
      this.#readReconfirmation,
      captureShopRateReconfirmationState,
      planShopRateReconfirmation,
    );
  }

  async #owner(request: ShopRateOwnerRequest): Promise<ShopRateOwnerContext> {
    try {
      const data = fields(await this.#assertOwner(request), [
        "scope",
        "operation",
        "sessionId",
        "staffId",
        "branchId",
        "deviceId",
      ]);
      if (
        data.scope !== "shop_rate_owner_binding_only" ||
        data.operation !== request.operation
      )
        deny();
      const owner = Object.freeze({
        scope: "shop_rate_owner_binding_only" as const,
        operation: request.operation,
        sessionId: id(data.sessionId),
        staffId: id(data.staffId),
        branchId: id(data.branchId),
        deviceId: id(data.deviceId),
      });
      if (
        owner.branchId !== request.branchId ||
        owner.deviceId !== request.deviceId
      )
        deny();
      return owner;
    } catch {
      throw new AuthorizationDeniedError();
    }
  }

  async #plan<C extends Command, S, P extends Plan>(
    input: ShopRatePlanningRequest<C>,
    captureCommand: (value: unknown) => C,
    read: (lookup: ShopRatePlanningLookup) => Promise<unknown>,
    capture: (value: unknown) => S,
    planner: (command: C, state: S, atUtc: UtcTimestamp) => P,
  ): Promise<OwnerCheckedShopRatePlan<P>> {
    let data: Record<string, unknown>;
    let request: ShopRateOwnerRequest;
    // Do not inspect nested command data before its accepted capture validator.
    try {
      data = fields(input, [
        "sessionReference",
        "branchId",
        "deviceId",
        "command",
      ]);
    } catch {
      throw new AuthorizationDeniedError();
    }
    const command = captureCommand(data.command);
    try {
      request = Object.freeze({
        operation: command.operation,
        sessionReference: id(data.sessionReference),
        branchId: id(data.branchId),
        deviceId: id(data.deviceId),
      });
    } catch {
      throw new AuthorizationDeniedError();
    }
    const initial = await this.#owner(request);
    if (
      command.actorId !== initial.staffId ||
      command.branchId !== initial.branchId ||
      command.deviceId !== initial.deviceId
    )
      deny();
    const quote =
      command.operation === "publish_shop_rate"
        ? command.quote
        : command.expectedCurrent.quote;
    const lookup = Object.freeze({
      branchId: command.branchId,
      purity: Object.freeze(definition(quote.purity)),
      purpose: quote.rateType,
      retryId: command.retryId,
    });
    let raw: unknown;
    try {
      raw = await read(lookup);
    } catch {
      throw new ShopRatePlanningSourceError();
    }
    // Must finish capture before the next authorization await.
    const state = captureState(raw, capture);
    const final = await this.#owner(request);
    if (
      final.sessionId !== initial.sessionId ||
      final.staffId !== initial.staffId ||
      final.branchId !== initial.branchId ||
      final.deviceId !== initial.deviceId
    )
      deny();
    let atUtc: unknown;
    try {
      atUtc = this.#clock();
    } catch {
      throw new ShopRatePlanningSourceError();
    }
    instant(atUtc); // Existing timestamp validation, without coercion or ambient time.
    const plan = planner(command, state, atUtc as string);
    return Object.freeze({
      scope: "owner_checked_rate_planning_only",
      owner: final,
      plan,
    });
  }
}
