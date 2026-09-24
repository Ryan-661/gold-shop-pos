# Gold Shop POS

Foundation preview for a bilingual Myanmar gold shop POS and pawn system. **It is not a working POS and cannot process real transactions.** Read `AGENTS.md`, `TASKS.md`, and the relevant `docs/` files before changing code.

## Files

| File                     | Purpose                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| `AGENTS.md`              | Standing instructions for coding agents                                  |
| `TASKS.md`               | Phased work and unresolved owner decisions                               |
| `docs/architecture.md`   | Platforms, offline design, data flow                                     |
| `docs/features.md`       | Feature scope and acceptance criteria                                    |
| `docs/business-rules.md` | Calculation and workflow rules; missing rules marked TBD                 |
| `docs/database.md`       | Proposed entities, invariants, migrations                                |
| `docs/localization.md`   | Burmese/English UI and printing                                          |
| `docs/security.md`       | Staff access, approvals, audit, backup                                   |
| `docs/open-questions.md` | Owner decisions blocking live workflows                                  |
| `src/app/`               | Responsive navigation and unfinished pages                               |
| `src/core/`              | Exact MMK helpers and typed domain foundations                           |
| `src/services/`          | Interfaces for security, local persistence, devices, printing and backup |

## Run the foundation preview

Use Node.js 24 or another version supported by the installed Vite release.

```text
npm install
npm run dev
```

Open the local URL printed by Vite. Use the language selector to switch between English and Burmese. Every business route is a labelled placeholder. The selector stores a preview-only preference in browser storage; per-user preferences require the later authenticated user store.

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run format:check`, and `npm run build`.

## Intended implementation

Ionic React + TypeScript for the interface and shared core; Electron + SQLite for the first shop workstation. Capacitor mobile packaging and Node.js/PostgreSQL cloud sync come after the single-device workflows and recovery process are proven. Desktop and mobile can share UI/domain code, while each platform needs its own storage and device adapters. No Electron, SQLite, sync, authentication, or printing implementation exists yet.

## Before processing real transactions

The owner must confirm the weight standard, purities, pricing and rounding formulas, pawn contract terms, supported payment methods, approval limits, receipt wording, and local legal/tax requirements. See the blocking list in `TASKS.md`. Test with fictional data until the complete financial flows, staff permissions, printer, backup, and restore are verified on the actual shop hardware.

Keep changes small and reviewable. Do not commit or publish without the developer's instruction. Never put real customer data or secrets in source control or AI prompts.
