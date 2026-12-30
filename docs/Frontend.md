# Frontend

The frontend is a React/Vite/Tailwind app under `frontend/`.

## Source Structure

```text
frontend/src/
  App.jsx
  main.jsx
  styles.css
  assets/
  components/    shared by more than one area
  constants/
  hooks/
  pages/         one folder per area
  routes/        AppRouter.jsx: route table and page lookup only
  utils/         shared plain helpers
```

## File layout rules and duplicated tokens

- `routes/AppRouter.jsx` holds only the route table and the page lookup. Do not add components or helpers to it.
- A page goes in `pages/<area>/`, one page or a few closely related pages (with their own tables and panels) per file.
- What more than one area uses goes in `components/`, `utils/` or `hooks/`, and those never import from `pages/`. Pages may import from another page file when they show the same thing (Pending Actions reuses the record tables).
- No file over about 60 KB. No `frontend/src/lib/`: `.gitignore` ignores `lib/` folders.
- Exports are named; only `AppRouter.jsx` and a few older leaf components use a default export.
- The stock tests read the source by top-level function or constant name (`react_declarations` and `react_app_source` in `backend/apps/stock/tests/helpers.py`), so moving code does not break them, and renaming or splitting a declaration means updating the tests that name it. A top-level name must be unique across `frontend/src` for those tests.
- Pages load per file; see [Page loading](#page-loading).
- `pages/auth/AuthPages.jsx` (login and password setup) posts server-rendered form actions; it is not API-driven.
- UI tokens are duplicated by design: `backend/apps/core/ui_config.py` (icon, label and tone per feature key) mirrors `constants/uiRegistry.js` and `constants/statusStyles.js`. The backend sends rendering hints in `initial_data`; the frontend keeps its own copy for client-rendered pages that get no fresh server data.
- Assets and Knowledge Base are stubbed everywhere on purpose (`disabled_ui_item(...)`, `enabled: False`, `href: None`). They are future modules, not missing features.

## Entry Flow

- `main.jsx` reads JSON from `#bim-nexus-initial-data`.
- `App.jsx` is a lightweight wrapper.
- `routes/AppRouter.jsx` selects the page based on Django-provided data and `currentPath`.

## Routing

React does not use a client router package. Route selection is centralized in `AppRouter.jsx`.

Important rendered routes:

- `/` Command Center
- `/inventory/` Inventory list
- `/inventory/products/new/` Add Product
- `/inventory/products/<id>/` Product Details
- `/inventory/stock-units/new/` Add Unit
- `/operations/` Operations hub
- `/operations/receiving/` Receiving Records list
- `/operations/receiving/new/` Receive Stock
- `/operations/receiving/<id>/` Receiving Record detail
- `/operations/deliveries/` Delivery Records list
- `/operations/deliveries/new/` Create Delivery
- `/operations/deliveries/<id>/` Delivery Record detail
- `/operations/reservations/` Reservation Records list
- `/operations/reservations/new/` Create Reservation
- `/operations/reservations/<id>/` Reservation Record detail
- `/operations/issues/` Issue Records list
- `/operations/issues/new/` Create Issue
- `/operations/issues/<id>/` Issue Record detail
- `/operations/repairs/` Repair Records list
- `/operations/repairs/new/` Create Repair
- `/operations/repairs/<id>/` Repair Record detail
- `/operations/client-returns/` Client Return Records list
- `/operations/client-returns/new/` Create Client Return
- `/operations/client-returns/<id>/` Client Return Record detail
- `/operations/upgrades/` Client Upgrades list
- `/operations/upgrades/new/` Add Client Upgrade
- `/operations/upgrades/<id>/` Client Upgrade detail
- `/operations/updaters/` Updaters list
- `/operations/updaters/new/` Add Updater
- `/operations/updaters/<id>/` Updater detail
- `/operations/updaters/<id>/rollout/` Plan Rollout
- `/orders/` Orders board (`?new=1` opens New order; `?q=` and `?col=` filter it, as the Needs action buttons do)
- `/serial-lookup/` Serial Lookup (`?q=<serial>&unit=<id>`, the link of a global search unit result)
- `/operations/client-requests/` Client Requests list
- `/operations/client-requests/new/` New Client Request
- `/operations/client-requests/<id>/` Client Request detail
- `/suppliers/` Supplier list
- `/suppliers/new/` Create Supplier
- `/suppliers/<id>/` Supplier detail/edit
- `/clients/` Client list
- `/clients/new/` Create Client
- `/clients/<id>/` Client detail/edit
- `/settings/` Settings
- `/accounts/login/` Login
- `/accounts/setup/<uid>/<token>/` Password setup

## Pages

| Folder under `pages/` | Pages |
|---|---|
| `auth/` | Login, password setup |
| `command-center/` | Command Center, its module cards and Recent Activity |
| `inventory/` | Inventory (products and stock units), product details, add/edit product, product groups, Serial Lookup |
| `stock-entry/` | Receive Stock and Add Unit (one page, two modes) |
| `operations/` | Operations hub, Pending Actions, and one folder per workflow: `receiving/`, `deliveries/`, `reservations/`, `issues/`, `repairs/`, `removals/`, `client-returns/`, `upgrades/`, `updaters/`, `client-requests/` |
| `master-data/` | Supplier and client list and detail (one generic pair) |
| `admin/` | Settings |
| `system/` | "Coming later" placeholder, not found |

The login page keeps Django form authentication authoritative while providing client-side required-field feedback for the email/username and password fields. Failed authentication restores only the trimmed email/username through Django initial data; passwords are never restored. The password visibility control uses state-aware `Eye` and `EyeOff` icons, and the account-access mail link uses the backend-configured `BIM_ADMIN_EMAIL` value.

The password setup page preserves submitted username, first name, and last name after backend validation errors. Both password fields always return empty after a failed submission. Required-field feedback is handled client-side before submission while Django remains authoritative for password strength, mismatch, token validity, and successful account creation.

The Command Center dashboard focuses on stock KPIs, system overview shortcuts, recent activity, recent deliveries, and recent receiving. Module navigation belongs in the sidebar rather than a duplicate dashboard modules section. Topbar Quick Add is limited to the common fast actions: Add Product, Add Unit, Receive Stock, and Create Delivery. Reservations, issues, repairs, client returns, receiving records, delivery records, and future movement history belong in the Operations hub. Supplier and Client cards show real active master-data counts and open the simple master-data modules.

A Needs Attention row or module-card stat with no `href` renders as plain text, without hover or chevron (the administrators' backup status has no page to open).

The Command Center's panel is titled "Needs action". Above the count rows it lists one row per record waiting on the team (`dashboard.actions`, at most 8, red first then the longest waiting, with `actionsTotal` for the "And N more" line): record number, client, what it waits for and for how long, and one outline button (`actionLabel`). The rows come from the providers (see [Backend](Backend.md#extending-the-stock-app)); a user without the write permission gets "Open" instead of the action word. Count rows listed in `dashboard.actionsCover` (the same records as action rows, such as overdue client upgrades) are left out, so each record counts once.

## Serial Lookup and the search palette

- **Serial Lookup** (`pages/inventory/SerialLookupPage.jsx`, sidebar item "Serial Lookup", needs `canViewStockUnits`): a large field takes a full or partial serial, typed or scanned (`ScanButton`). Every unit is searched, sold, removed, deactivated and long-delivered ones included; the exact serial comes first, and a single or exact match opens by itself. The left list shows serial, status badge, product and where it is; the right card shows the chosen unit (copyable serial, product link, where it is now) and its history as a vertical timeline, oldest first: the client request steps (requested, ordered with supplier and PO, serial sent to accounting) when the user can view requests, then every stock movement, each with its record number as a link, the date and who did it. The history needs `canViewMovementHistory`; without it the page says so. No cost or price is shown. Query and unit stay in the URL.
- **Search palette** (`components/search/SearchPalette.jsx`): Ctrl K / Cmd K (or the shortcut chip in the topbar field) opens a centred dialog on the same endpoint as the topbar field (`hooks/useGlobalSearch.js` serves both). Results are grouped Serials, Clients and orders, Products, Other records, then Actions (Serial lookup for the typed text, Receive stock, New request, Orders board, New delivery), each action only with its permission flag. Arrow keys move, Enter opens (not while the list still holds the previous query's results: `useGlobalSearch` returns `resultsCurrent`, from `utils/globalSearch.js`), Escape or a click on the scrim closes; focus returns to where it was. A record type added to `global_search()` appears under "Other records" with no frontend change unless it belongs in a named section (`PALETTE_SECTIONS`). The topbar field and its dropdown still work as before.

## Components

Reusable components:

- `components/common/Icon.jsx`
- `components/ui/Button.jsx`
- `components/ui/Card.jsx`
- `components/ui/Badge.jsx`
- `components/ui/Input.jsx`
- `components/ui/SearchBar.jsx`
- `components/ui/EmptyState.jsx`

Shared building blocks:

- `components/layout/Shell.jsx` (sidebar with "Workspace", "Directory" (Clients, Suppliers, Employees; only the ones the user may view, from `navigation.directory`) and "System" groups, one `NavSection` component, an orange active item, a topbar **+ New** menu (`NewMenu.jsx`: every create action the user has permission for, from `data.routes`) and breadcrumbs under the topbar (`Breadcrumbs.jsx`, trail from the address by `utils/breadcrumbTrail.js`; none on top-level pages), sticky blurred topbar, theme toggle, account menu); `components/search/GlobalSearch.jsx` (the topbar field; Ctrl K / Cmd K opens `SearchPalette.jsx`).
- `components/common/`: `display.jsx` (`Status`, `PanelHeader`, `SectionTitle`, `DetailRow`, `TableMessage`), `forms.jsx` (`FormSection`, `Field`, inputs, `SavingOverlay`), `links.jsx` (clickable rows and references), `SearchableCreatableSelect.jsx`, `RecordHistory.jsx`, `AvailableCount.jsx`.
- `components/dashboard/` (`KpiGrid`, `NeedsAttention`), `components/stock/` (generic units, unit pickers), `components/party/` (party pickers and payloads), `components/product/` (quick add product, product group field).
- `components/upgrades/UpgradeTable.jsx` and `components/client-requests/ClientRequestTable.jsx`, also used on the client page.
- `components/print/`, `components/signature/`.

Keep components small and extract only when reused or clearly feature-specific.

## Constants

- `constants/icons.js`: single Lucide icon source.
- `constants/statusStyles.js`: status badge classes and status icon metadata.
- `constants/uiRegistry.js`: frontend tones and workflow metadata.

Inventory stock status filters and badges use the office-ready ProductUnit set: available, reserved, issued, sold, repair, removed, and inactive. Returned and damaged are not exposed as active stock statuses.

## Hooks

- `hooks/useTheme.js`: theme storage key, current theme, and theme application.

- `hooks/useUpgradeResource.js`: load one URL with loading and error state (used well beyond upgrades; the name is older than its use).

## Utilities

- `utils/formatters.js`: count, date, and currency display helpers.
- `utils/recordStatus.js`: status labels and classes for every record type.
- `utils/apiErrors.js` (`firstApiError`), `utils/navigation.js` (`navigate`, `navigateAfterDelay`), `utils/clientRequests.js`, `utils/upgrades.js`, `utils/clipboard.js`.

## Assets

Editable brand assets:

- `frontend/src/assets/brand/logo-primary.svg`
- `frontend/src/assets/brand/logo-white.svg`

Generated hashed copies appear under `backend/static/frontend/assets/` after build.

## State Management

There is no global state library. Current state is local React state inside pages/components.

Add context only when state is genuinely shared across separate feature areas.

## API Access

API URLs are provided through Django `initial_data.api`. Current fetch calls are inline in the page and component files.

Create a service layer when fetch logic becomes shared across multiple pages.

Current Receiving Records integration:

- `/operations/receiving/new/` submits Receive Stock through `initial_data.api.receivingRecords`.
- Receive Stock creates one operational receiving record with item inputs, quantity-matched serial numbers, supplier/date/reference details, and reference-only costs.
- **Destination** (after Supplier, and in the Summary panel): Keep in stock (default), Reserve for... (Client or Employee) or Assign to employee. Each choice shows only with the matching create permission; ticked product lines go to the destination and unticked lines stay available. Add Unit has no Destination.
- On success, Receive Stock redirects to `/operations/receiving/<id>/` when the API returns an id, otherwise back to the receiving records list.
- `/inventory/stock-units/new/` remains the manual Add Unit flow and still creates `ProductUnit` rows directly.
- `/operations/receiving/` renders a real list screen (`pages/operations/receiving/`).
- The screen fetches `/api/stock/receiving-records/` through `initial_data.api.receivingRecords`.
- It shows operational receiving numbers, supplier/manual source, received date, reference number, item totals, and recorded status.
- Loading, empty, and error states reuse the existing table and empty-state patterns.
- Command Center receiving counts and recent receiving panels use real receiving records only. Manual Add Unit activity is direct inventory maintenance and is not shown as a receiving record.
- `/operations/receiving/<id>/` fetches one record through `initial_data.api.receivingRecordDetail`.
- The detail screen shows source, dates, reference, status, creator, notes, item lines, serial/unit links, and reference-only costs.
- The detail screen supports safe correction actions only:
  - Edit Details updates supplier, received date, reference number, notes, item cost, and item notes.
  - Cancel Record requires a cancellation reason and uses the receiving cancel API.
  - Product, quantity, and serial mistakes are handled by cancelling and recreating the record when linked units are still unused.
- If cancellation is blocked because a linked stock unit is already used, the detail screen shows the backend operational message.

Current Supplier and Client integration:

- `/suppliers/` and `/clients/` render simple master-data list screens.
- `/suppliers/new/`, `/clients/new/`, `/suppliers/<id>/`, and `/clients/<id>/` render create/edit screens for name, contact person, phone, email, notes, and active status.
- Receive Stock can select or create a Supplier inline.
- Create Delivery has an optional Receiver text field right after Client (and in its Summary panel), and can select or create a Client inline. The API still sends `customer_name` for compatibility while linking the `client` master record.
- Create Client Return can select or create a Client inline.
- Supplier/Client create and edit buttons use backend-provided permission flags. Viewer can read these pages but does not see save/create controls.

Current Product Details movement integration:

- `/inventory/products/<id>/` fetches product movement history through `initial_data.api.productMovements`, 50 at a time (`?limit=50`); the Movements tab shows the true total and a **Load more** button.
- The Product Details movement count uses real `StockMovement` rows instead of the previous placeholder count.
- The Movement History panel lists recent movement date, type, serial, from/to status, reference, user, and notes.
- Recent Activity on product detail is based on movement rows instead of inferring activity from current `ProductUnit.status`.
- If the user lacks stock movement view access, the page shows a permission-aware movement message and preserves product/unit detail behavior.

Product Details record tabs:

- **Receiving** and **Deliveries** list the records that include the product (number, date, supplier or client, this product's quantity, status), newest first, as clickable rows. Cancelled records are listed with their quantity and Cancelled status. The tab badge counts records and reads "-" while loading or without the record's view permission.
- **Documents** is still "Coming later": there is no document model.

Current Reservation Records integration:

- `/operations/reservations/new/` submits Create Reservation through `initial_data.api.reservations`.
- The create screen loads active available stock units only and prevents selecting units that are already reserved, sold, inactive, or otherwise unavailable.
- On success, Create Reservation redirects to `/operations/reservations/<id>/` when the API returns an id, otherwise back to the reservation records list.
- `/operations/reservations/` renders a real list screen (`pages/operations/reservations/`).
- The screen fetches `/api/stock/reservations/` through `initial_data.api.reservations`.
- It shows reservation number, reserved-for text, reason, expected release date, unit totals, and status.
- `/operations/reservations/<id>/` fetches one record through `initial_data.api.reservationDetail`.
- The detail screen shows reservation metadata, reserved item lines, and a Release Reservation action.
- An active reservation for a client offers Create Delivery; one for an employee offers **Assign** (needs the create-assignment and release-reservation permissions); a supplier reservation offers neither.
- A reservation turned into an assignment links to it and reads "Assigned" (its stored status is `released`).
- Releasing a reservation requires a reason and returns linked untouched reserved units to available stock.
- Reserved units must be released before they can be delivered.

Current Assignment (Issue) integration:

- `/operations/issues/new/` submits Create Assignment through `initial_data.api.issues`.
- The create screen loads active available stock units only. With `?reservation=<id>` (the Assign button) it mirrors delivering a reservation: the employee is prefilled and editable, the units are fixed to the reservation, the unit search and Remove column are hidden, and the POST sends `from_reservation`.
- On success it redirects to `/operations/issues/<id>/` when the API returns an id, otherwise back to the assignment list.
- `/operations/issues/` lists assignment number, assigned to, dates, unit totals and status.
- `/operations/issues/<id>/` shows the assignment details (with From Reservation when it came from one), assigned item lines, and a Return Assignment action.
- Returning an assignment requires a reason and returns linked untouched assigned units to available stock.
- Assigned units must be returned before they can be delivered.

## "Assigned" and temporary wording

Items for staff are assigned, never delivered. An assignment with no expected return date reads **Assigned**; one with a date is temporary.

- Names that cover both kinds say "Assignment": the page, search group, Recent Activity type, Create / Return Assignment, CSV column `Issued`.
- An assignment with no expected return date is not pending work. Pending Actions (card and page), the Command Center "Temporary assignments" stat (linked to Pending Actions), the Operations "temporary, out now" count, the overdue row and the Assignments page "Temporary Assignments" card count dated assignments only (`isTemporaryAssignment` / `selectors.pending_issue_count`). Permanent ones still show as Assigned in Stock Units, on the product page and in the Assignments list.
- One active record reads `Assigned` or `Temporary` (`assignmentStatusLabel` in `utils/formatters.js`: list, detail, printed note; Recent Activity gets the same from the server).
- A unit held by an undated assignment has the status label `Assigned` instead of `Issued`, and its movement reads `Assigned` (both from the server; `genericGroupKey` includes the label).
- "Temporary assignment is overdue" stays, since only dated assignments can be overdue. Counts that mix both kinds (KPI cards, stock bars, group tiles, status filters) keep "Issued", as do the raw status codes in the movement table.

Current Repair Records integration:

- `/operations/repairs/new/` submits Create Repair through `initial_data.api.repairs`.
- The create screen loads active available stock units only and prevents selecting units that are reserved, issued, sold, inactive, repair, or otherwise unavailable.
- On success, Create Repair redirects to `/operations/repairs/<id>/` when the API returns an id, otherwise back to the repair records list.
- `/operations/repairs/` renders a real list screen (`pages/operations/repairs/`).
- The screen fetches `/api/stock/repairs/` through `initial_data.api.repairs`.
- It shows repair number, reason, location/technician, expected resolution date, unit totals, and status.
- `/operations/repairs/<id>/` fetches one record through `initial_data.api.repairDetail`.
- The detail screen shows repair metadata, repair item lines, and a Resolve Repair action.
- Resolving a repair requires resolution notes and moves linked untouched repair units either back to available or to inactive.
- Reserved units must be released/cancelled first, issued units must be returned first, and sold units must go through Client Return before repair.

Current Client Return integration:

- `/operations/client-returns/new/` submits Create Client Return through `initial_data.api.clientReturns`.
- The create screen loads active sold stock units and lets the user choose either Return to available or Send to repair.
- The backend still requires selected units to be linked to active items on completed delivery records.
- On success, Create Client Return redirects to `/operations/client-returns/<id>/` when the API returns an id, otherwise back to the client return records list.
- `/operations/client-returns/` renders a real list screen (`pages/operations/client-returns/`).
- The screen fetches `/api/stock/client-returns/` through `initial_data.api.clientReturns`.
- It shows return number, original delivery number when available, client, received-from text, return date, unit totals, and resolution.
- `/operations/client-returns/<id>/` fetches one record through `initial_data.api.clientReturnDetail`.
- The detail screen shows return metadata and returned item lines with original delivery number, product, SKU, serial number, current unit status, and notes.
- Delivery detail includes a Create Client Return action that opens the create screen with the delivery id in the URL.
- Client Return is clearly labelled as not delivery cancellation and not a financial refund or credit.

Current Delivery Records integration:

- `/operations/deliveries/new/` submits Create Delivery through `initial_data.api.deliveries`.
- On success, Create Delivery redirects to `/operations/deliveries/<id>/` when the API returns an id, otherwise back to the delivery records list.
- `/operations/deliveries/` renders a real list screen (`pages/operations/deliveries/`).
- The screen fetches `/api/stock/deliveries/` through `initial_data.api.deliveries`.
- It shows delivery number, client, receiver, delivery date, unit totals, and status.
- Loading, empty, and error states reuse the existing table and empty-state patterns.
- `/operations/deliveries/<id>/` fetches one record through `initial_data.api.deliveryDetail`.
- The detail screen shows client, receiver, delivery date, status, creator, notes, total units, and delivered item lines with product, SKU, unit id, serial number, unit status, and notes.
- The detail screen supports safe correction actions only:
  - Edit Details updates client, receiver (right after Client), invoice number, delivery date, notes, and item notes.
  - Cancel Record requires a cancellation reason and uses the delivery cancel API.
  - Wrong delivered unit, product, or serial mistakes are handled by cancelling and recreating the record when linked units are still untouched sold units.
- If cancellation is blocked because a linked stock unit is no longer an untouched sold unit, the detail screen shows the backend operational message.

## Client versions and upgrades

In `pages/operations/upgrades/`, `pages/operations/updaters/` and `components/upgrades/`; the grouping comes from the server's `due_group`, never the browser clock.

- `UpgradeTable` is the one upgrade table (upgrades list, updater page, client page): grouped headings with counts, clickable rows, **Add to calendar** (`AddToCalendarLink`) on open upgrades with a planned date, **Mark Upgraded** with edit permission.
- The upgrades page has three views, a segmented control under the header (`view` in the URL): **List** (below), **This week** and **Upgraded report** (`upgradeViews.jsx`).
- This week: an Overdue lane (tinted red) and Monday to Sunday columns with big date numbers, today highlighted in orange, from `client-upgrades/week/` (the server decides today and overdue). One card per upgrade links to its record; its left edge is red (overdue), green (done) or orange (planned), with the state also in words, and the technician's initials avatar. Previous / This week / Next (`week` in the URL). **Share week** copies the text from `upgradeWeekText` (`utils/upgrades.js`) with the usual toast.
- Upgraded report: From / To (default the server's current month; `from`, `to` in the URL) and a table of Date, Client, From version, To version, Technician, Record, each row opening the record. **Copy as text** (`upgradedReportText`), **Print** (white A4 sheet in the print portal) and **Download CSV** (`utils/csv.js`). No prices.
- Upgrades list: groups Overdue, Today, This week, Later, Upgraded (empty ones shown under All); Cancelled has its own chip. KPI cards, chips and a **My upgrades** toggle. `q`, `filter`, `client`, `updater` and `mine` live in the URL, so the Command Center links land on their rows. Chip counts follow the client, updater and My upgrades choices.
- Upgrade form and edit panel (`UpgradeFormFields`): Date, Planned Time (hidden for Upgraded), Client, Status, Updater (pick list of active updaters; no free text), Assigned To, Notes. Summary and detail rows use the same order.
- Updaters: list with Overdue / Planned / Upgraded counts; detail with edit, Edit History and every client grouped Overdue, Planned, Upgraded, Cancelled; **Plan Rollout** for active updaters.
- Plan Rollout: one planned date or one per client, search, multi-select, "All clients not yet on this updater"; clients who already have it are marked, counted as skipped and listed on the result screen.
- Client page: **Current version** and the upgrade history (`ClientUpgradeSection`, needs the upgrade view permission).
- Operations page: Add Client Upgrade is one of the four everyday cards; Add Updater is under "Corrections & setup".

## Clients: markers, filters and pickers

- **Employees** (`/employees/`, `pages/master-data/EmployeesPage.jsx`): search, Show inactive, inline Edit / Deactivate, Add Employee, and (with add + change permission) `EmployeeImportPanel.jsx`: opens Tasklogger in a tab named `bim-sync-users|<BIM address>`, the extension replies with `{users}`, the page shows a checklist and posts the ticked ones to `data.api.employeesTaskloggerSync`. Each row has Edit, Merge ("Same person as": pick the employee to keep; its records move and the row is hidden) and Deactivate. On phones the rows stack as cards. Node tests: `frontend/tests/employeeImport.test.js`.
- **Update from Tasklogger** (`pages/master-data/TaskloggerSyncPanel.jsx`, on the Clients list above the filters, only with `canSyncClients`): **Update from Tasklogger** opens Tasklogger in a new tab named `bim-sync|<BIM address>` (`window.open`, not noopener, so the tab can answer; this needs `SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin-allow-popups"` in `settings.py`, because Django's default `same-origin` cuts the link to the opened tab and clears its name); the browser extension in `tools/tasklogger-extension` (install once with Load unpacked) reads the companies with the user's own sign-in, posts them back with `postMessage` to exactly that address and closes the tab. Without the extension the user clicks the Tasklogger bookmark in that tab (a draggable link whose address is set through a ref because React refuses `javascript:` links, or a Copy button; outside a BIM-opened tab it downloads `tasklogger-companies.json` instead), and "or choose a saved file" reads such a file (`parseCompaniesFile`). The panel believes only a message from `https://tasklogger.io` sent by the tab it opened (`readTaskloggerMessage`), then posts `{companies}` to `data.api.clientTaskloggerSync` (via `sendClientRequest`, so the CSRF token goes along), shows a spinner while it runs, reloads the list, and shows the counts (Updated, Created, Newly linked, Unchanged) with collapsible lists: New clients (give them a Group), Renamed, Client ID changed, Not applied (open by default), Skipped, In BIM but no longer in Tasklogger. A wrong file or a server error shows in a red banner. Helpers and the bookmark script are in `utils/taskloggerExport.js` (node tests in `frontend/tests/taskloggerExport.test.js`).
- **Merge Clients** (`pages/master-data/MergeClientsPage.jsx`, `/clients/merge/`, needs `canMergeClient`): the duplicate candidates as cards, two clients side by side (name, Client ID, group, phone, email, record count, Closed / Blacklisted badges), reason badges, a radio to choose the one to keep (default the suggested one), Merge (a `window.confirm` saying how many records move and that the other client stays inactive with a note) and Not the same (dismiss). A merge shows a toast and a summary line and drops every pair holding the merged-away client; 40 cards show at a time. The Clients list has a Find duplicates button for users with the permission. Pure helpers in `utils/clientMerge.js` (node tests in `frontend/tests/clientMerge.test.js`).
- **Merge Clients, "Without Client ID" tab** (default when any active client has an empty Client ID; `OldClientCard.jsx`, helpers in `utils/clientMerge.js`): one card per old hand-made client (group, phone, email, records; "No match found" badge when none) with a radio list of up to 5 imported candidates (from `data.api.clientDuplicatesOld`). The best is preselected only for an exact name or a clearly best score of 0.9+. "Merge into selected" merges the old client into the chosen imported one (the imported client is always the one kept); "Keep as it is" dismisses every shown pair. Top bar: counts, name search, "Only with a match", 40 at a time.

- `utils/clientMarkers.js` holds the `clientMarkers` registry from the initial page data; `EntityLink` badges any `/clients/<id>/` link from it (`components/common/ClientMarkers.jsx`: Silverlight, Closed grey, Blacklisted red).
- `/clients/` defaults to Open, with chips Open / Closed / Silverlight / Blacklisted / All and counts; state is in the URL (`?filter=`, `?group=`). Logic in `pages/master-data/clientFilters.js`. Group is searchable, filterable and shown on the detail page. The Group filter is a `SearchableCreatableSelect` (no `onCreate`, so it only searches) with `clearLabel="All groups"`, `maxOptions={Infinity}` so every group stays listed, and `ariaLabel` in place of a visible label.
- The client detail page shows its deliveries, reservations, repairs and client returns (`ClientRecordSections.jsx`, via `?client=`), closed or not.
- `components/party/ClientPicker.jsx` shows open clients plus an "Include closed" checkbox; with `warnBlacklisted` (delivery, reservation, client request) it shows a non-blocking warning for a blacklisted client. Its search rules are `searchClients` in `utils/clientSearch.js`: name, Client ID and Group all match; when only closed clients match it offers "N closed clients match — show them" (ticks Include closed); Create appears below the results unless the text equals an existing client's name (case and spacing aside, open or closed) or is shaped like a Client ID (3 letters + digits); partial matches do not block it. `filterClients` is the same name/Client ID/Group match, also used by the updater rollout tick-list. While the list is `NOT_LOADED` it shows Loading and offers nothing.

## Seasonal snow

`components/layout/Snowfall.jsx` (rendered once in `App.jsx`) draws light snow over every page, which settles along the bottom (at most 36px); hovering through falling or settled snow collects a snowball (`utils/snowball.js`) that grows while the pointer stays with it and, when dragged and thrown, bounces off the window edges (a random count, more for a bigger ball) shrinking until it is gone; a plain click passes through it, from 1 December to 6 January (`utils/snow.js`). The top bar snowflake (`SnowToggle.jsx`) turns it off for that browser. It takes no clicks, is hidden in print, and is not drawn when the system asks for reduced motion.

## Orders board

`pages/orders/`: `OrdersBoardPage.jsx` (page, rail, cards), `orderPanels.jsx` (the `OrderPanel` drawer and the Ask for PO, Record PO, Order, Reserve from stock, Receive and Record invoice panels), `orderDeliveryPanels.jsx` (Send to accounting with Email / WhatsApp / Copy / Print, Deliver with optional signature and Send serials to client, New order) and `ordersBoard.js` (columns, next step per stage, age thresholds, URL filters, accounting list text and subject, reserve-oldest helper).

- One card per open request in the column the server names (`board_column`), oldest first. Filters search and client live in the URL (`q`, `client`, plus `col` for the phone tab).
- Wider screens: columns are a fixed 240px (`w-60`), never stretched; an empty column collapses to its header as a 48px strip (`CollapsedRail`). The row scrolls sideways only when it does not fit.
- Each card has one outline button for its next step, shown only with the permission that step needs, plus Reserve from stock while something it needs is on the shelf. Every step opens a side panel; Save reloads the board. Each panel starts with the lines it applies to (`OrderLines`: count × product, then to order / already reserved / already delivered).
- Receive posts one receiving record (`request_line` on each item, so the units are reserved for the client). Deliver posts one delivery per reservation holding the order's units. Neither sends a cost or price.
- Share messages: every draft goes through `utils/shareMessages.js` (pure: `shareLinks` builds the `mailto:` link with subject and the `https://wa.me/<digits>?text=` click-to-chat link; `phoneDigits`; `supplierPoMessage`, `clientSerialsMessage`) and `components/common/ShareActions.jsx` (Email, WhatsApp, Copy buttons). Send to accounting: no recipient, the user picks one. Order: "Draft PO email to supplier" once a supplier is chosen (supplier email/phone, PO number, quantities still to order). Deliver: "Send serials to client" (client email/phone from `client_email` / `client_phone`, the held items with serials, delivery date, request, invoice and PO numbers). With `recipientRequired` a missing email or phone disables that button with a tooltip saying where to add it. A body too long for a link (mailto over 1,900, wa.me over 6,000 characters) is cut on whole lines with a note, and clicking copies the full text. Never prices; the app sends nothing, the user presses Send. Helper unit tests: `node --test frontend/tests/shareMessages.test.js` (also run by `test_share_messages`).
- Several suppliers: the Order panel (and the request page's Order step, and Edit Details once ordered) has a Supplier select per line (`LineSupplierFields`), pre-filled from the line, else the product's last supplier (`suggested_supplier`), else the request's. Below it `SupplierOrderBlocks` shows one block per supplier (lines as name × quantity, no prices) with the ShareActions drafted by `supplierGroupMessage` (the existing `supplierPoMessage`) to that supplier; a supplier without email or phone still has Copy. After ordering the Receive panel shows the same blocks for what is still owed, and a "Delivery From" select limited to the request's suppliers (default: the first with outstanding lines) that decides which lines are listed; each save is one receiving for that supplier. Cards say "Waiting: CTNet, ayoubcomputers" (`waitingSuppliersText`) and search matches line suppliers. Pure helpers: `utils/requestSuppliers.js` (node tests in `frontend/tests/requestSuppliers.test.js`).
- Below `md` the rail becomes a tab list and one column shows at a time.

## Client requests

In `pages/operations/client-requests/`, `components/client-requests/` and `utils/clientRequests.js`. Stage, progress and attention come from the server.

- List: `ClientRequestTable` grouped by stage with counts. Chips Open (default, five stages shown even when empty), each stage, All; a Client pick list. `q`, `stage`, `client` and `attention` live in the URL, so the Command Center links land on their rows.
- New request: Request Date, Client, Reference, Notes (summary in the same order). Product lines show `AvailableCount`.
- Detail: `ClientRequestStageTrack` (what each stage recorded, "Skipped" for stages stock jumped over), next-step panel with only that stage's fields, products with availability, progress and **Reserve from stock** (the shared unit picker, capped at what the line needs), request details, linked reservations (with Create Delivery on active ones), receivings and deliveries, and `ClientRequestTimeline` (record history, oldest first, one entry per action). Edit Details sends only what changed; the accounting and invoice fields (and their stage-track facts) show only while the request is Received or later (`readyStageValue`), since a fall back keeps them for a refill. Step Back shows only to Administrators. On narrow screens the next step comes first.
- Receive Stock: **From Request** (`ReceiveFromRequests`, shown when requests are waiting for stock and the user may receive them) adds one line per outstanding request product, prefills the supplier when they agree and the PO number(s) without replacing typed values, and sends `request_line`. `?request=<id>` preselects one. A receipt made only of request lines hides Destination.
- Detail and list show **Number**; the detail header and next-step panel link to the Orders board while the request is open. The next step covers Mark Sent to Accounting and Mark Invoiced (Invoice Number); Deliver shows from Received on and is the primary action once Invoiced.
- Reservation, receiving and delivery detail pages show a **Client Request** row (`ClientRequestLinksRow`) linking back to their request(s) when linked.
- Client page: **Open Requests** (`ClientRequestSection`). Operations page: New Client Request card with the open count.

## Incoming documents

`pages/operations/incoming-quotations/` (`/operations/incoming-quotations/`, titled All documents, opened from the Orders board; in the sidebar only for users who may view documents but not orders): quotations read from accounting's email (see [Backend](Backend.md#quotation-import-from-email)). Chips Waiting for review (default), Request created, Dismissed, All, and a search; `status` and `q` live in the URL. Each row shows the quotation number, status, received date and subject, the client as read (and the client it matches), the hardware lines with their matched product, how many software or services lines were left out, and the reason it was not imported automatically. With `canReviewIncomingQuotations` (change incoming quotation + add client request) a pending row has **Create request** (`QuotationReviewForm` in `components/quotations/QuotationReviewForm.jsx`: `ClientPicker` preselected with the match, Create allowed; Quotation #; one product picker and quantity per line, preselected with the match, "Leave this line out" to drop it, Add line) and **Dismiss** (optional reason, in a plain `Input`, not a search bar). A created request links to its page.

The page is titled **Incoming Documents** (quotations and sales invoices). A **Nothing to order** chip lists software/services-only documents, which can still be turned into a request or dismissed. A waiting invoice whose client has an open order with the same items shows **Link to REQ-…**.

**Drop area.** With the same permission, `QuotationDropZone.jsx` sits above the filters: drag emails from Outlook onto it, or **Choose files** (hidden input, `.msg`/`.eml`, multiple, up to 20). It highlights on drag-over and handles the drop itself. `hooks/useQuotationUpload.js` POSTs them as multipart field `files` to `data.api.incomingQuotationUpload` (CSRF header like other posts) and returns one result per file, shown with a Badge (Request created REQ-..., Waiting for review, Already imported, Could not read, No quotation PDF); the list then reloads. The button shows loading while uploading; failures use the error toast.

**Suggestion chips.** `QuotationReviewForm` fetches `data.api.incomingQuotationSuggestions` once when it opens (a failure shows no chips). Under the Client picker, up to three "Did you mean:" chips set the client; under each line's product picker, up to three chips set that line's product (matched by the line's original index, so removing a line does not shift them). A chip hides when it is already chosen; they are real buttons with a visible focus ring. A helper line by Create request says choices are remembered.

**Ask for PO mail.** A request with `source_email` (`{sender, subject}`, the email it came from) gets Email / WhatsApp / Copy in the Ask for PO panel (`orderPanels.jsx`): `askAccountingForPoMessage` in `utils/shareMessages.js` replies to the sender, subject `RE: <subject>` (`replySubject`, never doubled), asking for the client's PO for the quotation with the client and product names and quantities, no prices. Without `source_email` the panel is unchanged. Statuses `pending`, `approved`, `dismissed` are in `statusStyles.js`.

## Clickable rows and references

Shared helpers in `components/common/links.jsx`: `ClickableRow` (a `<tr>` by default, or any element via `as`, e.g. `as="li"`; opens `href` on click, Enter, middle-click; clicks on links/buttons/fields inside, or ending a text selection, are ignored), `RecordNumberLink` (the real link inside a row), `EntityLink` (product, serial, supplier, client or record link; plain text when there is no id) and `productHref`. Rows using `ClickableRow`: all record lists, client request lists and the records linked on a request, the Updaters list and rollout results, Supplier and Client lists, Stock Units (table rows and the narrow-screen unit cards), Recent Activity.

References that link: product name and serial in every record item table (serial opens the product page filtered to that unit, generic serials excluded), supplier/client names in lists and details, Original Delivery on Client Return, movement history serial and record references (`MovementReference`), Stock Units and unit register product/supplier, global search results (real anchors), Unit Journey steps and Stock Units "Where" (backend href). Not linked, no page exists: users, employees, Edit History values.

## Available counts

`AvailableCount` (`components/common/AvailableCount.jsx`) is the one way a product's stock shows where it is chosen from a list: "N available", plus " · M in stock" when the in-stock total differs; zero is muted, never hidden. Used by:

- Global search product and product group results (`available_units`, `total_units`). The count links to the result's `units_href` (Stock Units filtered to that product or group, status Available); it is plain text without stock-unit view permission.
- Receive Stock / Add Unit product search results and the Create Repair client-item Product dropdown (`SearchableCreatableSelect` `renderOptionMeta`, shown under the option name).
- Real-serial rows of the Delivery, Reservation, Assignment, Repair and Removal unit pickers: the product's available count among the loaded units (`buildUnitPickerRows` sets `row.available`). Generic rows already show their own count. Client Return picks sold units, so it shows none.

## Inventory Stock Units view

- URL: `/inventory/?view=units&status=<filter>&product=<id>` (or `&group=<id>`). `product` or `group` alone also opens the view. The filter, product and group survive refresh and can be linked. Unknown values fall back to Available with no product.
- Filter chips with counts (`StockStatusChips`, shared with the Product Details unit register): Available (default), In stock (available + reserved + assigned + repair), Reserved, Assigned, Repair, Sold, Removed, All, and Inactive only when some are listed. Each is also a `status=` value in the URL (`issued` is the Assigned chip).
- The view fetches every unit matching the search and product/group, then filters by chip in the browser, so chip counts follow the search. Counts are of listed units, so Sold includes client-owned items that a product's own sold count leaves out. The search also finds units by who has them now (client, employee, supplier).
- A search that matches nothing under the current filter but something under All says so, with a Show all button.
- Switching between Products and Stock Units rewrites the URL parameters, so neither view reads the other's `status`.
- `UnitSerial` shows each serial with a copy button (toast "Serial copied"), or "No serial" without one for a generic unit. It is also used by the Product Details unit register. `utils/clipboard.js` falls back to the older copy command on plain-HTTP addresses.

## Who has a unit

- Product Details unit register: a **Where** column (the same text and link as Stock Units: "With Jad", "Delivered to Acme", "Reserved for X", "At Vendor, for X"), the shared status chips (default All), search by client, employee or supplier, and up to 100 rows.
- Movement History has a **Who** column and the overview's Recent Activity names the party (`movement.party`, shown with `PartyLink`: clients and suppliers link, employees are tagged). Unit Journey steps include the name.
- The Remove Unit picker shows where a held unit is; global search unit results end with who has it.

## Generic (no-serial) units in the UI

- Receive Stock sends only typed/scanned serials plus `auto_serial_count`; Add Unit omits `serial_number` when none was typed. The backend makes and flags the serials. A blank serial box means "generic unit".
- Movement History (product page), the overview's Recent Activity, the Unit Journey pick list and global search unit results read "No serial" (with the product) for a generic unit; the link still carries the stored serial. Journey options are "No serial · product · where · #unit id" so identical units can be told apart. Following such a link shows only that unit in the register ("Showing one unit with no serial") without putting the made-up serial in the search box.
- The unit pickers (Create Delivery, Reservation, Assignment, Repair, Removal, Client Return) share `buildUnitPickerRows`, `UnitPickerResults`, `GenericUnitRow` and `groupSelectedUnits` in `components/stock/` (`unitPickers.jsx`, `genericUnits.jsx`). Per product (and status), generic units are one row: "No serial - N available" with a quantity input and Add. The quantity takes the oldest units first (`oldestGenericUnits`: receiving/entry date, undated last, then id). Real-serial units stay one row each, and mixing both in one record is allowed. A generic unit is found by product text, not by its made-up serial; scanning an exact serial (generated or real) still selects that unit.
- Selected lists show generic units of one product as one row with a count and one remove button. Create Delivery's reference sale price is one input per merged row, applied to each unit in it.
- Client Return takes generic units from `returnable-generic-groups/`: one row per product and client ("N returnable"), oldest delivery first; once a unit is picked only that client's rows are offered.
- Record detail item tables (Receiving, Delivery, Reservation, Issue, Repair, Removal, Client Return) merge identical generic lines through `groupGenericItems` into "No serial / N units"; real serials list individually. The Receiving and Delivery edit panels edit a merged line for every item in it.
- Inventory Stock Units view still lists every unit, one row each, with a Serial Type column (Generated / Real). On screen a generic unit reads "No serial" there and in the Product Details unit register; the CSV keeps the stored serial, with `Serial Type` after `Serial Number`.
- The printed notes (see Signatures and printable notes) reuse `groupGenericItems`: real serials one line each, generic units of a product one line with a count and "No serial".

## Signatures and printable notes

- `components/signature/SignaturePad.jsx`: drawing pad (canvas + pointer events, `touch-action: none`, Clear, Undo per stroke, no library). Always a white canvas with dark ink, in both themes; fills the container width, so it works at phone width.
- `SignatureSection` (`components/signature/SignatureSection.jsx`, above `RecordHistory` on the Receiving, Delivery, Assignment, Client Return, Reservation and Repair detail pages (roles: Reservation "Reserved for", Repair "Collected by")): lists signatures read-only and, with `permissions.canAddSignature`, offers "Collect signature" (name, role preset per type, pad, Save). The name is required (the API refuses a blank one too); on a delivery it is prefilled with the receiver when one is set, and stays editable. Cancelled records still show and accept signatures. Opening a detail page with `#signature` in the URL opens the pad; the create pages' redirects are unchanged.
- Print: the Print button on those six detail pages (`PrintNoteButton`) opens `PrintPreview` (full-screen white overlay with Print / Close; Print calls `window.print()`). `@media print` in `styles.css` shows only the sheet: A4, 12mm margin, white background and black text even in dark theme, repeating table header.
- The layout is ONE component, `components/print/RecordNote.jsx` (header with `logo-primary.svg`, party block, items, notes, signature block, "Built for BIMPOS" footer). Per-type titles and party fields are the small config in `components/print/noteTypes.js`. To restyle, edit `RecordNote.jsx`; to add a type, add one `NOTE_TYPES` entry and a Print button.
- The party block also shows Status (and the cancel reason), the delivery Receiver (`receiver_name`, editable on Create Delivery and the delivery Edit Details panel) with its source reservation/repair, the assignment party kind and return details, and the client return Resolution. In print, `:root` is forced to `color-scheme: light` so the page margin is white even from the dark theme.
- These are operational notes, not invoices: no cost, price, sale price, invoice or PO number is ever read by the note.
- `PrintNoteButton` is in `components/print/PrintNoteButton.jsx`.

## Operations page

`pages/operations/OperationsPage.jsx` has three tiers: (1) open work (`NeedsAttention`: reservations, temporary assignments, repairs, overdue upgrades); (2) **Everyday**, four big cards for the workflows used daily (Receive Stock, Create Delivery, New Client Request, Add Client Upgrade), each with its live count, a primary New button and a Records link; (3) **More workflows**, one compact list grouped Holds & loans, Repairs & returns, Corrections & setup (Add Unit, Remove Unit, Add Updater), each row with a small New button and Records. To promote a workflow to a big card set `primary: true` and `group: "Daily"` on its entry; keep it to four.

## Inventory CSV Export

The Inventory page Export button (`exportCurrentView` in `pages/inventory/InventoryPage.jsx`) downloads the current view through `downloadCsv` (UTF-8 BOM so Excel opens it directly). It is the only product-level stock export in the app.

Products view (`inventory-<date>.csv`): one row per ungrouped product and one row per product group, in the on-screen sort order. A group's row uses the group name and its merged stock numbers; its member products are not listed, and its Category/Brand/Model are empty. Columns, in order:

`Product, Category, Brand, Model, Total In Stock, Available, Reserved, Issued, In Repair, Reserved For, Assigned To, Repair At, Status`

- SKU, Barcode, Sold, Removed, Low Stock Alert and Group are not exported here (SKU is in the Stock Units export).
- Total In Stock is available + reserved + issued + repair; sold and removed units never count toward it. Counts come from the inventory row (`total_units`, `available_units`, `reserved_units`, `issued_units`, `repair_units`; for a group, its merged `group_stock` numbers).
- Reserved For / Assigned To / Repair At list each party with its unit count, e.g. `Acme Ltd (2); Beta Co (1)`, empty when none. They come from the `holder` name on each unit's location, fetched on export from the existing `product-units?with_location=1` endpoint (only when a listed product has reserved, issued or repair units). A repair with no supplier shows as `No supplier`. If that fetch fails, a toast is shown and nothing is downloaded.
- "Assigned To" is the UI's own term for the Issue workflow's party (Assignments).

Stock Units view (`stock-units-<date>.csv`): the units listed under the current filter, product and search (Available by default). Columns: `Serial Number, Serial Type, Product, SKU, Status, Where, Supplier, Cost, Purchase Date, Notes, Group` (`Serial Type` is `Generated` or `Real`).

## Role-Aware Actions

- Admin / IT lead accounts can use Django Admin when `is_staff` or superuser access is granted.
- IT Support can use normal stock workflow actions exposed by its Inventory add/change/view permissions.
- Viewer can open dashboard, inventory, master-data, records, and movement-history screens, but frontend create/edit/cancel/return/resolve controls are hidden where permission flags are available.
- Backend APIs still enforce permissions directly; frontend hiding is usability, not security.

## Installable app (PWA)

`backend/static/pwa/` holds `manifest.webmanifest` and the icons (192, 512, maskable, Apple touch; placeholder "B" tiles, replace with the brand icon when there is one). `templates/bim/react_app.html` links them. There is no service worker on purpose: the app is online-only, since stock must always be live. Browsers offer "Install" only on HTTPS or localhost, so on the plain `http://10.10.20.20` address a phone can only "Add to Home Screen" as a bookmark; real install needs a certificate on the server. Test: `apps/stock/tests/test_pwa.py`.

## Page loading

`routes/AppRouter.jsx` keeps each page in its own file (`const Page = lazy(() => import("..."))`), except the login pages, the Command Center and the not-found/placeholder pages, so a phone downloads only the pages it opens. `lazy` here is the router's own helper, not `React.lazy`: `main.jsx` awaits `loadPage()` before the first render, so there is no loading fallback (React holds a `Suspense` fallback for about 0.3s). A new page is added the same way: a `lazy` line plus a route entry. The source tests (`test_routes.py`, `helpers.react_declarations`) understand the `lazy` form.

**Moving between pages** does not reload the document. `routes/pageNavigation.js` catches clicks on same-origin links and Back/Forward, fetches the next page's HTML, reads its initial data and renders it, keeping the old page on screen meanwhile (a thin top bar shows if it takes longer than a moment). Each visit remounts the page, so pages may still read the URL once on mount. Plain `<a href>` needs nothing; a jump from code uses `navigate()` or `navigateAfterDelay()` from `utils/navigation.js`, never `window.location`. It loads normally for `/admin`, `/api`, `/static`, `/media`, `/accounts`, `download` and `target` links, a response that is not the app, a newer build than the tab's, or any failure. A page's global listeners and timers must be removed on unmount.

## Reports

`/reports/` (`pages/reports/ReportsPage.jsx`, sidebar Workspace, shown when the user may view stock units, movements or deliveries). Tabs for the reports the user may open (`report` in the URL): Low stock, Issued and reserved, Open repairs, Orders pipeline, Client history (a `ClientPicker`; `client` in the URL), Stock on hand, Movements, Receiving by supplier, Deliveries by client. The dated ones have From / To (`from`, `to`; empty means the server's current month). Each report can be **Copied as text**, **Printed** (white A4 sheet in the print portal) or **Downloaded as CSV**. A report is one entry in `REPORTS` (title, permission flag, columns, optional row link), so a new report is one entry plus a function in `reports.py`. The table is a `bim-stack` card list on phones.

## Activity log

`/activity/` (`pages/system/ActivityLogPage.jsx`, sidebar System, for users who may view movements or any record's history). Filters Type, Who, From, To and a debounced Search, all kept in the URL; a "Load 50 more" button pages the feed. Rows are `bim-stack` cards on phones; the Record cell links to the record (units open Serial Lookup).

## New product on document review

A line with no product has **New product** (`QuickAddProductModal`, named from the line, needs `canCreateProduct`); the product is added to the list and picked for that line.

## Client's own reservations

The request page lists reservations made by hand for the client (**Already reserved for this client**) with **Use for this request** when all their units fit.

## Documents from email

The Orders board's **To review** column holds documents that did not become an order; review, link and dismiss happen in a side panel (`components/quotations/`). **Add from email** uploads, **All documents** is the history page, which has no menu entry.

## Ask for PO

The panel takes each item's supplier (saved on the line with the stage) and an optional price (message only, never saved), shows the email to accounting grouped by supplier, and copies it for pasting into a reply.

## Delivery number

Delivering an order fills **Invoice / Quotation Number** from the order: its recorded invoice number, else the Number read from email (`client_requests[].number` on a reservation). It stays editable.

## Lists added to elsewhere

Client, supplier and employee lists (the party pickers, the delivery client picker, the client/supplier and employee pages) take `useRefocusKey()` (`hooks/useRefocusKey.js`) as a fetch dependency, so they reload on coming back to the tab. Names typed but not yet saved (`__pending`) are kept.
