# BIM Nexus

Internal IT operations / inventory management platform for BIMPOS. Tracks physical stock units (by serial number) through their full lifecycle — receiving, delivery, reservation, issuing, repair, and client returns — with a permanent audit trail of every status change.

## Stack

- **Backend:** Django 6, Django REST Framework, SQLite (dev). Lives in `backend/`.
- **Frontend:** React 19 + Vite, Tailwind CSS. Lives in `frontend/src/`.
- **Integration:** Django serves a single shell template (`bim/react_app.html`) with server-injected `initial_data` (permissions, nav, KPIs, current path). React hydrates on top and handles client-side routing based on `initialData.currentPath`. All *other* Django URLs (see `backend/apps/core/urls.py`) intentionally point at the same `module_launcher` view — the URL exists for direct linking/refresh, but the view switching itself happens in React, not Django. After the initial load, all reads/writes go through the REST API under `/api/stock/`.

## Repo layout

```
backend/
  bim/                  # Django project settings, root urls, asgi/wsgi
  apps/
    core/                # module_launcher view, ui_config.py (nav/icon/tone tokens), templates
    accounts/            # auth: login, password setup, username-or-email backend
    stock/                # the actual domain app
      models.py           # Product, ProductUnit, and one Record+Item pair per workflow
      constants.py         # permission string constants (single source of truth for perms)
      roles.py             # Administrator / IT Support / Viewer group definitions
      services.py           # ALL state-changing business logic lives here
      selectors.py           # read-only queries for dashboard/summary data
      serializers.py           # DRF serializers, call into services.py to mutate
      api_views.py               # thin DRF views: permission check + delegate to serializer/service
      api_urls.py                 # /api/stock/... routes
      admin.py, tests/
frontend/
  src/
    routes/AppRouter.jsx   # ~7,600 lines, ~90 components — the entire client-side app (see below)
    components/ui/          # shared primitives: Button, Card, Badge, Input, SearchBar, EmptyState
    components/common/Icon.jsx
    constants/               # icons.js, statusStyles.js, uiRegistry.js (tone/label tokens, mirrors backend ui_config.py)
    pages/auth/AuthPages.jsx  # login + password setup (server-rendered form actions, not API-driven)
    hooks/useTheme.js
    utils/formatters.js
```

## The domain model

