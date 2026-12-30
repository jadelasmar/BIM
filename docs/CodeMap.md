# Code Map

This map describes where current BIM Nexus code lives and what each area owns.

## Root

```text
BIM/
  backend/
  frontend/
  docs/
  .vscode/
  README.md
  db.sqlite3
```

Legacy root-level Django packages, templates, and static folders were replaced by the current `backend/` layout.

## Backend

### `backend/manage.py`

Django command entry point. Run from `backend/`.

### `backend/bim/`

Configuration package:

- `settings.py`: installed apps, database, static/media, auth, email, configurable login administrator email, Vite dev server, DRF settings
- `urls.py`: root URL includes
- `asgi.py`
- `wsgi.py`

### `backend/apps/core/`

Shared shell and Command Center:

- `views.py`: builds `initial_data`, renders React shell, serves Command Center JSON
- `urls.py`: protected shell routes
- `ui_config.py`: backend UI labels, icons, tones
- `dashboard.py`: Command Center provider list (`DASHBOARD_PROVIDERS`)
- `backup_status.py`: administrators' backup card and alert, from `backend/backups/backup.log`
- `templatetags/vite.py`: Vite manifest/dev-server asset loading; reloads the manifest in debug mode and caches it in production

Important routes:

- `/`
- `/api/command-center/`
- `/inventory/`
- `/inventory/products/new/`
- `/inventory/products/<id>/`
- `/inventory/stock-units/new/`
- `/operations/`
- `/operations/receiving/`
- `/operations/receiving/new/`
- `/operations/receiving/<id>/`
- `/operations/deliveries/`
- `/operations/deliveries/new/`
- `/operations/deliveries/<id>/`
- `/operations/reservations/`
- `/operations/reservations/new/`
- `/operations/reservations/<id>/`
- `/operations/issues/`
- `/operations/issues/new/`
- `/operations/issues/<id>/`
- `/operations/repairs/`
- `/operations/repairs/new/`
- `/operations/repairs/<id>/`
- `/operations/upgrades/`, `new/`, `<id>/`
- `/operations/updaters/`, `new/`, `<id>/`, `<id>/rollout/`
- `/operations/client-requests/`, `new/`, `<id>/`
- `/orders/` (Orders board)
- `/suppliers/`
- `/suppliers/new/`
- `/suppliers/<id>/`
- `/clients/`
- `/clients/new/`
- `/clients/<id>/`
- `/assets/`
- `/knowledge-base/`
- `/settings/`

### `backend/apps/accounts/`

Account layer on top of Django auth:

- `admin.py`: admin user creation/editing behavior
- `backends.py`: email-or-username authentication backend
- `forms.py`: login and password setup forms
- `signals.py`: default group assignment
- `utils.py`: setup-link helper and `assignable_users()`, the one rule for user pickers
- `views.py`: login/setup React page data, including configured administrator email, safe login identifier restoration, and non-sensitive password-setup field preservation
- `urls.py`: login/setup routes

Important routes:

- `/accounts/login/`
- `/accounts/setup/<uidb64>/<token>/`

### `backend/apps/stock/`

Inventory business app:

- `models.py`: stock models
- `admin.py`: staff-friendly admin
- `serializers.py`: DRF serializers
- `api_views.py`: stock APIs
- `api_urls.py`: stock API routing
- `selectors.py`: reusable read queries for dashboards/app shell
- `tools/tasklogger-extension/` (browser extension: reads Tasklogger's companies in the user's own session for Update from Tasklogger)
- `employee_sync.py` (`parse_users` / `run_employee_sync`, behind Import from Tasklogger on the Employees page)
- `tasklogger_sync.py` (`parse_companies` / `plan_sync` / `apply_sync` / `run_sync`, behind the Update from Tasklogger button; the companies come from the browser extension)
- `client_duplicates.py`: `find_duplicate_client_pairs()` for the Merge Clients page; the merge itself is `merge_clients()` in `services.py`
  - also `old_client_matches()` (clients without a Client ID and their imported candidates)
