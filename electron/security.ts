export const APP_URL = "pos://app/";
export const DEV_URL = "http://127.0.0.1:5174/";

export const RENDERER_PREFERENCES = Object.freeze({
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  navigateOnDragDrop: false,
});

export function isAppUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "pos:" &&
      url.hostname === "app" &&
      !url.port &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function isAllowedNavigation(
  value: string,
  development: boolean,
): boolean {
  if (!development) return isAppUrl(value);
  try {
    const url = new URL(value);
    return (
      url.origin === new URL(DEV_URL).origin && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

export function isAllowedRequest(value: string, development: boolean): boolean {
  if (isAllowedNavigation(value, development)) return true;
  // Vite HMR uses one loopback websocket, available only in development.
  if (!development) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "ws:" &&
      url.host === "127.0.0.1:5174" &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function contentSecurityPolicy(development: boolean): string {
  return [
    "default-src 'none'",
    // Vite's React refresh preamble is inline; production permits only bundled scripts.
    `script-src 'self'${development ? " 'unsafe-inline'" : ""}`,
    // Ionic injects component styles and uses inline styles for layout.
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self'${development ? " ws://127.0.0.1:5174" : ""}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; ");
}
