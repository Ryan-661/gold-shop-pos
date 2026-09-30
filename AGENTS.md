# Gold Shop POS — instructions for coding agents

Read `README.md`, `TASKS.md`, and the relevant files in `docs/` before changing code. Treat `docs/shop-rules.md` as the primary source for confirmed real-shop business rules; `docs/business-rules.md` documents the calculation contracts and must remain consistent with it. Treat `docs/security.md` as the source for sensitive operations. If documents disagree, stop the affected work and report the conflict. The shop owner must confirm any rule marked **TBD** or **OPEN**; a **PROVISIONAL** rule must not be promoted to confirmed without an explicit owner decision. Statements marked **SUPERSEDED** are historical context, not active requirements.

## Product and scope

Build a Myanmar gold shop point of sale system with English and Burmese UI. The target architecture is Ionic React + TypeScript, a Windows Electron app, optional Android/iOS Capacitor apps, a local SQLite database, and a later Node.js API with PostgreSQL sync. See `docs/architecture.md` for the release order; a future platform is not a reason to implement its infrastructure early.

The core business flows are selling shop-owned gold, buying customer gold, exchanges, and loans secured by customer gold (pawn). Pawned items are customer property and must never appear as shop-owned inventory. Support customers, rates, receipts/tickets, payments, staff permissions, audit history, and backups. Other features are phased in `TASKS.md`.

## Non-negotiable implementation rules

- Use strict TypeScript; avoid `any`. Keep calculation and state transition code independent from UI and database adapters.
- Store money as integer MMK (or another approved exact representation). Use exact integer/rational arithmetic for weights, ratios, and rates. Never use binary floating point for final financial calculations.
- Do not invent a kyattha/pae/yway conversion, purity percentage, rounding rule, gold pricing formula, loan limit, charge schedule, grace period, or legal policy. Model these as pending decisions until the owner confirms values. No production checkout or pawn flow may use placeholders.
- Validate input and enforce inventory, payments, pawn, rate snapshot, and audit changes in one database transaction. Completed records are immutable; reverse or correct them with linked entries and authorization.
- Persist the historical rate, unit, amount, policy version, calculation inputs, and output used for each transaction. A rate update must not recalculate history.
- Use database migrations for schema changes. Never delete an applied migration or discard real data to pass tests.
- Use translation keys for visible text and receipts; store Burmese in Unicode. Do not hard-code English/Burmese labels in components.
- Apply permissions and approval checks in the domain/service layer. Capture actor, approver, reason, device, and time in an audit trail. No client-only authorization.
- Keep credentials and customer identification data out of source control and ordinary logs. Never store plaintext passwords or secrets.
- Implement offline backups and a restore test before using the system for real shop transactions. Do not assume future cloud sync is a backup.

## Agent workflow

1. Read the current task and its linked specification. Flag missing rules and dependencies.
2. Make one small, reviewable change. Update documentation when a confirmed rule changes.
3. Add meaningful tests for calculations, inventory movements, pawn balances, migrations, and authorization affected by the change.
4. Run the relevant tests, typecheck, and build; report the exact commands and results.
5. Update `TASKS.md` accurately. Do not mark a task complete because a mocked screen exists.
6. Summarize files changed, assumptions, open decisions, and how to test manually. Do not commit or publish without the developer's instruction.

## Changes that require the owner's decision

Do not silently change formulas, rounding, stored weight or purity, loan/charge rules, historical transactions, migrations, inventory ownership, or security boundaries. If an operation needs manager approval but the approval mechanism is not built, keep that operation unavailable. Never disable tests or checks to force a green build.

## Shop Business Rules

Before implementing any financial workflow, read:

- `docs/business-rules.md`
- `docs/shop-rules.md`
- `docs/open-questions.md`

`docs/shop-rules.md` contains owner-confirmed or provisional real-shop rules.

When documents conflict:

1. Do not silently choose one.
2. Report the conflict.
3. Do not implement the conflicting financial rule until clarified.

Never convert a PROVISIONAL rule into a hard-coded constant.

Business values expected to change during normal operations must be
configuration-driven.

Completed transactions must use immutable policy/rate snapshots.