- `services.py`: multi-model stock write workflows
- `activity.py`: the activity log feed (`activity_feed`, `EDIT_TYPES`), served by `ActivityLogAPIView`
- `reports.py`: read-only office reports (`stock_on_hand`, `movements_by_type`, `deliveries_by_client`), served by `ReportAPIView`
- `serial_lookup.py`: read-only serial lookup (`serial_lookup`, `serial_history`: client request steps plus `selectors.unit_journey`)
- `serials.py`: generates serials for units with no typed serial (flagged `serial_is_generated` by the serializers)
- `ics.py`: calendar file for one planned client upgrade (standard library only)
- `constants.py`: app label and permission strings
- `roles.py`: prepared Administrator, IT Support, and Viewer stock permissions; removes the legacy Operations Manager group
- `tests/`: backend and source-inspection tests, one `test_<area>.py` module per area; shared paths, fixtures and base classes in `tests/helpers.py`; `test_frontend_source.py` holds most React source assertions (a few sit in area modules, found by searching for `react_declarations` and `react_app_source`); `test_routes.py` checks every page URL, API route and frontend link
- `migrations/`: preserved migration history

Important API routes:

- `/api/stock/summary/`
- `/api/stock/products/`
- `/api/stock/products/<id>/`
- `/api/stock/product-units/`
- `/api/stock/product-units/<id>/`
- `/api/stock/receiving-records/`
- `/api/stock/receiving-records/<id>/`
- `/api/stock/receiving-records/<id>/cancel/`
- `/api/stock/deliveries/`
- `/api/stock/deliveries/<id>/`
- `/api/stock/deliveries/<id>/cancel/`
- `/api/stock/reservations/`
- `/api/stock/reservations/<id>/`
- `/api/stock/reservations/<id>/release/`
- `/api/stock/reservations/<id>/cancel/`
- `/api/stock/issues/`
- `/api/stock/issues/<id>/`
- `/api/stock/issues/<id>/return/`
- `/api/stock/repairs/`
- `/api/stock/repairs/<id>/`
- `/api/stock/repairs/<id>/resolve/`
- `/api/stock/suppliers/`
- `/api/stock/suppliers/<id>/`
- `/api/stock/clients/`
- `/api/stock/clients/<id>/`
- `/api/stock/brands/`
- `/api/stock/categories/`
- `/api/stock/client-upgrades/` (`<id>/`, `<id>/cancel/`, `<id>/calendar/`, `assignees/`, `week/`, `report/`)
- `/api/stock/updaters/` (`<id>/`, `<id>/rollout/`)
- `/api/stock/clients/<id>/upgrades/`
- `/api/stock/serial-lookup/` (`?q=`) and `/api/stock/serial-lookup/<id>/` (read-only)
- `/api/stock/client-requests/` (`<id>/`, `<id>/advance/`, `<id>/step-back/`, `<id>/cancel/`, `<id>/reserve/`, `handlers/`)

### `backend/apps/quotes/`

Quotation import from email (app label `bim_quotes`): `models.py` (`IncomingQuotation`), `parser.py` (`parse_quotation_text`), `pdf_text.py` (`extract_pdf_text`, pypdf), `matching.py` (client and product matching), `mailbox.py` (read-only IMAP reader, `ImapSettings` from `BIM_IMAP_*`), `services.py` (import, create request, dismiss), `management/commands/import_quotations.py`, `api_views.py` / `api_urls.py` / `serializers.py` (`/api/quotes/incoming/...`), `dashboard.py` (Needs Attention row), `admin.py` (read-only), `tests/` (synthetic quotation texts in `fixtures.py`, a fake IMAP client in `test_command.py`). `deploy/import-quotations.ps1` runs the command on production.

## Templates And Static

### `backend/templates/bim/react_app.html`

Minimal React mount template. It:

- writes `initial_data` into the page
- loads Vite dev assets when `BIM_VITE_DEV_SERVER` is set
- otherwise loads generated Vite assets through `manifest.json`

### `backend/static/frontend/`

Generated Vite output. Do not edit manually.

Expected generated files:

- `manifest.json`
- hashed JS/CSS/assets under `assets/`

