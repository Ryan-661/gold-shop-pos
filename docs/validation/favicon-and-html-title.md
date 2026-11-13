# Offline App Favicon and Fallback HTML Title Validation

Date: 2026-11-13
Branch: `review/favicon-and-html-title`
Baseline: `origin/master` (`cf473650e6e3ee77c7e98aa47d04025ceb47327a`)
Runtime verified: Electron `44.10.2`, Node `24.22.2`, Chromium `152.0.7977.169`, Vite `8.3.6`, Vitest `4.1.12` (`win32` `x64`)

## Scope Implemented

- Populated `<title>Gold Shop POS</title>` in [`index.html`](../../index.html) (previously empty `<title></title>`, matching [`owner-setup.html`](../../owner-setup.html)) and added local offline-safe icon links (`<link rel="icon" type="image/svg+xml" href="/src/app/favicon.svg" />` and `<link rel="alternate icon" type="image/x-icon" href="/favicon.ico" />`) to both HTML entrypoints.
- Added self-contained offline icons: [`src/app/favicon.svg`](../../src/app/favicon.svg) and 16x16 Windows ICO [`public/favicon.ico`](../../public/favicon.ico) (no external URLs, scripts, or `<foreignObject>`).
- Updated [`electron/assets.ts`](../../electron/assets.ts) `createAssetHandler` to serve explicit `/favicon.ico` alongside `/assets/*`, preserving `404` when absent, `403` on junction/symlink escapes outside the bundle root, and existing `CSP` / `X-Content-Type-Options: nosniff` / `Cache-Control: no-store` headers.
- Extended [`electron/assets.test.ts`](../../electron/assets.test.ts) with 3 tests (21 total in file) and [`electron/smoke.ts`](../../electron/smoke.ts) with runtime checks verifying non-empty `document.title`, SVG favicon fetch `200`, and `/favicon.ico` fetch `200` with non-zero bytes and zero application console errors.
- Updated [`TASKS.md`](../../TASKS.md) milestone header and checked off the cosmetic favicon follow-up item.

## TDD and Post-Format Verification Results

Before implementing the fix, the 3 new tests in `electron/assets.test.ts` failed against the baseline code (`404` on `/favicon.ico`, missing title/favicon links, missing icon files).

After the final code and Prettier formatting edits (`index.html`, `owner-setup.html`, `electron/assets.ts`, `electron/assets.test.ts`, `electron/smoke.ts`), all checks ran sequentially on the final source tree:

- `npm run typecheck`: passed (`exit 0`)
- `npx --no-install tsc -p tsconfig.electron.json --pretty false`: passed (`exit 0`)
- `npm run lint`: passed (`exit 0`)
- `npm run workstation:build`: passed (`exit 0`; emitted `dist/assets/favicon-BAq12RTY.svg`, `dist/index.html`, `dist-owner-setup/assets/favicon-BAq12RTY.svg`, `dist-owner-setup/owner-setup.html`, plus static `public/favicon.ico` copies and bundled preload/worker outputs)
- `npm run desktop:smoke`: passed (`exit 0`, Electron `44.10.2`, `development: false`, title + SVG + `/favicon.ico` `200` `image/x-icon` verified, zero application console errors)
- `npm run desktop:smoke:dev`: passed (`exit 0`, Electron `44.10.2`, `development: true`, title + SVG + `/favicon.ico` `200` verified, zero application console errors, zero Vite allowlist warnings)
- `npx vitest run --maxWorkers=2 --testTimeout=30000`: passed (`117` test files passed, `2,535` tests passed in `189.25s`, `exit 0`; includes `electron/assets.test.ts` `21` tests and `electron/security.test.ts` `16` tests)

## Unchanged Project Boundaries

- `master` (`cf473650e6e3ee77c7e98aa47d04025ceb47327a`), open draft PRs `#30` and `#57`–`#62`, frozen candidates, real profiles, and existing stashes remain untouched.
- Live financial posting remains disabled and no shop policy, formula, conversion, or legal decision was changed.
