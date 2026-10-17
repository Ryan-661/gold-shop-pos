import {
  isUtcTimestamp,
  type BranchId,
  type DeviceId,
  type RecordId,
  type StaffId,
  type UtcTimestamp,
} from "../core/common";
import {
  hasExplicitPermission,
  isPermissionKey,
  type PermissionGrant,
  type PermissionKey,
} from "../core/security/authorization";
import type { AuthenticatedContext } from "./ports";

/** A lookup credential plus requested bindings, never caller identity/grants. */
export interface SessionReferenceRequest {
  readonly sessionReference: string;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
}

export interface TrustedSession {
  readonly reference: string;
  readonly sessionId: RecordId;
  readonly staffId: StaffId;
  readonly branchId: BranchId;
  readonly deviceId: DeviceId;
  readonly active: boolean;
  readonly revoked: boolean;
  readonly issuedAtUtc: UtcTimestamp;
  readonly expiresAtUtc: UtcTimestamp;
}

export interface TrustedStaff {
  readonly staffId: StaffId;
  readonly active: boolean;
}
export interface TrustedDevice {
  readonly deviceId: DeviceId;
  readonly branchId: BranchId;
  readonly active: boolean;
}
export interface TrustedMembership {
  readonly staffId: StaffId;
  readonly branchId: BranchId;
  readonly active: boolean;
}

/**
 * Untrusted runtime shapes are deliberately unknown until checked. Implementations
 * must be injected by trusted services, not selected/supplied by a renderer.
 * Each read must obtain current authoritative data; no production source exists.
 */
export interface TrustedAuthorizationSources {
  findSession(reference: string): Promise<unknown>;
  findStaff(staffId: StaffId): Promise<unknown>;
  findDevice(deviceId: DeviceId): Promise<unknown>;
  findMembership(staffId: StaffId, branchId: BranchId): Promise<unknown>;
  loadGrants(staffId: StaffId, branchId: BranchId): Promise<unknown>;
}

/** Uniform denial: no credential, source detail, cause or record is attached. */
export class AuthorizationDeniedError extends Error {
  readonly code = "authorization_denied";
  constructor() {
    super("authorization_denied");
    this.name = "AuthorizationDeniedError";
  }
}

function deny(): never {
  throw new AuthorizationDeniedError();
}

/** Copy data properties only. Accessors/inherited records cannot supply authority. */
function record(value: unknown): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    deny();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) deny();
  const result: Record<string, unknown> = Object.create(null);
  for (const [key, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (!Object.hasOwn(descriptor, "value")) deny();
    result[key] = descriptor.value;
  }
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

function time(value: unknown): number {
  // Explicit UTC millisecond-or-coarser timestamps, not a session duration policy.
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) ||
    !isUtcTimestamp(value)
  )
    deny();
  return Date.parse(value);
}

function requestSnapshot(value: unknown): SessionReferenceRequest {
  const fields = record(value);
  if (Object.keys(fields).length !== 3) deny();
  return Object.freeze({
    sessionReference: id(fields.sessionReference),
    branchId: id(fields.branchId),
    deviceId: id(fields.deviceId),
  });
}

function sessionSnapshot(value: unknown): TrustedSession {
  const fields = record(value);
  if (fields.active !== true || fields.revoked !== false) deny();
  const issuedAtUtc = id(fields.issuedAtUtc);
  const expiresAtUtc = id(fields.expiresAtUtc);
  if (time(issuedAtUtc) >= time(expiresAtUtc)) deny();
  return Object.freeze({
    reference: id(fields.reference),
    sessionId: id(fields.sessionId),
    staffId: id(fields.staffId),
    branchId: id(fields.branchId),
    deviceId: id(fields.deviceId),
    active: true,
    revoked: false,
    issuedAtUtc,
    expiresAtUtc,
  });
}

function grantsSnapshot(value: unknown): readonly PermissionGrant[] {
  if (!Array.isArray(value)) deny();
  // Reject sparse arrays and accessor entries before reading them.
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const result: PermissionGrant[] = [];
  for (let index = 0; index < value.length; index++) {
    const key = String(index);
    if (!Object.hasOwn(descriptors, key)) deny();
    const entry = descriptors[key];
    if (!entry || !Object.hasOwn(entry, "value")) deny();
    const fields = record(entry.value);
    if (
      typeof fields.active !== "boolean" ||
      !isPermissionKey(fields.permission)
    )
      deny();
    result.push(
      Object.freeze({
        staffId: id(fields.staffId),
        branchId: id(fields.branchId),
        permission: fields.permission,
        active: fields.active,
      }),
    );
  }
  return Object.freeze(result);
}

