import { ownerSessionRequest } from "../sessionRequest.js";
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
  OperationsDeskError,
  operationsFail,
} from "../../src/core/operations/operationsDesk.js";
import type { OperationsDeskResult } from "../../src/services/operationsDesk.js";
import { AuthorizationDeniedError } from "../../src/services/trustedAuthorization.js";
import { isLocalMainFrameSender } from "../ipcSender.js";
import type { OperationsDeskStore } from "./store.js";

function ipcPlainFields(
  value: unknown,
  names: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return operationsFail("invalid_operations_input");
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    return operationsFail("invalid_operations_input");
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (
    Object.getOwnPropertySymbols(value).length > 0 ||
    Object.keys(descriptors).length !== names.length
  )
    return operationsFail("invalid_operations_input");
  const copy: Record<string, unknown> = {};
  for (const name of names) {
    const descriptor = descriptors[name];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable)
      return operationsFail("invalid_operations_input");
    copy[name] = descriptor.value;
  }
  return copy;
}

export async function operationsApiResult<T>(
  work: () => T | Promise<T>,
): Promise<OperationsDeskResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof AuthorizationDeniedError
          ? "authorization_denied"
          : error instanceof OperationsDeskError
            ? error.code
            : "operations_storage_unavailable",
    };
  }
}

export function attachOperationsIpc(
  window: BrowserWindow,
  store: OperationsDeskStore,
  development: boolean,
) {
  ipcMain.handle(
    "pos-operations:readiness",
    (event: IpcMainInvokeEvent, input?: unknown) =>
      operationsApiResult(() => {
        if (!isLocalMainFrameSender(event, window, development))
          throw new AuthorizationDeniedError();
        if (input !== undefined) ipcPlainFields(input, []);
        return store.readiness();
      }),
  );
  ipcMain.handle(
    "pos-operations:inspect",
    (event: IpcMainInvokeEvent, input: unknown) =>
      operationsApiResult(() => {
        if (!isLocalMainFrameSender(event, window, development))
          throw new AuthorizationDeniedError();
        const data = ipcPlainFields(input, ["request", "passphrase"]);
        if (typeof data.passphrase !== "string")
          return operationsFail("authorization_denied");
        return ownerSessionRequest(
          store.owner,
          window,
          "pos-operations:inspect",
          data,
          (captured) => {
            const d = ipcPlainFields(captured, ["request", "passphrase"]);
            return store.inspect(d.request, d.passphrase as string);
          },
        );
      }),
  );
  return () => {
    ipcMain.removeHandler("pos-operations:readiness");
    ipcMain.removeHandler("pos-operations:inspect");
  };
}