These files are generated by `npm run build`; do not edit them manually.

### `backend/media/`

Uploaded media root. Product images currently use the model upload path `products_images/`.

## Frontend

### `frontend/src/main.jsx`

React entry point. Reads initial data from `#bim-nexus-initial-data` and mounts `<App />`.

### `frontend/src/App.jsx`

Lightweight app entry. Delegates rendering to `routes/AppRouter.jsx`.

### `frontend/src/routes/pageNavigation.js`

Swaps pages without a full load (links, Back/Forward, `navigate()`): see [Page loading](Frontend.md#page-loading).

### `frontend/src/routes/AppRouter.jsx`

The route table (`appRoutes`) and the page lookup, nothing else. First match wins, so order matters.

### `frontend/src/pages/`

| Path | Contents |
|---|---|
| `command-center/` | `CommandCenter.jsx`, `ModuleSummaryCards.jsx`, `RecentActivity.jsx` |
| `inventory/` | `InventoryPage.jsx` (products view, CSV export), `InventoryTable.jsx`, `InventoryUnitsView.jsx`, `stockUnitFilters.jsx`, `ProductDetail.jsx` (side panel), `ProductDetailsPage.jsx`, `productActivity.jsx` (record tabs, unit journey, movements), `ProductUnitRegister.jsx`, `EditUnitModal.jsx`, `productDisplay.jsx`, `AddProductPage.jsx`, `InventoryGroupsPage.jsx`, `SerialLookupPage.jsx` (serial search and unit timeline) |
| `system/` | `ActivityLogPage.jsx` (activity log), `NotFoundPage.jsx`, `PlaceholderPage.jsx` |
| `reports/` | `ReportsPage.jsx` (stock on hand, movements, deliveries by client; copy, print, CSV) |
| `stock-entry/` | `StockEntryPage.jsx`: Receive Stock (with From Request) and Add Unit |
| `operations/` | `OperationsPage.jsx`, `PendingActionsPage.jsx` |
| `operations/receiving/` | list, detail (no create page here: see `stock-entry/`) |
| `operations/deliveries/`, `reservations/`, `issues/`, `repairs/`, `removals/`, `client-returns/` | `<Name>RecordsPage.jsx` (page and table), `<Name>RecordDetailPage.jsx` (detail, edit panel, item table), `Create<Name>Page.jsx` |
| `operations/upgrades/` | list (with the This week and Upgraded report views from `upgradeViews.jsx`), detail, create, `upgradeForm.jsx` |
| `operations/updaters/` | list, create, detail, Plan Rollout |
| `operations/client-requests/` | list, create, detail, `clientRequestPanels.jsx`, `clientRequestForm.jsx` |
| `operations/incoming-quotations/` | `IncomingQuotationsPage.jsx` (list, dismiss), `components/quotations/QuotationReviewForm.jsx` (Create request form) |
| `orders/` | `OrdersBoardPage.jsx`, `orderPanels.jsx`, `orderDeliveryPanels.jsx`, `ordersBoard.js` |
| `master-data/` | supplier and client list and detail, `masterDataConfig.js`, `clientFilters.js`, `ClientRecordSections.jsx`, `MergeClientsPage.jsx` (`/clients/merge/`, helpers in `utils/clientMerge.js`), `TaskloggerSyncPanel.jsx` (Update from Tasklogger), `EmployeesPage.jsx` + `EmployeeImportPanel.jsx` (`/employees/`) |
| `admin/`, `system/` | Settings; placeholder and not-found pages |

### Shared frontend code

- `components/layout/Shell.jsx`: app shell, sidebar, topbar, theme toggle, account menu.
- `components/search/GlobalSearch.jsx` (topbar field) and `SearchPalette.jsx` (Ctrl K palette, `paletteActions`); both use `hooks/useGlobalSearch.js` (its pure part, `searchResultsCurrent`, in `utils/globalSearch.js`, tested by `frontend/tests/globalSearch.test.js`).
- `components/common/`: `display.jsx`, `forms.jsx`, `links.jsx` (`ClickableRow`, `RecordNumberLink`, `EntityLink`, `PartyLink`), `SearchableCreatableSelect.jsx`, `RecordHistory.jsx`, `AvailableCount.jsx`.
- `components/dashboard/`: `KpiGrid.jsx`, `NeedsAttention.jsx`.
- `components/stock/`: `genericUnits.jsx`, `unitPickers.jsx`.
- `components/party/partyPickers.jsx`, `ClientPicker.jsx`; `components/common/ClientMarkers.jsx`; `utils/clientMarkers.js`; `utils/clientSearch.js` (picker search rules); `components/product/` (`QuickAddProductModal.jsx`, `ProductGroupField.jsx`).
- `components/upgrades/UpgradeTable.jsx` (with the client page's upgrade section); `components/client-requests/ClientRequestTable.jsx` (with the client page's open requests).
- `hooks/useUpgradeResource.js`; `utils/` (see below).

### `frontend/src/pages/auth/AuthPages.jsx`

React login and password setup pages. Django remains authoritative for authentication; the pages add required-field UX, accessible error states, safe non-sensitive field preservation, password clearing after backend errors, accessible password visibility state, and the configured administrator mail link.

### `frontend/src/components/common/Icon.jsx`

Registry-backed icon component.

### `frontend/src/components/ui/`

Small reusable UI foundation:

- `Button.jsx`: shared action button variants and sizes
- `Card.jsx`: shared panel/card pieces
- `Badge.jsx`: status/tone badge display
- `Input.jsx`: shared input styling
- `SearchBar.jsx`: shared search field with icon
- `EmptyState.jsx`: shared empty panel display
- `index.js`: UI component exports

### `frontend/src/constants/`

- `icons.js`: single Lucide icon source
- `statusStyles.js`: status badge styles and status icon metadata
- `uiRegistry.js`: tone classes, workflow metadata and `timelineKindMeta` (serial lookup timeline markers)

ProductUnit status vocabulary:

- `available`
- `reserved`
- `issued`
- `sold`
- `repair`
- `removed`
- `inactive`

`returned` and `damaged` are not active stock-unit statuses.

### `frontend/src/hooks/useTheme.js`

Shared dark/light theme helpers.

### `frontend/src/utils/formatters.js`

Display formatting helpers for counts, dates, and currency.

### `frontend/src/utils/clipboard.js`

`copyText`: clipboard write with a fallback for plain-HTTP addresses.

### Other `frontend/src/utils/`

- `recordStatus.js`: status labels and classes per record type.
- `apiErrors.js` (`firstApiError`), `navigation.js` (`navigate`, `navigateAfterDelay`).
- `clientRequests.js` (stages, filters, links), `upgrades.js` (week days, Share week and Upgraded report text and CSV rows), `csv.js` (`downloadCsv`, used by Inventory and the Upgraded report).
- `shareMessages.js`: pure message drafts (`shareLinks` for `mailto:` / `wa.me`, `supplierPoMessage`, `clientSerialsMessage`); rendered by `components/common/ShareActions.jsx`; unit tests in `frontend/tests/shareMessages.test.js`.
- `requestSuppliers.js`: per-supplier grouping, order messages and payloads for a request bought from several suppliers; used with `components/common/SupplierOrderBlocks.jsx`; unit tests in `frontend/tests/requestSuppliers.test.js`.

### `frontend/src/assets/brand/`

Editable logos:

- `logo-primary.svg`
- `logo-white.svg`

### `frontend/src/styles.css`

Tailwind directives, theme CSS variables, and light-theme overrides.

### Signatures and printable notes

- `backend/apps/stock/signatures.py`: signable-record registry, PNG validation, `add_record_signature` (no stock side effects).
- `RecordSignature` in `models.py`; API views in `api_views.py` (`/api/stock/signatures/`, `signatures/<id>/image/`).
- `frontend/src/components/signature/SignaturePad.jsx`: drawing pad.
- `frontend/src/components/print/RecordNote.jsx` (the one note layout), `noteTypes.js` (per-type fields), `PrintPreview.jsx` (overlay + `window.print()`).
- `components/signature/SignatureSection.jsx` and `components/print/PrintNoteButton.jsx`; print CSS in `styles.css`.

## Important Flows

### Protected App Load

```text
GET /
  -> apps.core.views.module_launcher
  -> builds initial_data
  -> includes role-aware stock action permission flags
  -> renders backend/templates/bim/react_app.html
  -> React mounts from frontend/src/main.jsx
  -> AppRouter chooses page from currentPath
```

### Login

```text
GET/POST /accounts/login/
  -> apps.accounts.views.login_view
  -> Django validates credentials
  -> React renders login page from page data
```

### Product Creation

```text
React Add Product page
  -> POST /api/stock/products/
  -> ProductSerializer
  -> Product.save() generates SKU
```

### Delivery Creation

```text
React Create Delivery page
  -> GET /operations/deliveries/new/
  -> POST /api/stock/deliveries/
  -> DeliveryRecordSerializer.create()
  -> services.create_delivery_record()
  -> creates DeliveryRecord and DeliveryItem rows
  -> marks selected ProductUnit rows sold
  -> writes StockMovement delivered rows
  -> redirects to /operations/deliveries/<id>/ when the API responds with an id
```

### Delivery Record Detail API

```text
GET /api/stock/deliveries/<id>/
  -> DeliveryRecordDetailAPIView
  -> DeliveryRecordSerializer
  -> returns delivery header and delivered item lines
```

### Delivery Correction

```text
React Delivery Record detail
  -> PATCH /api/stock/deliveries/<id>/
  -> DeliveryRecordCorrectionSerializer.update()
  -> services.update_delivery_record_header()
  -> updates safe header fields and item notes only

React Delivery Record detail
  -> POST /api/stock/deliveries/<id>/cancel/
  -> DeliveryRecordCancelSerializer.save()
  -> services.cancel_delivery_record()
  -> cancels only when linked ProductUnit rows are still active, sold, and linked to this delivery
  -> writes StockMovement delivery_cancelled rows
```

### Delivery Records List

```text
GET /operations/deliveries/
  -> apps.core.views.module_launcher
  -> React AppRouter renders DeliveryRecordsPage
  -> GET /api/stock/deliveries/
  -> DeliveryRecordSerializer returns records and items
```

### Reservation Creation

```text
React Create Reservation page
  -> GET /operations/reservations/new/
  -> POST /api/stock/reservations/
  -> ReservationRecordSerializer.create()
  -> services.create_reservation_record()
  -> creates ReservationRecord and ReservationItem rows
  -> marks selected ProductUnit rows reserved
  -> writes StockMovement reserved rows
  -> redirects to /operations/reservations/<id>/ when the API responds with an id
```

### Reservation Release

```text
React Reservation Record detail
  -> POST /api/stock/reservations/<id>/release/
  -> ReservationReleaseSerializer.save()
  -> services.release_reservation_record()
  -> releases only when linked ProductUnit rows are still active, reserved, and linked to this reservation
  -> writes StockMovement reservation_released rows
```

### Reservation Records List

```text
GET /operations/reservations/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ReservationRecordsPage
  -> GET /api/stock/reservations/
  -> ReservationRecordSerializer returns records and items
```

### Reservation Record Detail

```text
GET /operations/reservations/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ReservationRecordDetailPage
  -> GET /api/stock/reservations/<id>/
  -> ReservationRecordSerializer returns one record and reserved item lines
```

### Issue Creation

```text
React Create Issue page
  -> GET /operations/issues/new/
  -> POST /api/stock/issues/
  -> IssueRecordSerializer.create()
  -> services.create_issue_record()
  -> creates IssueRecord and IssueItem rows
  -> marks selected ProductUnit rows issued
  -> writes StockMovement issued rows
  -> redirects to /operations/issues/<id>/ when the API responds with an id
```

### Stock For An Employee

```text
React Receive Stock page (Destination)
  -> POST /api/stock/receiving-records/ (assign_to... or reserve_for_internal...)
  -> services.create_receiving_record()
  -> services.create_issue_record() or create_reservation_record(), same transaction

React Reservation detail (Assign)
  -> /operations/issues/new/?reservation=<id>
  -> POST /api/stock/issues/ with from_reservation
  -> services.create_issue_record()
  -> services.release_reservation_record(), then the assignment
```

### Issue Return

```text
React Issue Record detail
  -> POST /api/stock/issues/<id>/return/
  -> IssueReturnSerializer.save()
  -> services.return_issue_record()
  -> returns only when linked ProductUnit rows are still active, issued, and linked to this issue
  -> writes StockMovement issue_returned rows
```

### Issue Records List

```text
GET /operations/issues/
  -> apps.core.views.module_launcher
  -> React AppRouter renders IssueRecordsPage
  -> GET /api/stock/issues/
  -> IssueRecordSerializer returns records and items
```

### Issue Record Detail

```text
GET /operations/issues/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders IssueRecordDetailPage
  -> GET /api/stock/issues/<id>/
  -> IssueRecordSerializer returns one record and issued item lines
```

### Repair Creation

```text
React Create Repair page
  -> GET /operations/repairs/new/
  -> POST /api/stock/repairs/
  -> RepairRecordSerializer.create()
  -> services.create_repair_record()
  -> creates RepairRecord and RepairItem rows
  -> marks selected ProductUnit rows repair
  -> writes StockMovement sent_to_repair rows
  -> redirects to /operations/repairs/<id>/ when the API responds with an id
```

### Repair Resolution

```text
React Repair Record detail
  -> POST /api/stock/repairs/<id>/resolve/
  -> RepairResolveSerializer.save()
  -> services.resolve_repair_record()
  -> resolves only when linked ProductUnit rows are still active, repair, and linked to this repair
  -> writes StockMovement repair_resolved rows for repair to available
  -> writes StockMovement repair_deactivated rows for repair to inactive
```

### Repair Records List

```text
GET /operations/repairs/
  -> apps.core.views.module_launcher
  -> React AppRouter renders RepairRecordsPage
  -> GET /api/stock/repairs/
  -> RepairRecordSerializer returns records and items
```

### Repair Record Detail

```text
GET /operations/repairs/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders RepairRecordDetailPage
  -> GET /api/stock/repairs/<id>/
  -> RepairRecordSerializer returns one record and repair item lines
```

### Client Return Creation

```text
React Create Client Return page
  -> GET /operations/client-returns/new/
  -> POST /api/stock/client-returns/
  -> ClientReturnRecordSerializer.create()
  -> services.create_client_return_record()
  -> creates ClientReturnRecord and ClientReturnItem rows
  -> validates selected ProductUnit rows are active sold units linked to completed delivery items
  -> marks selected ProductUnit rows available or repair
  -> clears sold_date
  -> writes StockMovement client_returned_available or client_returned_repair rows
  -> redirects to /operations/client-returns/<id>/ when the API responds with an id
```

### Generic Units In Pickers

```text
React unit picker (Delivery, Reservation, Issue, Repair, Removal)
  -> GET /api/stock/product-units/?status=available (rows carry serial_is_generated)
  -> buildUnitPickerRows merges generic units per product into one quantity row
  -> quantity resolves to the oldest unit ids in the browser
  -> the usual POST with unit_ids (services unchanged)

React Create Client Return
  -> GET /api/stock/client-returns/returnable-units/ (real serials)
  -> GET /api/stock/client-returns/returnable-generic-groups/ (generic units per product and client, oldest delivery first)
  -> POST /api/stock/client-returns/ with unit_ids
```

### Client Return Records List

```text
GET /operations/client-returns/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ClientReturnRecordsPage
  -> GET /api/stock/client-returns/
  -> ClientReturnRecordSerializer returns records and items
```

### Client Return Record Detail

```text
GET /operations/client-returns/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ClientReturnRecordDetailPage
  -> GET /api/stock/client-returns/<id>/
  -> ClientReturnRecordSerializer returns one record and returned item lines
```

### Delivery Record Detail

```text
GET /operations/deliveries/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders DeliveryRecordDetailPage
  -> GET /api/stock/deliveries/<id>/
  -> DeliveryRecordSerializer returns one record and delivered item lines
```

### Receiving Creation

```text
React Receive Stock page
  -> GET /operations/receiving/new/
  -> POST /api/stock/receiving-records/ (typed serial_numbers + auto_serial_count)
  -> ReceivingRecordSerializer.create() generates the missing serials (serials.py)
  -> services.create_receiving_record() (unchanged)
  -> the serializer flags the generated units serial_is_generated in the same transaction
  -> creates ReceivingRecord and ReceivingItem rows
  -> creates/links ProductUnit rows when serial numbers are supplied
  -> writes StockMovement received rows for linked units
```

### Receiving Correction

```text
React Receiving Record detail
  -> PATCH /api/stock/receiving-records/<id>/
  -> ReceivingRecordCorrectionSerializer.update()
  -> services.update_receiving_record_header()
  -> updates safe header fields and line cost/notes only

React Receiving Record detail
  -> POST /api/stock/receiving-records/<id>/cancel/
  -> ReceivingRecordCancelSerializer.save()
  -> services.cancel_receiving_record()
  -> cancels only when linked ProductUnit rows are still active and available
  -> writes StockMovement receiving_cancelled rows
```

Manual Add Unit remains separate:

```text
React Add Unit page
  -> POST /api/stock/product-units/
  -> ProductUnitSerializer
  -> creates ProductUnit rows directly
  -> writes StockMovement manual_add rows
```

### Client Request

```text
React Orders board panels
  -> the same endpoints as the pages below: client-requests/<id>/advance/ and reserve/,
     client-requests/ (New order), receiving-records/ with request_line, deliveries/ with from_reservation, signatures/

React Client Request detail
  -> POST /api/stock/client-requests/<id>/advance/ -> services.advance_client_request()
  -> POST /api/stock/client-requests/<id>/reserve/ -> services.reserve_client_request_stock()
  -> services.create_reservation_record(), items linked with request_line

React Receive Stock (From Request)
  -> POST /api/stock/receiving-records/ with item_inputs[].request_line
  -> services.create_receiving_record() -> one create_reservation_record() per request

Reservation release / delivery create or cancel / receiving cancel
  -> services.sync_client_request() sets Received, Delivered or the manual stage
  -> RecordChange rows (the request's timeline)
```

### Client Upgrade Rollout

```text
React Plan Rollout page
  -> GET /api/stock/updaters/<id>/rollout/ (clients, current version, existing record)
  -> POST /api/stock/updaters/<id>/rollout/ {entries}
  -> UpgradeRolloutSerializer.save()
  -> services.plan_client_upgrade_rollout() (atomic; skips clients who already have it)
  -> creates ClientUpgradeRecord rows; no stock units, no movements
```

### Product Movement History

```text
GET /inventory/products/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ProductDetailsPage
  -> GET /api/stock/products/<id>/movements/
  -> ProductStockMovementListAPIView
  -> StockMovementSerializer returns recent movement rows
  -> the Receiving and Deliveries tabs GET receiving-records/ and deliveries/ with ?product=<id>
     (useProductRecords, ProductRecordsPanel)
```

### Receiving Records List

```text
GET /operations/receiving/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ReceivingRecordsPage
  -> GET /api/stock/receiving-records/
  -> ReceivingRecordSerializer returns records and items
```

### Receiving Record Detail

```text
GET /operations/receiving/<id>/
  -> apps.core.views.module_launcher
  -> React AppRouter renders ReceivingRecordDetailPage
  -> GET /api/stock/receiving-records/<id>/
  -> ReceivingRecordSerializer returns one record and item lines
```

## Main Technical Debt

- The frontend is one bundle; pages are not lazy-loaded.
- Frontend API calls are inline.
- More UI patterns should move into `components/ui/` only when repeated by current screens.
- Receiving edit/cancel is intentionally limited to office-safe correction fields.
- Delivery edit/cancel is intentionally limited to office-safe correction fields.
- Product movement history now has a backend ledger, but full movement reports are not implemented yet.
- Asset/report modules are placeholders or partial.
- `Product.image` still uploads to `products_images/`.