/** Pure final checks for trusted transaction-scoped records; not authentication. */
export function validateTrustedSessionRecords(
  input: SessionReferenceRequest,
  evidence: {
    readonly session: unknown;
    readonly staff: unknown;
    readonly device: unknown;
    readonly membership: unknown;
  },
  atUtc: UtcTimestamp,
): AuthenticatedContext {
  const request = requestSnapshot(input);
  const session = validateSession(evidence.session, request, time(atUtc));
  validateStaff(evidence.staff, session);
  validateDevice(evidence.device, session);
  validateMembership(evidence.membership, session);
  return Object.freeze({
    staffId: session.staffId,
    sessionId: session.sessionId,
    deviceId: session.deviceId,
    branchId: session.branchId,
  });
}

function validateSession(
  value: unknown,
  request: SessionReferenceRequest,
  at: number,
): TrustedSession {
  const session = sessionSnapshot(value);
  if (
    session.reference !== request.sessionReference ||
    session.branchId !== request.branchId ||
    session.deviceId !== request.deviceId ||
    time(session.issuedAtUtc) > at ||
    time(session.expiresAtUtc) <= at
  )
    deny();
  return session;
}
function validateStaff(value: unknown, session: TrustedSession): void {
  const staff = record(value);
  if (id(staff.staffId) !== session.staffId || staff.active !== true) deny();
}
function validateDevice(value: unknown, session: TrustedSession): void {
  const device = record(value);
  if (
    id(device.deviceId) !== session.deviceId ||
    id(device.branchId) !== session.branchId ||
    device.active !== true
  )
    deny();
}
function validateMembership(value: unknown, session: TrustedSession): void {
  const membership = record(value);
  if (
    id(membership.staffId) !== session.staffId ||
    id(membership.branchId) !== session.branchId ||
    membership.active !== true
  )
    deny();
}

/**
 * Disconnected checker; not AuthenticationPort or SecurityPort. No issuance,
 * password verification, manager approval, persistence, IPC or business writes.
 */
export class TrustedAuthorizationService {
  readonly #sources: TrustedAuthorizationSources;
  readonly #clock: () => UtcTimestamp;

  constructor(sources: TrustedAuthorizationSources, clock: () => UtcTimestamp) {
    // Capture provider functions once; replacing the caller's container does not
    // replace the trusted dependencies. Their records still refresh on every call.
    try {
      if (typeof clock !== "function") deny();
      this.#sources = Object.freeze({
        findSession: sources.findSession.bind(sources),
        findStaff: sources.findStaff.bind(sources),
        findDevice: sources.findDevice.bind(sources),
        findMembership: sources.findMembership.bind(sources),
        loadGrants: sources.loadGrants.bind(sources),
      });
      this.#clock = clock;
    } catch {
      throw new AuthorizationDeniedError();
    }
  }

  resolveSession(
    request: SessionReferenceRequest,
  ): Promise<AuthenticatedContext> {
    return this.#check(request);
  }

  /** Always resolve the reference again; a previously returned context is insufficient. */
  assertPermission(
    request: SessionReferenceRequest,
    action: PermissionKey,
  ): Promise<AuthenticatedContext> {
    return this.#check(request, action, true);
  }

  async #check(
    input: unknown,
    action?: unknown,
    permissionRequired = false,
  ): Promise<AuthenticatedContext> {
    try {
      // Capture/validate everything supplied by the caller before the first await.
      const request = requestSnapshot(input);
      if (permissionRequired && !isPermissionKey(action)) deny();
      const started = time(this.#clock());
      const session = validateSession(
        await this.#sources.findSession(request.sessionReference),
        request,
        started,
      );
      const staff = record(await this.#sources.findStaff(session.staffId));
      validateStaff(staff, session);
      const device = record(await this.#sources.findDevice(session.deviceId));
      validateDevice(device, session);
      const membership = record(
        await this.#sources.findMembership(session.staffId, session.branchId),
      );
      validateMembership(membership, session);
      if (permissionRequired) {
        const grants = grantsSnapshot(
          await this.#sources.loadGrants(session.staffId, session.branchId),
        );
        if (
          !isPermissionKey(action) ||
          !hasExplicitPermission(
            grants,
            session.staffId,
            session.branchId,
            action,
          )
        )
          deny();
      }
      const finished = time(this.#clock());
      if (finished < started || time(session.expiresAtUtc) <= finished) deny();
      return Object.freeze({
        staffId: session.staffId,
        sessionId: session.sessionId,
        deviceId: session.deviceId,
        branchId: session.branchId,
      });
    } catch {
      // Never propagate source errors, including their messages, causes or fields.
      throw new AuthorizationDeniedError();
    }
  }
}
