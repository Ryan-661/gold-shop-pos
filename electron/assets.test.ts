import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAssetHandler } from "./assets.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

let temporary: string;
let root: string;
beforeEach(async () => {
  temporary = await mkdtemp(path.join(os.tmpdir(), "pos-assets-"));
  root = path.join(temporary, "dist");
  await mkdir(path.join(root, "assets"), { recursive: true });
  await writeFile(path.join(root, "index.html"), "<div>POS entry</div>");
  await writeFile(
    path.join(root, "assets", "app.js"),
    "export const local = true;",
  );
  await writeFile(
    path.join(root, "assets", "font.woff2"),
    new Uint8Array([1, 2, 3]),
  );
  await writeFile(path.join(temporary, "secret.js"), "private");
});
afterEach(async () => {
  await rm(temporary, { recursive: true, force: true });
});
const request = (url: string, method = "GET") => new Request(url, { method });

describe("production assets", () => {
  it.each([
    "/",
    "/index.html",
    "/sales",
    "/inventory/item-123?tab=weight",
    "/not-a-route",
  ])("serves the SPA entry for %s", async (route) => {
    const response = await createAssetHandler(root)(
      request(`pos://app${route}`),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<div>POS entry</div>");
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "script-src 'self';",
    );
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
  it("serves bundled modules/fonts with correct types and supports HEAD", async () => {
    const handler = createAssetHandler(root);
    const script = await handler(request("pos://app/assets/app.js"));
    expect(script.headers.get("Content-Type")).toContain("text/javascript");
    expect(await script.text()).toContain("export");
    const font = await handler(request("pos://app/assets/font.woff2"));
    expect(font.headers.get("Content-Type")).toBe("font/woff2");
    expect(new Uint8Array(await font.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    const head = await handler(request("pos://app/sales", "HEAD"));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
  it.each([
    "/package.json",
    "/TASKS.md",
    "/assets/missing.js",
    "/assets/unknown.exe",
    "/assets/%2e%2e%2f%2e%2e%2fsecret.js",
    "/assets/%5c..%5csecret.js",
    "/assets/%252e%252e%252fsecret.js",
    "/assets/C:%5csecret.js",
    "/assets/%00.js",
    "/assets/%zz.js",
  ])("does not expose files or HTML fallback at %s", async (route) => {
    const response = await createAssetHandler(root)(
      request(`pos://app${route}`),
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await response.text()).toBe("");
  });
  it("rejects other origins and write methods", async () => {
    const handler = createAssetHandler(root);
    expect((await handler(request("pos://evil/sales"))).status).toBe(403);
    expect((await handler(request("pos://app/sales", "POST"))).status).toBe(
      405,
    );
  });
  it("rejects a junction/symlink escaping the asset root", async () => {
    const outside = path.join(temporary, "outside");
    await mkdir(outside);
    await writeFile(path.join(outside, "private.js"), "private");
    await symlink(
      outside,
      path.join(root, "assets", "escape"),
      process.platform === "win32" ? "junction" : "dir",
    );
    expect(
      (
        await createAssetHandler(root)(
          request("pos://app/assets/escape/private.js"),
        )
      ).status,
    ).toBe(403);
  });

  it("returns 404 when /favicon.ico is absent and serves valid bytes when present", async () => {
    const handler = createAssetHandler(root);
    const missing = await handler(request("pos://app/favicon.ico"));
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("");

    const icoBytes = new Uint8Array([0, 0, 1, 0, 1, 0, 16, 16]);
    await writeFile(path.join(root, "favicon.ico"), icoBytes);

    const present = await handler(request("pos://app/favicon.ico"));
    expect(present.status).toBe(200);
    expect(present.headers.get("Content-Type")).toBe("image/x-icon");
    expect(present.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await present.arrayBuffer())).toEqual(icoBytes);

    const head = await handler(request("pos://app/favicon.ico", "HEAD"));
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Type")).toBe("image/x-icon");
    expect(await head.text()).toBe("");
  });

  it("rejects a /favicon.ico junction/symlink escaping the asset root", async () => {
    const outside = path.join(temporary, "outside-ico");
    await mkdir(outside);
    await symlink(
      outside,
      path.join(root, "favicon.ico"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const response = await createAssetHandler(root)(
      request("pos://app/favicon.ico"),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("");
  });

  it("configures offline fallback title and self-contained favicons on both HTML entries", async () => {
    for (const entry of ["index.html", "owner-setup.html"]) {
      const html = await readFile(path.join(REPO_ROOT, entry), "utf8");
      expect(html).toContain("<title>Gold Shop POS</title>");
      expect(html).toContain(
        '<link rel="icon" type="image/svg+xml" href="/src/app/favicon.svg" />',
      );
      expect(html).toContain(
        '<link rel="alternate icon" type="image/x-icon" href="/favicon.ico" />',
      );
    }

    const svg = await readFile(
      path.join(REPO_ROOT, "src/app/favicon.svg"),
      "utf8",
    );
    expect(svg).toContain("<svg");
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    const withoutXmlns = svg.replaceAll(
      'xmlns="http://www.w3.org/2000/svg"',
      "",
    );
    expect(withoutXmlns).not.toMatch(/https?:|url\(|<script|<foreignObject/i);

    const ico = await readFile(path.join(REPO_ROOT, "public/favicon.ico"));
    expect(ico.length).toBeGreaterThanOrEqual(6 + 16);
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(1);
    const entrySize = ico.readUInt32LE(14);
    const entryOffset = ico.readUInt32LE(18);
    expect(entryOffset + entrySize).toBe(ico.length);
  });
});