`Product` is a catalogue entry (category + brand + model, generates its own SKU). `ProductUnit` is one physical, serialized item — the thing that actually moves through statuses: `available → reserved/issued/repair/sold`, and back. `sold` and `removed` are the two terminal statuses — a unit only leaves `sold` via its own workflow (Client Return); a unit only leaves `removed` never (it's permanent: damaged beyond repair, lost, stolen, or written off). `inactive` is a third, legacy-style status still set by receiving cancellation and by resolving a repair as "Deactivate unit" (the unit also gets `isactive=False`); it is not part of `IN_STOCK_STATUSES`. Every workflow has a `*Record` (the transaction header: `ReceivingRecord`, `DeliveryRecord`, `ReservationRecord`, `IssueRecord`, `RepairRecord`, `ClientReturnRecord`, `RemovalRecord`) and a `*Item` (the line linking that record to specific `ProductUnit`s). Every record type auto-generates a sequential human-readable number per year (`RCV-2026-0001`, `DLV-2026-0001`, `RMV-2026-0001`, etc.) in its own `save()`. `Product.total_units` (`ProductUnit.IN_STOCK_STATUSES`) is available + reserved + issued + repair only — `sold` and `removed` units have permanently left inventory and never count toward it.

A unit received or added without a typed serial is a *generic* unit: the backend makes its serial (`stock/serials.py`) and sets `ProductUnit.serial_is_generated=True` (read-only in the API, set in the serializers, not in `services.py`). Unit pickers offer generic units per product by quantity (oldest first) and record pages show them as one line with a count; see `docs/Backend.md` and `docs/Frontend.md`.

`StockMovement` is an append-only audit log. Every status transition on a `ProductUnit`, anywhere in the app, must create a corresponding `StockMovement` row via `services.create_stock_movement()`. This is not optional bookkeeping — it's how the product detail page's movement history and the audit trail work. If you add a new way to change a unit's status, add the matching movement entry.

`ClientRequest` (`REQ`, `/operations/client-requests/...`) tracks a client request from email to delivery. It is not a stock workflow and never touches a `ProductUnit`: `ReservationItem.request_line` and `ReceivingItem.request_line` link it to stock records, and `services.sync_client_request()` derives its Received / Delivered status. A service that releases, cancels, delivers or receives those records must call it (see `docs/Backend.md`). It stores a PO number only, never prices or approvals.

## Critical conventions — do not deviate

1. **Never mutate `ProductUnit.status` outside `services.py`.** Every workflow transition (reserve, issue, repair, return, cancel, resolve) is a function in `services.py` wrapped in `@transaction.atomic`, using `select_for_update()` to lock the units involved, validating current state before transitioning, and writing a `StockMovement`. `api_views.py` and `serializers.py` should only ever call into these functions, never set `.status` and `.save()` directly. The one exception is direct manual add/edit of a `ProductUnit` via `ProductUnitListCreateAPIView`/`ProductUnitDetailAPIView`, which still logs `TYPE_MANUAL_ADD`/`TYPE_MANUAL_UPDATE` movements itself.
2. **Permission constants, not raw strings.** All permission checks go through `stock/constants.py` (e.g. `stock_constants.ADD_DELIVERY_RECORD`), checked via `_require_perm()` in `api_views.py`. Most write operations require two permissions: the record-type permission (e.g. `ADD_DELIVERY_RECORD`) *and* `CHANGE_PRODUCT_UNIT`, since they mutate units too. Follow this pairing when adding new write endpoints.
3. **The six original workflow records follow one shared shape.** Create → (optional) correct header → cancel/release/return/resolve. Each has near-identical validation logic (only untouched units in the expected state can be released/returned/resolved — see `_reservation_item_can_be_released`, `_issue_item_can_be_returned`, `_repair_item_can_be_resolved`, `_delivery_unit_can_be_corrected` in `services.py`). This repetition is deliberate parallelism, not an accident — when fixing a bug in one workflow's guard logic, check whether the same bug exists in the other five. `ClientUpgradeRecord` (`UPG`, routes `/operations/upgrades/...`, statuses needs_upgrade / upgraded / cancelled) is not a stock workflow: it has no items, never touches a `ProductUnit` and writes no `StockMovement`, so none of the guard conventions apply to it. `RemovalRecord` is the deliberate exception: it's create-only, no cancel/release/return/resolve action, since the removal itself is permanent (same reasoning as `sold` having no direct "unsell" action — only Client Return reverses it).
4. **`AppRouter.jsx` is one file on purpose, for now.** the tests in `backend/apps/stock/tests/` read this file's source directly (`REACT_APP_SOURCE`) to assert on UI wiring. Don't split it up without first checking what those tests actually assert and updating them — this file has been flagged as a maintainability risk and is a planned refactor, but it needs to happen deliberately, not as a side effect of an unrelated change.
5. **UI tokens are duplicated by design, keep them in sync.** `backend/apps/core/ui_config.py` (icon/label/tone per feature key) and `frontend/src/constants/uiRegistry.js` / `statusStyles.js` mirror each other. The backend sends rendering hints in `initial_data`; the frontend has its own copy for client-rendered pages that don't get fresh server data. If you add a new module or status, update both sides.
6. **"Coming later" is intentional, not broken.** Assets and Knowledge Base modules are stubbed everywhere (`disabled_ui_item(...)`, `enabled: False`, `href: None`) on purpose — they're future modules, not missing features. Don't build them out without an explicit ask.
7. **Workflow form field ordering.** On the six "Information" panels (Receive Stock/Add Unit, Create Delivery, Create Reservation, Create Issue, Create Repair, Create Client Return) and their matching Summary panels, fields follow one fixed sequence: (1) the record's date field first (Receiving/Entry Date, Delivery Date, Expected Release Date, Issue Date, Repair Date, Return Date), (2) then the external-party field(s) (Supplier, Client, Reserved For, Issued To, Received From), (3) then our own internal-reference fields (PO Number, Supplier Invoice Number, Department, Branch/Site, Repair Location, Technician, Resolution, and similar), (4) Notes always last. Apply this to any new workflow page, and keep the form and its Summary panel in the same order (see the field-reorder rule below for why).
8. **Record edits are logged.** Every `update_*` function in `services.py` that edits a record's details snapshots the editable fields before and after (`_snapshot(...)` with the record's `*_HISTORY_FIELDS`) and calls `log_record_changes(...)`, which writes `RecordChange` rows (who, when, field, old value, new value). The detail pages show them via `<RecordHistory>`. When you add an editable field or a new editable record type, add it to its `*_HISTORY_FIELDS` / call `log_record_changes`, and pass `changed_by` from the serializer. Stock-unit status changes stay in `StockMovement`, not here.

