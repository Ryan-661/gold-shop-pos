export type CsvExportDataset =
  | "inventory"
  | "sales"
  | "pawns"
  | "buybacks"
  | "exchanges"
  | "daily_books"
  | "customers"
  | "expenses";

export interface CsvExportRequest {
  readonly dataset: CsvExportDataset;
  readonly fromDate: string | null;
  readonly toDate: string | null;
}

export interface CsvExportOutcome {
  readonly status: "saved" | "cancelled";
  readonly rowCount: number;
  readonly fileName: string | null;
}

export type CsvExportErrorCode =
  | "invalid_export_request"
  | "authorization_denied"
  | "export_unsafe_destination"
  | "export_storage_unavailable";

export type CsvExportResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: CsvExportErrorCode };

export interface CsvExportApi {
  exportCsv(
    request: CsvExportRequest,
    passphrase: string,
  ): Promise<CsvExportResult<CsvExportOutcome>>;
}

declare global {
  interface Window {
    readonly csvExport?: CsvExportApi;
  }
}
