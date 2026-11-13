import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { contentSecurityPolicy, isAppUrl } from "./security.js";

const mimeTypes: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return !!relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Only built assets and the SPA entry are served, never arbitrary app files. */
export function createAssetHandler(directory: string) {
  const headers = {
    "Content-Security-Policy": contentSecurityPolicy(false),
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  };
  return async (request: Request): Promise<Response> => {
    const error = (status: number) => new Response(null, { status, headers });
    if (!isAppUrl(request.url)) return error(403);
    if (request.method !== "GET" && request.method !== "HEAD")
      return error(405);
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return error(400);
    }
    if (
      /[\\\0:%]/.test(pathname) ||
      pathname.split("/").some((part) => part === "." || part === "..")
    ) {
      return error(400);
    }
    let filename: string;
    if (pathname.startsWith("/assets/") || pathname === "/favicon.ico") {
      filename = pathname.slice(1);
    } else if (pathname === "/index.html" || !path.posix.extname(pathname)) {
      // BrowserRouter deep-route reloads get the same entry, with absolute asset URLs.
      filename = "index.html";
    } else {
      return error(404);
    }
    const type = mimeTypes[path.extname(filename)];
    if (!type) return error(404);
    try {
      const root = await realpath(directory);
      const target = await realpath(path.resolve(root, filename));
      if (!inside(root, target)) return error(403);
      const body =
        request.method === "HEAD"
          ? null
          : new Uint8Array(await readFile(target));
      return new Response(body, {
        headers: { ...headers, "Content-Type": type },
      });
    } catch {
      return error(404);
    }
  };
}