## Known state / open issues

- **Frontend is a single large file.** `AppRouter.jsx` (~7,600 lines / ~90 components) contains every page in the app. Functionally complete, but a refactor into per-module files is planned — see convention #4 above before touching it.
- **No CI/lint config committed yet.** No `.flake8`, `pyproject.toml` formatter config, `.eslintrc`, or `.prettierrc` currently in the repo. Match the existing style in the file you're editing rather than introducing a new one unprompted.
- **Git hygiene:** work in this repo has previously accumulated as uncommitted changes for long stretches. Commit logically-scoped changes as you go rather than leaving a large uncommitted diff.

## Running it locally

```
# backend (from backend/)
python -m venv .venv && source .venv/bin/activate   # or .venv\Scripts\activate on Windows
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver

# frontend (from frontend/)
npm install
npm run dev
```

Django needs `BIM_VITE_DEV_SERVER` set (see `backend/bim/settings.py`) to point at the Vite dev server for hot reload during development; without it, the shell template won't pick up live frontend changes.

## When making changes

- New workflow transitions → add the function to `services.py` following the existing pattern (atomic, `select_for_update`, validate-then-mutate, `create_stock_movement` call), then wire a thin view/serializer on top.
- New permissions → add to `stock/constants.py` first, wire into `roles.py` group definitions if it should be included in Administrator/IT Support/Viewer.
- New frontend page → check `constants/uiRegistry.js` and `components/ui/` first; reuse the existing primitives (`Card`, `Badge`, `Button`, `SearchBar`, `EmptyState`) rather than building new ones, to keep the design consistent.
- New record type/model → add it to global search as part of that feature's implementation, not as an afterthought. Add a permission-gated group to `global_search()` in `apps/stock/selectors.py` (search fields + title/subtitle/href mapper) and confirm the frontend `GlobalSearch` component in `AppRouter.jsx` renders it via the existing generic group-rendering — it needs no per-type frontend change, only the backend group.
- New module or record type → give it a place on the Command Center as part of the same feature. Each module has a dashboard provider (`user -> {"section", "attention"}`, permission-filtered) listed in `DASHBOARD_PROVIDERS` in `apps/core/dashboard.py`; the stock app's providers live in `apps/stock/dashboard.py`. The provider supplies the module's summary card and its Needs Attention rows (counts with a link to the filtered list behind them). The frontend renders any provider's output generically, with no per-module frontend change.
- Before any structural refactor (especially `AppRouter.jsx`), search `apps/stock/tests/` for source-file assertions that would break.

## Workflow: human-in-the-loop testing

