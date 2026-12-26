import type { JewelryTagLayout } from "../core/gold/jewelryTagPrint";

export interface InstalledPrinterInfo {
  readonly name: string;
  readonly displayName: string;
  readonly isDefault: boolean;
  readonly status: number;
}

export interface PrinterRoutingConfig {
  readonly version: "PRINTER-ROUTING-V1";
  readonly voucherPrinter: string | null;
  readonly voucherSilent: boolean;
  readonly tagPrinter: string | null;
  readonly tagSilent: boolean;
  readonly tagLayout: JewelryTagLayout;
}

export type PrinterRoutingErrorCode =
  | "invalid_printer_routing"
  | "authorization_denied"
  | "printer_routing_unavailable";

export type PrinterRoutingResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: PrinterRoutingErrorCode };

export interface PrinterRoutingState {
  readonly config: PrinterRoutingConfig;
  readonly printers: readonly InstalledPrinterInfo[];
}

export interface PrinterRoutingApi {
  read(): Promise<PrinterRoutingResult<PrinterRoutingState>>;
  save(
    config: Omit<PrinterRoutingConfig, "version">,
  ): Promise<PrinterRoutingResult<PrinterRoutingConfig>>;
}

declare global {
  interface Window {
    readonly printerRouting?: PrinterRoutingApi;
  }
}
