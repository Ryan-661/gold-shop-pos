import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { BrowserWindow } from "electron";
import type {
  InstalledPrinterInfo,
  PrinterRoutingConfig,
  PrinterRoutingErrorCode,
} from "../../src/services/printerRouting.js";
import type { JewelryTagLayout } from "../../src/core/gold/jewelryTagPrint.js";

const ROUTING_FILE = "printer-routing-v1.json";

export class PrinterRoutingError extends Error {
  constructor(
    readonly code: PrinterRoutingErrorCode = "invalid_printer_routing",
  ) {
    super(code);
  }
}

export const DEFAULT_PRINTER_ROUTING: PrinterRoutingConfig = Object.freeze({
  version: "PRINTER-ROUTING-V1",
  voucherPrinter: null,
  voucherSilent: false,
  tagPrinter: null,
  tagSilent: false,
  tagLayout: "thermal_rattail",
});

function capturePrinterName(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new PrinterRoutingError();
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 200 || /[\0\r\n]/.test(trimmed))
    throw new PrinterRoutingError();
  return trimmed;
}

function captureTagLayout(value: unknown): JewelryTagLayout {
  if (value === "thermal_rattail" || value === "a4_sheet") return value;
  throw new PrinterRoutingError();
}

export function capturePrinterRoutingInput(
  input: unknown,
): PrinterRoutingConfig {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    throw new PrinterRoutingError();
  const raw = input as Record<string, unknown>;
  const allowed = new Set([
    "voucherPrinter",
    "voucherSilent",
    "tagPrinter",
    "tagSilent",
    "tagLayout",
  ]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new PrinterRoutingError();
  }
  if (
    typeof raw.voucherSilent !== "boolean" ||
    typeof raw.tagSilent !== "boolean"
  ) {
    throw new PrinterRoutingError();
  }
  const voucherPrinter = capturePrinterName(raw.voucherPrinter);
  const tagPrinter = capturePrinterName(raw.tagPrinter);
  const tagLayout = captureTagLayout(raw.tagLayout);
  return Object.freeze({
    version: "PRINTER-ROUTING-V1",
    voucherPrinter,
    voucherSilent: voucherPrinter !== null && raw.voucherSilent,
    tagPrinter,
    tagSilent: tagPrinter !== null && raw.tagSilent,
    tagLayout,
  });
}

export class PrinterRoutingStore {
  readonly #filePath: string;

  constructor(readonly profileDir: string) {
    this.#filePath = join(profileDir, ROUTING_FILE);
  }

  read(): PrinterRoutingConfig {
    try {
      const raw = readFileSync(this.#filePath, "utf8");
      if (Buffer.byteLength(raw) > 8192) return DEFAULT_PRINTER_ROUTING;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed?.version !== "PRINTER-ROUTING-V1")
        return DEFAULT_PRINTER_ROUTING;
      return capturePrinterRoutingInput({
        voucherPrinter: parsed.voucherPrinter ?? null,
        voucherSilent: Boolean(parsed.voucherSilent),
        tagPrinter: parsed.tagPrinter ?? null,
        tagSilent: Boolean(parsed.tagSilent),
        tagLayout: parsed.tagLayout ?? "thermal_rattail",
      });
    } catch {
      return DEFAULT_PRINTER_ROUTING;
    }
  }

  write(input: unknown): PrinterRoutingConfig {
    const config = capturePrinterRoutingInput(input);
    try {
      mkdirSync(this.profileDir, { recursive: true });
      const tmpPath = join(
        this.profileDir,
        `${ROUTING_FILE}.${randomUUID()}.tmp`,
      );
      try {
        writeFileSync(tmpPath, JSON.stringify(config, null, 2), "utf8");
        renameSync(tmpPath, this.#filePath);
      } finally {
        try {
          rmSync(tmpPath, { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
      return config;
    } catch {
      throw new PrinterRoutingError("printer_routing_unavailable");
    }
  }

  async listPrinters(
    window: BrowserWindow,
  ): Promise<readonly InstalledPrinterInfo[]> {
    try {
      const printers = await window.webContents.getPrintersAsync();
      return Object.freeze(
        printers.map((p) => {
          const raw = p as unknown as {
            readonly name: string;
            readonly displayName?: string;
            readonly isDefault?: boolean;
            readonly status?: number;
          };
          return Object.freeze({
            name: raw.name,
            displayName: raw.displayName || raw.name,
            isDefault: Boolean(raw.isDefault),
            status: typeof raw.status === "number" ? raw.status : 0,
          });
        }),
      );
    } catch {
      return Object.freeze([]);
    }
  }
}