The user tests changes manually in the browser and reports back specific bugs or feedback — this is not a fully autonomous pipeline.

- Keep changes scoped to what was asked. Avoid drive-by refactors or "while I'm here" fixes, even if they seem correct — they make the user's manual review harder and obscure what actually changed for a given fix. This does not override convention #3 above: if a reported bug is in one workflow's guard logic (reserve/issue/repair/return/cancel/resolve), check the other five workflows for the same bug as usual, since that's a documented project convention, not scope creep. Just call out clearly in the summary which files changed and why, so a multi-file fix is still easy to review.
- **UI/UX changes apply everywhere the same pattern appears, not just the page named in the request.** When asked to reorder elements, rename something, change colors, change layout, add/remove a field, etc., apply it consistently across every page/component that shares that same pattern or displays the same data — a page the user didn't explicitly name but that has the identical structure/data (the same KPI card set, the same field set, the same summary panel) is in scope by default, the same way convention #3's "check the other five workflows" already works for guard-logic bugs. This is a *consistency* obligation, not a "while I'm here" refactor: don't invent new scope, just don't leave the same visible pattern inconsistent across pages. If a specific instance genuinely shouldn't change (different context, different meaning despite looking similar), say so explicitly and explain why, rather than silently leaving it out of sync.
- For a small, well-defined bug fix (one component, one endpoint, one visual issue), it's fine to skip the full `superpowers` spec/plan flow and just make the fix directly, run the relevant backend/frontend check, and report what changed.
- For a new feature, a schema change, or anything touching multiple files/apps, use `superpowers:subagent-driven-development` or `superpowers:executing-plans` as usual — the size of the change decides which path applies, not habit.
- Don't write new automated tests for every one-line fix the user reports; match test effort to the size of the change, per existing testing guidelines in `AGENTS.md`.
- After creating a new migration, run `python manage.py migrate` yourself to apply it against the dev database before considering the task done — don't leave migrations pending for manual application. This is separate from the no-test-running policy: migrations apply automatically as part of finishing the change; tests still only run when explicitly asked.
- When reordering fields on a form, also check and update any summary/preview panel showing the same fields, so both stay in sync — don't treat them as separate tasks unless told otherwise.
- After a fix, state plainly what to test and how (e.g. "reload the receiving page and confirm the cancel button now works for IT Support users") so the user's manual pass is fast and targeted.
- If a reported bug turns out to require a larger or riskier change than described, say so and propose the plan/spec path before proceeding, rather than quietly expanding scope.

## Tooling

- Tailwind is v3.4, not v4. Don't use v4 syntax (`@import "tailwindcss"`, `@theme`, CSS-first config).
- Use Context7 (MCP) for current Django 6, React 19, Vite 8 and Tailwind docs instead of relying on memory.
- Use the `frontend-design` plugin for new UI, within the existing primitives and design system (`docs/DesignSystem.md`).
- Verify UI with Playwright (MCP) against the local dev server (`http://127.0.0.1:8000/`, `db.sqlite3`) — that is a development database, so writes are fine. Never point it at production (`db_prod.sqlite3`). The user logs in themselves; don't create users or store credentials. A throwaway database is optional — see "UI smoke testing" in `docs/Development.md`.
- `C:\Projects\BIM-Release` is the production checkout (a separate clone of the same repo, with `db_prod.sqlite3` and the deploy scripts). Development happens only in `C:\Projects\BIM`; never edit files in, or run anything against, `BIM-Release` unless the user explicitly asks. Changes reach it by commit and push from `BIM`, then the user runs `deploy.bat` in `BIM-Release` (it pulls from GitHub). Never run `deploy.bat` / `rollback.bat` yourself.
- `.claude/hooks/guard.mjs` blocks edits to generated files (`backend/static/frontend/`, `backend/staticfiles/`) and asks before any `.status` assignment outside `services.py` (convention 1).
