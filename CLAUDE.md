# BIM Nexus

BIMPOS inventory platform. Read only the docs that the routing table in [docs/README.md](docs/README.md) names for the task.

## Stack

Django 6 + DRF + SQLite in `backend/`; React 19 + Vite 8 + Tailwind v3.4 (no v4 syntax: `@import "tailwindcss"`, `@theme`, CSS-first config) in `frontend/src/`.
All Django page URLs intentionally render one React shell; React routes; data goes through `/api/stock/` ([Architecture](docs/Architecture.md)).

## Conventions: do not deviate

1. **Never mutate `ProductUnit.status` outside `services.py`.** Each transition is an `@transaction.atomic` function there that locks units with `select_for_update()`, validates current state, and writes a `StockMovement` via `create_stock_movement()`. `api_views.py` and `serializers.py` only call these. Only exception: manual unit add/edit (`ProductUnitListCreateAPIView`, `ProductUnitDetailAPIView`), which logs `TYPE_MANUAL_ADD` / `TYPE_MANUAL_UPDATE` itself. Any new way to change a status needs its movement.
2. **Permission constants, not raw strings:** `stock/constants.py`, checked with `_require_perm()`. Most writes mutate units, so need the record permission *and* `CHANGE_PRODUCT_UNIT`. New permissions: `constants.py` first, then the `roles.py` groups (Administrator / IT Support / Viewer) that should have them.
3. **The six workflows (Receiving, Delivery, Reservation, Issue, Repair, Client Return) share one shape on purpose.** Fixing guard logic in one: check the other five. `ClientUpgradeRecord` is not a stock workflow (no items, units or movements; guard conventions do not apply). `RemovalRecord` is deliberately create-only.
4. **Frontend files stay small and in their place.** `routes/AppRouter.jsx` holds only the route table and page lookup. Pages go in `pages/<area>/`, one page or a few closely related ones per file. What more than one area uses goes in `components/` (JSX), `utils/` (plain helpers) or `hooks/`; those never import from `pages/`. No `frontend/src/lib/` (git ignores it). No file over about 60 KB. Tests in `backend/apps/stock/tests/` read the source by function or constant name (`react_declarations`, `react_app_source` in `helpers.py`): moving code is free, but after renaming or splitting one, update the tests that name it.
5. **UI tokens are duplicated on purpose:** a new module or status updates both `apps/core/ui_config.py` and `frontend/src/constants/uiRegistry.js` / `statusStyles.js`; keep them in sync.
6. **"Coming later" (Assets, Knowledge Base) is intentional.** Do not build it without an explicit ask.
7. **Field order** on workflow "Information" panels and their Summary panels: record date, external party (supplier, client...), our references (PO, department, technician...), Notes last. Applies to new workflow pages. Reordering fields on any form includes its summary/preview panel ([detail](docs/DesignSystem.md#forms)).
8. **Record edits are logged.** `update_*` services `_snapshot(...)` the `*_HISTORY_FIELDS` before and after and call `log_record_changes(...)`; serializers pass `changed_by`; detail pages show `<RecordHistory>`. Include new editable fields and record types. Unit status changes go in `StockMovement` instead.

**Domain invariants:** `sold` is left only via Client Return, `removed` never; neither counts in `Product.total_units`. Client requests never touch units and store a PO number, never prices or approvals; a service that releases, cancels, delivers or receives their linked records must call `sync_client_request()`.

## Every new feature ([how](docs/Backend.md#extending-the-stock-app))

- Frontend page: check `uiRegistry.js` and `components/ui/` first; reuse `Card`, `Badge`, `Button`, `SearchBar`, `EmptyState`. New UI: `frontend-design` plugin, within `docs/DesignSystem.md`.
- New model or record type: add it to `global_search()`.
- New module or record type: add it to the Command Center (`DASHBOARD_PROVIDERS`).

## Safety

- `C:\Projects\BIM-Release` is production. Develop only in `C:\Projects\BIM`; never edit files in, or run anything against, `BIM-Release` unless the user explicitly asks. Changes reach it by commit and push, then `deploy.bat` (in `BIM-Release`) pulls, backs up, builds, migrates and restarts the service. You may run `deploy.bat` yourself when the user asks, after the tests have passed and the work is pushed, and you report its output. `rollback.bat` only when the user asks. Never edit files in `BIM-Release` by hand.
- On this PC **port 8000 is production** (the `BIMNexus` service): never stop, restart, or send test traffic to it, except through `deploy.bat` / `rollback.bat` when the user asks for a deploy or rollback. The dev server is **8001**; always pass the port (`python manage.py runserver 8001`), because a bare `runserver` means 8000.
- Verify UI with Playwright (MCP) on the dev server `http://127.0.0.1:8001/` (`db.sqlite3`; writes are fine; [throwaway DB optional](docs/Development.md#ui-smoke-testing-playwright)). Never point it at production (`db_prod.sqlite3`). The user logs in; never create users or store credentials.
- Never edit generated files (`backend/static/frontend/`, `backend/staticfiles/`). `.claude/hooks/guard.mjs` blocks that, and asks before `.status` assignments outside `services.py`.

## Working with the user

- The user tests in the browser and reports back (not an autonomous pipeline). After a fix, say what to test and how.
- Apply changes directly, smallest safe change, scoped to what was asked; no drive-by or "while I'm here" refactors. This does not override convention 3. For multi-file fixes, say which files changed and why.
- **UI/UX changes apply everywhere the same pattern or data appears**, even on unnamed pages: consistency, not new scope. If an instance should differ, say so and why.
- Small bug fix: skip the superpowers spec/plan; fix, check, report. New feature, schema change, or multiple files/apps: `superpowers:subagent-driven-development` or `superpowers:executing-plans`. If a bug needs a larger or riskier change than described, say so and propose the plan/spec path before proceeding.
- No lint/format config: match the file's style, don't introduce a new one unprompted. Commit short, logically-scoped changes as you go.
- For Django, React, Vite and Tailwind docs use Context7, not memory.

## Testing

- Run the relevant backend check or `npm run build`.
- Run tests by default, without being asked: before each commit that changes backend or frontend code, the affected test module(s); before pushing such commits, the full suite once (not before every commit). Docs-only or config-only changes need no tests. How: [Agent verification](docs/Development.md#agent-verification).
- Match test effort to the change; no new test for every one-line fix. Focused tests go in `backend/apps/stock/tests/test_<area>.py` (or the owning app).
- After creating a migration, `migrate` the dev database yourself before finishing.

## Docs

Update docs after meaningful changes: models → `Database.md`, `Backend.md`; APIs → `Backend.md`; UI → `Frontend.md`, `DesignSystem.md`, `CodeMap.md`; setup/tooling → `Development.md`; priorities → `Roadmap.md`.
