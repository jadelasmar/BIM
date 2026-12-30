# Backend

The backend is a Django project under `backend/`.

## Project Package

`backend/bim/` is configuration-only:

- `settings.py`
- `urls.py`
- `asgi.py`
- `wsgi.py`
- `__init__.py`

Do not put business logic in this package.

## Apps

### `apps.core`

Owns shared backend shell behavior:

- protected React app launcher
- Command Center initial data
- `/api/command-center/`
- the Command Center backup status provider (`backup_status.py`): administrators only (superuser or Administrator group), reads the end of `settings.BIM_BACKUP_LOG` and returns a Backups card plus a danger Needs Attention row (module `system`, no link) when the last run failed, the last OK is older than 15 hours, or the log is missing or unreadable
- backend UI token config in `ui_config.py`
- Vite manifest template tag

Core may compose stock selector output, but stock query logic belongs in `apps.stock`.

### `apps.accounts`

Owns account behavior on top of Django auth:

- email-or-username login
- password setup page data
- secure setup links
- custom admin user creation
- unique email enforcement
- default Viewer group assignment

There is no public signup.

### `apps.stock`

Owns Inventory:

- product hierarchy
- product definitions
- physical stock units
- suppliers
- clients
- receiving records and receiving items
- delivery records and delivery items
- reservation records and reservation items
- issue records and issue items
- repair records and repair items
- updaters and client upgrade records
- client requests
- stock movements
- stock selectors
- stock API views and serializers
- admin configuration
- role preparation
- migrations and tests

The package path is `apps.stock`, but the Django app label remains `bim_stock` for migration and permission compatibility.

### `apps.quotes`

The [quotation import](#quotation-import-from-email) (app label `bim_quotes`, its own migrations): `IncomingQuotation`, the text parser, the PDF text extractor, the read-only IMAP reader and the `import_quotations` command, plus the review API under `/api/quotes/`. Its permission constants live in `stock/constants.py` and `roles.py` grants them with the stock ones.

## Domain model

`Product` is a catalogue entry (category + brand + model, generates its own SKU). `ProductUnit` is one physical, serialized item, the thing that actually moves through statuses: `available → reserved/issued/repair/sold`, and back.

- `sold` and `removed` are the two terminal statuses. A unit only leaves `sold` via its own workflow (Client Return); a unit never leaves `removed` (it is permanent: damaged beyond repair, lost, stolen, or written off).
- `inactive` is a third, legacy-style status still set by receiving cancellation and by resolving a repair as "Deactivate unit" (the unit also gets `isactive=False`). It is not part of `IN_STOCK_STATUSES`.
- `Product.total_units` (`ProductUnit.IN_STOCK_STATUSES`) is available + reserved + issued + repair only. `sold` and `removed` units have permanently left inventory and never count toward it.

Every workflow has a `*Record` (the transaction header: `ReceivingRecord`, `DeliveryRecord`, `ReservationRecord`, `IssueRecord`, `RepairRecord`, `ClientReturnRecord`, `RemovalRecord`) and a `*Item` (the line linking that record to specific `ProductUnit`s). Every record type auto-generates a sequential human-readable number per year (`RCV-2026-0001`, `DLV-2026-0001`, `RMV-2026-0001`, etc.) in its own `save()`.

A unit received or added without a typed serial is a [generic unit](#generic-no-serial-units). `serial_is_generated` is set in the serializers, not in `services.py`. Unit pickers offer generic units per product by quantity (oldest first) and record pages show them as one line with a count (see [Frontend](Frontend.md#generic-no-serial-units-in-the-ui)).

`StockMovement` is an append-only audit log. Every status transition on a `ProductUnit`, anywhere in the app, must create a corresponding `StockMovement` row via `services.create_stock_movement()`. This is not optional bookkeeping: it is how the product detail page's movement history and the audit trail work. A new way to change a unit's status needs the matching movement entry.

`ClientRequest` (`REQ`, `/operations/client-requests/...`) tracks a [client request](#client-requests) from email to delivery. It is not a stock workflow and never touches a `ProductUnit`: `ReservationItem.request_line` and `ReceivingItem.request_line` link it to stock records, and `services.sync_client_request()` derives its Received / Delivered status. A service that releases, cancels, delivers or receives those records must call it. It stores a PO number only, never prices or approvals.

## Workflow conventions

The rules themselves are the numbered conventions in [CLAUDE.md](../CLAUDE.md); this is the detail behind them.

**Transitions.** Every workflow transition (reserve, issue, repair, return, cancel, resolve) is a function in `services.py` wrapped in `@transaction.atomic`, using `select_for_update()` to lock the units involved, validating current state before transitioning, and writing a `StockMovement`. `api_views.py` and `serializers.py` only call into these functions, never set `.status` and `.save()` directly. The one exception is direct manual add/edit of a `ProductUnit` via `ProductUnitListCreateAPIView` / `ProductUnitDetailAPIView`, which logs `TYPE_MANUAL_ADD` / `TYPE_MANUAL_UPDATE` movements itself.

**One shared shape.** The six original workflow records go Create → (optional) correct header → cancel/release/return/resolve. Each has near-identical validation logic: only untouched units in the expected state can be released, returned or resolved (`_reservation_item_can_be_released`, `_issue_item_can_be_returned`, `_repair_item_can_be_resolved`, `_delivery_unit_can_be_corrected` in `services.py`). The repetition is deliberate parallelism, not an accident, so a guard bug in one workflow is checked in the other five.

- `ClientUpgradeRecord` (`UPG`, routes `/operations/upgrades/...`, statuses needs_upgrade / upgraded / cancelled) is not a stock workflow: it has no items, never touches a `ProductUnit` and writes no `StockMovement`, so none of the guard conventions apply to it.
- `RemovalRecord` is the deliberate exception: it is create-only, with no cancel/release/return/resolve action, since the removal itself is permanent (the same reasoning as `sold` having no direct "unsell" action; only Client Return reverses it).

**Record history.** Every `update_*` function in `services.py` that edits a record's details snapshots the editable fields before and after (`_snapshot(...)` with the record's `*_HISTORY_FIELDS`) and calls `log_record_changes(...)`, which writes `RecordChange` rows (who, when, field, old value, new value). The detail pages show them via `<RecordHistory>`. A new editable field or editable record type is added to its `*_HISTORY_FIELDS` / calls `log_record_changes`, with `changed_by` passed from the serializer. Stock-unit status changes stay in `StockMovement`, not here.

## Clients: markers and the Tasklogger import

- `update_client(client, changed_by=None, **changes)` in `services.py` edits a client and logs record type `client` (`CLIENT_HISTORY_FIELDS`); `RecordHistoryAPIView` accepts `client`. Clients are not a stock workflow: no movements.
- The client API carries `client_code`, `group` and the three markers. `client_code` uniqueness is case-insensitive, and the error names the owner. `clients/?q=` also searches Client ID and group.
- Delivery, reservation, repair and client-return lists take `?client=<id>`; the client detail page uses it for its record sections.
- The server puts `clientMarkers` (`{id: letters}`) in the initial page data when the user can view clients, so links to clients can show badges without a request. `client_count()` counts open clients only; global search always includes closed clients.
- `apps/stock/tasklogger_import.py` plus `make_tasklogger_review` and `import_tasklogger_clients` (see [Development.md](Development.md#rerunning-the-tasklogger-client-import)). The import works from two review files the user edits: `review-open-companies.csv` (a proposed `Brand - Branch` name and Group per open row, `approved_name` / `approved_group` prefilled, `link_existing_client`) and `review-existing-clients.csv` (candidate Tasklogger rows per existing client, `confirm_client_id`). Open rows are created with exactly the approved name and Group; a link (either file) updates the existing client instead (Client ID, Group, and Silverlight / Closed / Blacklisted switched on), never renames it. Closed rows are created as Closed with cleaned names (Client ID appended when taken). It refuses to run, listing the rows, when an `approved_name` is blank or duplicated or links conflict; `excluded-rows.csv` (`client_id, reason`, optional) leaves test and junk rows out whole. A repeated Client ID imports the first row with its ID and creates the others without one. Closed rows take the Group the reviewed open rows of the same brand were given. A Group that only one imported or linked client would hold is left blank (a Group needs 2+ clients). New clients get the Tasklogger company in their notes beside the business name. `--groups-report` writes the Groups with 2+ clients to a CSV.

## Updating clients from Tasklogger

- `POST /api/stock/clients/tasklogger-sync/` (`ClientTaskloggerSyncAPIView`, permission `sync_clients`, held by Administrator and IT Support) takes `{"companies": [...]}`: `parse_companies()` keeps `id`, `client_id`, `business_name`, `is_closed`, `is_black_listed` (400 `{"detail": ...}` for anything that is not a list of companies with integer ids, an empty list, a body without `companies`, or more than 20,000 rows), then `run_sync(companies, user)`: `plan_sync()` decides, `apply_sync()` writes in one transaction. The reply is the summary: `updated`, `created`, `linked`, `unchanged` and the lists `created_names`, `renamed`, `client_id_changed`, `conflicts`, `skipped`, `missing`. A company id repeated in the list is used once.
- **The companies are read in the user's own browser, never by the server.** Tasklogger answers HTTP 403 to requests that do not come from a browser (seen 22 Dec 2026) and has no API key, so BIM stores no Tasklogger login. The browser extension (`tools/tasklogger-extension`), or a bookmark (`frontend/src/utils/taskloggerExport.js`) that saves `tasklogger-companies.json`, reads the companies with the person's own sign-in; the page sends them to the endpoint above. If Tasklogger changes its API the extension shows an error and nothing changes.
- Matching: `Client.tasklogger_id` (Tasklogger's own company id, never edited by hand), else the Client ID of an **active** client that has no link yet (this links the imported clients on the first run). Then: flags (`is_silverlight` = name starts with `***`, `is_closed`, `is_blacklisted`) follow Tasklogger both ways; the Client ID follows when it changed; the name follows only when Tasklogger's business name changed since `Client.tasklogger_name` (the first sync of a client only stores it, so the reviewed "Brand - Branch" names are not overwritten), as the business name without the `***`. A name clash gets the Client ID appended; a Client ID clash, a too-long value or a name that is only `***` is listed in `conflicts` / `skipped` and not applied. Group is never read or changed; a company BIM does not have is created with an empty Group and listed in `created_names`. Clients with a Tasklogger id that Tasklogger no longer returns are only listed (`missing`). Every change to an existing client goes through `update_client(..., changed_by=<the user>)`, so it shows in record history.
- `merge_clients` hands the merged-away client's Tasklogger link to the kept client (the inactive source keeps none), so the sync never updates an inactive client.

## Employees

`InternalParty` rows of kind `employee` are the people stock is assigned or reserved to. The **Employees** page (`/employees/`) lists them; the party pickers keep creating employees inline and still read `GET /api/stock/internal-parties/` (active ones, departments too).

- `GET/POST /api/stock/employees/` (`?q=` name or team, `?include_inactive=1`; departments are never listed; view = `view_internalparty`, create = `add_internalparty`), `GET/PATCH /api/stock/employees/<id>/` (name, `department`, `isactive`; `change_internalparty`). A name must be unique among employees (case-insensitive). Deactivating hides a person from the pickers; nothing is deleted.
- `POST /api/stock/employees/tasklogger-sync/` (needs add and change): body `{users: [{id, full_name, department_name}]}`, read in the person's own browser by the extension (the Employees page shows a checklist first; shared/test logins start unticked, by name, see `utils/employeeImport.js`). `employee_sync.run_employee_sync`: matched by `InternalParty.tasklogger_id`, else by the name of an employee with no link yet (linked, keeps its hand-written name, department filled); a linked employee's name and department follow Tasklogger; a name another employee already has is listed in `conflicts`. Nobody is deactivated because they are missing, and a person switched off in BIM stays off. `POST /api/stock/employees/<id>/merge/` (`change_internalparty`, body `{into: <id>}`, `services.merge_employees`) is for the same person typed twice, for example a hand-typed "John" and the imported "John Smith": every reservation, issue and repair of the first moves to the second (name snapshots such as `issued_to` stay as written), the first is hidden, a Tasklogger link and a department follow to the kept employee when it has none, and nothing is deleted. Employees are not in record history (they are a lookup list, like the pickers that create them).

## Merging duplicate clients

- `merge_clients(source, target, *, merged_by)` in `services.py` (atomic, locks both clients) moves every record of `source` to `target`, then keeps `source` as an inactive client. Relations come from `Client._meta.get_fields(include_hidden=True)` (`client_relations()`), not a hand list, so a new foreign key to Client is moved automatically: today DeliveryRecord.client, ReservationRecord.reserved_for_client, RepairRecord.source_client, ClientReturnRecord.client, ClientUpgradeRecord.client, ClientRequest.client, ProductUnit.owner_client (a plain field update, never `status`), bim_quotes IncomingQuotation.client and QuotationAlias.client. A foreign key under a unique rule that is not in `CLIENT_MERGE_SPECIAL` (or a non-FK relation) makes the merge refuse (`unhandled_client_relations()`; a test fails first), so nothing is half-merged.
- Special cases: a client's counted upgrade (needs upgrade / upgraded) per updater is unique, so a source upgrade colliding with one of the target's aborts the whole merge naming both upgrade numbers (cancelled ones move freely); `ClientDuplicateDismissal` rows of the source are deleted. QuotationAlias is unique per (kind, text) across all clients, so it never collides and simply moves.
- Name snapshots on moved records (`customer_name`, `client_name`, `reserved_for`) are left as written: the wording of the day. Blank contact person, phone, email, group and Client ID on the target are filled from the source (the source's Client ID is blanked first, it is unique); Closed and Blacklisted are never copied, they are reported in `flags_not_copied`. The source gets `isactive=False` and a note line `Merged into <target> (#id) on <date> by <user>`, the target `Merged from <source> (#id) on <date>`; both changes are logged as record type `client` (history). Returns `{moved: {model label: count}, filled, flags_not_copied}`.
- `find_duplicate_client_pairs()` (`client_duplicates.py`) lists candidate pairs among active clients: same email, same last 7 phone digits, very similar compact name (difflib >= 0.85), one name inside the other (whole word runs, ignoring words shared by 12+ clients; a brand before " - " is not a duplicate of its branches), or initials. Different trailing numbers ("Pizza 1" / "Pizza 2", "(2)" / "(3)") are never name matches; "Safa Bakery" vs "Safa Bakery - 2" is listed last (a branch?). Candidates come from shared keys (not all-pairs); ~2,600 clients take about 2 s. Each pair: `{score, reasons, a, b, suggested_target_id}` with per-client `counts` and `records`; the suggestion is the client with a Client ID, else the one with more records. Pairs in `ClientDuplicateDismissal` (ordered pair, unique) are hidden.
- Permission `MERGE_CLIENT` (`merge_client` on Client; Administrator and IT Support, not Viewer). API: `GET clients/duplicates/`, `POST clients/duplicates/dismiss/` `{a, b}`, `POST clients/<id>/merge/` `{into}` (returns `moved` as `[{label, count}]`, `filled`, `flags_not_copied`); the page `/clients/merge/` needs the permission.
- `GET clients/duplicates/old/` (`MERGE_CLIENT`, `client_duplicates.old_client_matches()`): `[{client, candidates: [{...client card, score, reasons}]}]` for every active client with empty `client_code`; candidates are active imported clients (same exact name first, then score, max 5, dismissed pairs left out); a brand matches its branches ("X" vs "X - HO", score 0.85) only here. Clients with candidates come first, best score first, then those without.

## Extending the stock app

- **New workflow transition:** add the function to `services.py` following the pattern above (atomic, `select_for_update`, validate then mutate, `create_stock_movement`), then wire a thin view/serializer on top.
- **New permission:** add it to `stock/constants.py` first, then to the Administrator / IT Support / Viewer group definitions in `roles.py` that should include it. Views check it with `_require_perm()`; most write operations require two permissions, the record-type one (e.g. `ADD_DELIVERY_RECORD`) and `CHANGE_PRODUCT_UNIT`, since they mutate units too.
- **New record type or model, global search:** add it as part of the feature, not as an afterthought. Add a permission-gated group to `global_search()` in `apps/stock/selectors.py` (search fields plus a title/subtitle/href mapper) and confirm the frontend `GlobalSearch` component (`components/search/GlobalSearch.jsx`) renders it through its generic group rendering; it needs no per-type frontend change, only the backend group.
- **New module or record type, Command Center:** give it a place as part of the same feature. Each module has a dashboard provider (`user -> {"section", "attention"}`, permission-filtered) listed in `DASHBOARD_PROVIDERS` in `apps/core/dashboard.py`; the stock app's providers live in `apps/stock/dashboard.py`. The provider supplies the module's summary card and its Needs Attention rows (counts with a link to the filtered list behind them). It may also return `actions` (one row per record waiting on the team, with one button: `{key, module, title, subtitle, label, since, days, href, actionLabel, tone, icon}`, at most `NEEDS_ACTION_LIMIT` per kind, oldest first) and `actionCount`; `build_dashboard` merges them (red first, then the longest waiting, capped at 8) as `actions` and `actionsTotal`. Each record counts once: a provider lists one row per record, and returns `actionsCover` (keys of its attention rows counting the same records as its actions), which `build_dashboard` passes on and the Command Center leaves out of its attention rows (the Operations page still shows them). Today: requests received but not sent to accounting, requests holding units with no PO number (filled from stock before a PO; such a request is listed only for its PO number), invoiced requests to deliver, completed deliveries of the last 7 days with no signature, and overdue client upgrades. A user without the write permission gets "Open" as the button. The frontend renders any provider's output generically, with no per-module frontend change.

## Authentication And Permissions

- Django sessions authenticate users.
- DRF uses `SessionAuthentication`.
- Default DRF permission is `IsAuthenticated`.
- API views perform explicit permission checks using constants in `backend/apps/stock/constants.py`.
- Stock roles are prepared in `backend/apps/stock/roles.py`.
- New users are assigned to the Viewer group by account signals.
- Admin / IT lead users should remain superuser or staff-level accounts when they need Django Admin, user, group, permission, or system settings access.
- IT Support is the daily stock operations role. It receives Inventory view/add/change permissions except delete permissions, so it can create and correct stock records, products, units, suppliers, and clients without managing Django users/groups/settings.
- No group, Administrator included, is given `delete_updater`, `delete_clientupgraderecord`, `delete_clientrequest` or `delete_clientrequestline` (`roles.NEVER_GRANTED`); there are no DELETE routes and the admin refuses to delete them. The client request admin is read-only.
- `step_back_clientrequest` is granted to Administrator only (`roles.ADMIN_ONLY`).
- Viewer is read-only. It receives Inventory view permissions only and cannot create, edit, cancel, return, resolve, or insert records through the APIs.
- Initial app data exposes stock action permission flags so the frontend can hide write actions for Viewer while backend API checks remain authoritative.

## Views

Core views:

- `module_launcher`: renders the React shell template.
- `command_center_data`: returns Command Center JSON.

Account views:

- `login_view`: validates login and renders React login page data, including `BIM_ADMIN_EMAIL` and only the trimmed submitted identifier after a failed login. Password values are never returned in page data.
- `password_setup_confirm`: validates setup token and renders React setup page data.

Stock API views:

- product list/create/detail/update
- product unit list/create/detail/update
- receiving record list/create/detail/update
- receiving record cancel
- delivery list/create/detail/update
- delivery cancel
- reservation list/create/detail
- reservation release/cancel
- issue list/create/detail
- issue return
- repair list/create/detail
- repair resolve
- supplier list/create/detail/update
- client list/create/detail/update
- client return list/create/detail/cancel
- removal list/create/detail (create-only)
- client upgrade list/create/detail/cancel, calendar file, assignable users
- updater list/create/detail/update, rollout
- client upgrade history and current version
- record history, global search, recent activity, product groups, product unit journey
- serial lookup and serial history (read-only)
- product movement history
- inventory summary
- lookup endpoints for categories, brands, suppliers, clients

Global search unit results match any part of the serial, best match first (exact, then starting with it, then containing it: `selectors.serial_matches`, shared with the serial lookup), with where each unit is from one bulk `unit_locations` call (no query per unit). Each opens the Serial Lookup page (`/serial-lookup/?q=<serial>&unit=<id>`).

Serial lookup (`serial_lookup.py`, read-only, GET only): `GET /api/stock/serial-lookup/?q=` (`VIEW_PRODUCT_UNIT`) returns `{count, results}`, at most 25 units whose serial contains the text, of any status and active or not, each with `status`, `status_label`, product (`id`, `name`, `sku`, `href`) and `location` (as `unit_locations`). `GET /api/stock/serial-lookup/<id>/` (`VIEW_PRODUCT_UNIT` and `VIEW_STOCK_MOVEMENT`) returns `{unit, steps}`: the unit's client request steps (requested, ordered with supplier and PO, serial sent to accounting; only with `VIEW_CLIENT_REQUEST`) merged by date with `unit_journey()`. Every step has `date`, `label`, `reference`, `href`, `kind` (`selectors.MOVEMENT_STEP_KINDS`, plus `requested` / `ordered` / `reported`) and `by` (who did it). No cost or price is ever returned.

Global search (`global_search` in `selectors.py`) product and product group results carry `available_units`, `total_units` and `units_href`. The counts are queryset annotations (no query per result) with the same definitions as `Product.available_units` / `Product.total_units`; a group merges its active member products. `units_href` is `/inventory/?view=units&product=<id>&status=available` (or `group=<id>`), and empty without the product-unit view permission.

Every record list search and its global search group match the party names the record shows: receiving supplier; delivery client and receiver; reservation, assignment and repair parties (the stored name and the linked party's current name); client return client and received-from; client upgrade client. Removal records have no party. Record list search also matches serials and products; global search record groups do not.

`GET /api/stock/product-units/` filters by `q`, `status`, `exclude_status`, `category`, `brand`, `product` and `group` (active members of an active group); `with_location=1` adds where each unit is (`text`, `href`, `holder` = who has it now, `for` = whose item a repair is) and lets `q` match those two names. Past holders never match.

Movement payloads carry `party` (`{type, id, name}`, from `selectors.movement_party`): the delivery or return client, the assignment employee, whoever a reservation is for, else the repair or receiving supplier. Unit journey labels include that name.

Delivery record list search currently supports delivery number, linked client name, compatibility client text, receiver name, product-unit serial number, product description, and product SKU. The API field `customer_name` remains for compatibility, while new office records can also link to `client`. The delivery payload includes `receiver_name` (optional free text; set on create and editable through the delivery PATCH; edits are logged in record history as "Receiver"). Delivery list/detail access uses the delivery record view permission. Creating a delivery requires both the delivery record add permission and product-unit change permission because selected stock units are marked sold.

Create Delivery only accepts active available product units. Reserved units must be released before they can be delivered.

Delivery correction is intentionally limited:

- Safe header updates may change client name, receiver name, delivery date, and notes.
- Safe line updates may change delivery item notes only.
- The delivery PATCH changes the Client by link: `client` (id of an active client) or `client_name_input` (find or create by name) set `client` and `customer_name = client.name`, log one "Client" history row, and re-sync linked client requests (a delivery only counts for its request's client). A bare changed `customer_name` is treated like `client_name_input`; the displayed name always comes from the linked client.
- Product-unit links, products, delivered units, serial numbers, and delivered quantity are not editable through the delivery correction API.
- Changing the delivery date is blocked unless every linked stock unit is still active, sold, and linked to this delivery item. Sending the current date back (the edit form always does) is not a change, so other fields stay editable after a unit is returned.
- Cancellation requires the delivery record change permission and product-unit change permission.
- Cancellation is blocked when any linked product unit is no longer an untouched sold unit for that delivery.
- Successful cancellation marks the delivery record cancelled, stores cancellation audit fields, marks delivery items inactive, and returns linked product units to available stock.

Receiving record list search currently supports receiving number, supplier name, purchase order and supplier invoice numbers, product description/SKU, receiving item serial number, and linked product-unit serial number. Future reporting should reuse the `ReceivingRecord` header fields and `ReceivingItem` product/unit relationships instead of querying generated frontend data.

The receiving and delivery record lists also take `?product=<id>`: only records with a line for that product, each once (cancelled ones included). A value that is not an id matches nothing.

Receiving correction is intentionally limited:

- Safe header updates may change supplier, reference number, received date, and notes.
- Safe line updates may change receiving item cost and notes only.
- Product, quantity, product-unit link, and serial number are not editable through the receiving correction API.
- Cancellation requires the receiving record change permission.
- Cancellation also requires product-unit change permission when linked stock units are affected.
- Cancellation is blocked when any linked product unit is not active and available, or has already been delivered.
- Successful cancellation marks the receiving record cancelled/inactive, marks its receiving items inactive, and marks linked available product units inactive.

## Client versions and upgrades

Version and date tracking only (no tasks, comments or priorities). No stock unit is touched, so there is no `StockMovement` and no `CHANGE_PRODUCT_UNIT` pairing.

- `Updater` is the catalogue; `ClientUpgradeRecord.updater` links to it. A number is trimmed and may not repeat another ignoring case (`Updater.clean()`, compared in Python). Only active updaters and assignable users can be newly chosen; a record keeps what it already has. Every user picker (the assignee list, the service check, Django admin's user autocomplete fields) offers only `accounts.utils.assignable_users()`: active users who have finished password setup (no `pending-` username). The admin user list still shows everyone.
- Services: `create_updater`, `update_updater` (logged as record type `updater`), `create_client_upgrade_record`, `update_client_upgrade_record`, `cancel_client_upgrade_record`, `plan_client_upgrade_rollout`.
- A client has at most one `needs_upgrade` or `upgraded` record per updater (`services.UPGRADE_COUNTED_STATUSES`; cancelled records do not count). Create refuses a second one with a message naming the existing record, and an edit that changes the client or updater is checked the same way; older duplicates stay editable. Records without an updater are not limited. Django admin writes the model directly and is not checked.
- A planned time needs a date, is cleared with the date, and is cleared when the record becomes Upgraded.
- `plan_client_upgrade_rollout(updater, entries, created_by)` is atomic. It skips (and returns) clients who already have a `needs_upgrade` or `upgraded` record for the updater; an empty list, a repeated or inactive client, or an inactive updater refuses the whole call.
- `selectors.upgrade_due_group` is the one grouping rule, by the server date: `overdue`, `today`, `week` (after today up to Sunday), `later` (also undated), `upgraded`, `cancelled`. The upgrade payload carries it as `due_group`.
- This week (`selectors.upgrade_week`): the Monday-to-Sunday week holding the given day, by the server date. `overdue` is every open upgrade past its date (whatever week is asked); `upgrades` are the week's Upgraded records plus its open ones not yet overdue, so an upgrade shows once. Cancelled ones never show.
- Upgraded report (`selectors.upgraded_report`): Upgraded records dated in the range, oldest first, each with `from_version` (the updater of the same client's previous Upgraded record, ordered like the current version; empty when none), `updater_number` and `assigned_to_name` (the technician). No prices. A date that is not `YYYY-MM-DD`, or `from` after `to`, answers 400.
- Current version (`selectors.current_versions`): the updater of the client's latest Upgraded record by upgrade date, then newest record.
- Calendar files are built by `apps/stock/ics.py` (standard library only): UTC times from Asia/Beirut, one hour long, all-day when there is no time, display alarms 1 day and 1 hour before.
- Command Center (`clients_dashboard`): Needs Attention rows for overdue, due today and due later this week; stats Updaters and My upgrades.

| Endpoint (under `/api/stock/`) | Methods | Permission |
|---|---|---|
| `updaters/` (`q`), `updaters/<id>/` | GET | view updater |
| same | POST / PATCH | add / change updater |
| `updaters/<id>/rollout/` (each client carries `client_code` and `group` for search) | GET | add upgrade, view updater, view client |
| `updaters/<id>/rollout/` `{entries: [{client, upgrade_date}]}` | POST | add upgrade, view updater |
| `client-upgrades/` (`q`, `updater`, `client`), `client-upgrades/<id>/` | GET | view upgrade |
| `client-upgrades/` | POST | add upgrade |
| `client-upgrades/<id>/`, `client-upgrades/<id>/cancel/` | PATCH, POST (cancel) | change upgrade |
| `client-upgrades/<id>/calendar/` | GET | view upgrade; 400 unless open with a planned date |
| `client-upgrades/assignees/` (id and name only) | GET | add or change upgrade |
| `client-upgrades/week/` (`date`, any day of the week; default today) `{today, week_start, week_end, overdue, upgrades}` | GET | view upgrade |
| `client-upgrades/report/` (`from`, `to`; default the current month) `{from, to, rows}` | GET | view upgrade |
| `clients/<id>/upgrades/` `{current_version, upgrades}` | GET | view client and view upgrade |

Rollout answers `{created, skipped}` with 201 when anything was created, else 200. The upgrade payload's `updater` is an updater id (with `updater_number`), plus `upgrade_time`, `assigned_to`, `assigned_to_name`, `assigned_to_me`. Global search has an Updaters group (number, notes; inactive ones included and marked).

## Client requests

Tracks a client request from email to delivery (`ClientRequest`, `ClientRequestLine`). No prices, costs, approvals or payments; the quotation, PO and invoice numbers are stored as references only. The Orders board (`/orders/`) is where these requests are worked day to day. The request never changes a unit: stock moves through the existing reservation, receiving and delivery services, which write the same `StockMovement` rows as doing it by hand.

Services (all atomic, locking the request):

- `create_client_request`, `update_client_request` (header, lines and the fields of stages already reached).
- `advance_client_request(to_stage=...)`: one stage forward, only that stage's fields. The named stage must be the next one, so a repeated submit is refused.
- Stages after Received: Sent to accounting (`accounting_sent_date`) and Invoiced (`invoice_number`, `invoice_date`) are moved by hand, one at a time, only from a ready request (all units held). Their dates cannot go before Received. A request filled from stock goes straight to Received, which the board shows as "To send to accounting". If the request falls back below Received (a reservation released), these fields are kept, and refilling returns it to the furthest of them (`ClientRequest.ready_stage`).
- `step_back_client_request(reason)`: Invoiced, Sent to accounting, Ordered, PO approved or Waiting for PO, clearing that stage's fields. Received, Delivered and Cancelled cannot be stepped back. Delivering is allowed from Received, Sent to accounting or Invoiced.
- `cancel_client_request(cancel_reason)`: not for delivered requests. Releases every active reservation linked to the request and still for its client (`client_request_active_reservations`) through `release_reservation_record`; if one release is refused nothing changes.
- `reserve_client_request_stock(selections)`: one ordinary reservation for the client, its items linked to the request lines; cannot exceed what a line still needs.
- Receive Stock: an item input may carry `request_line`. `create_receiving_record` checks them first (request PO approved or ordered, same product, units created, not more than outstanding), reserves each request's units with its own `create_reservation_record` call (movements `received`, `reserved`) and returns `request_reservations`. Those lines are outside the receipt's own destination.
- `sync_client_request` sets Received / Delivered or returns the request to its manual stage. The stock services call it after: reservation release, delivery create, delivery cancel, delivery date change, receiving create and receiving cancel.

Line progress (`client_request_line_progress`): *held* = linked reservation item on an active reservation for the request's client; *delivered* = sent to that client by a completed delivery made from that reservation (a later client return does not undo it). A delivery of loose available stock, or to another client, does not count. Editing reservations or deliveries directly in Django admin does not resync a request.

Edits: a reservation linked to a request cannot change its client or party (refused, naming the request); cancelled requests are read-only; delivered ones keep client and lines; the client cannot change while units are reserved or delivered; a line cannot go below, or be removed while it has, reserved or delivered units.

| Endpoint (under `/api/stock/`) | Methods | Permission |
|---|---|---|
| `client-requests/` (`q`, `client`, `open=1`, `receivable=1`), `client-requests/<id>/` | GET | view client request |
| `client-requests/` | POST | add client request |
| `client-requests/<id>/` | PATCH | change client request |
| `client-requests/<id>/advance/` | POST | change client request |
| `client-requests/<id>/step-back/` | POST | change + step back |
| `client-requests/<id>/cancel/` | POST | change; plus change reservation and change product unit when it releases any |
| `client-requests/<id>/reserve/` | POST | change client request, add reservation, change product unit |
| `receiving-records/` with `request_line` | POST | the receiving pair, plus change client request, add reservation, change product unit |

The payload carries each line's `available_units`, counts and `progress` label, `attention` names, and linked `reservations`, `receivings` and `deliveries` (each null without that record's view permission). Reservation, receiving and delivery detail payloads carry `client_requests` (`[{id, request_number}]`, null without the client request view permission; only on a single record, not in lists). A delivery counts only when made from the request's reservation to its client. Search (list `q` and the global search group) matches number, client, reference, quotation #, supplier (the request's or any line's) and PO number.

Several suppliers: each active line has its own `supplier` (`ClientRequestLine.supplier`). `advance` to `ordered` and `PATCH` take `line_suppliers: [{line, supplier | supplier_name_input}]` (the old single `supplier` still works and covers every line left out); ordering needs a supplier for every line not already filled from stock, and `ClientRequest.supplier` becomes the shared supplier or null. The change is logged as a `Suppliers` history row (`CLIENT_REQUEST_HISTORY_FIELDS`, text like `CTNet: Sunmi POS; ayoubcomputers: Xprinter`); Step Back from Ordered clears the line suppliers. A line added after ordering takes the single supplier, if there is one. The payload adds, per line, `supplier`, `supplier_name`, `suggested_supplier` and `suggested_supplier_name` (the supplier the product was last bought from: newest request line with one, else newest receiving), and on the request `suppliers` (`[{id, name}]`, line order) and `waiting_suppliers` (names of the suppliers that still have outstanding lines). Receiving stays one record per supplier delivery through the unchanged `receiving-records/`; the request becomes Received only when every line is covered (`sync_client_request`).

For the Orders board each payload also carries `client_phone` and `client_email` (read-only, from the client, for the message drafts), `board_column` (`selectors.CLIENT_REQUEST_BOARD_COLUMNS`: `waiting_po`, `to_order`, `waiting_supplier`, `to_accounting`, `waiting_invoice`, `to_deliver`; null when delivered or cancelled), `days_in_stage` (days since the current stage's date; for Sent to accounting and Invoiced, since the later of that date and the received date, so a refilled request counts from the refill) and `units` (the units held for the request: id, product, serial, reservation id and number; null without the reservation view permission). The board's panels use only the endpoints above plus `receiving-records/` (with `request_line`), `deliveries/` (`from_reservation`, all of that reservation's units) and `signatures/`. The "undelivered" attention covers Received, Sent to accounting and Invoiced.

Command Center (`client_requests_dashboard`): a card with counts per open stage, and Needs Attention rows (shown on Operations too) for `selectors.CLIENT_REQUEST_ATTENTION`: waiting for a PO more than `CLIENT_REQUEST_PO_WAIT_DAYS` (3) days, ordered and past the expected date (which is optional; a request with none is never overdue), received more than `CLIENT_REQUEST_UNDELIVERED_DAYS` (7) days ago and not delivered. The same rule marks the list rows each link filters to.

## Quotation import from email

Also reads sales invoices; this block overrides older detail below. Any PDF in an email is read and recognised by its text (`kind` quotation or invoice; anything else is ignored). The stored Number is short (`parser.short_number`: `26-7629`, `26-1093`, `3985`). A request is created only when the client and every hardware or accessory line are matched and the Number is new. Otherwise it waits as `pending`: unmatched or unreadable rows, a Number seen before, or a client with an open request (or one from the last 60 days) sharing any item, no Number, or a priced row not understood (`POST incoming/<id>/link-request/ {client_request}`, needs change incoming quotation + change client request). Software/services only becomes status `no_hardware` ("Nothing to order"), which can still be reviewed.

Accounting emails quotation PDFs; `manage.py import_quotations` (in `apps.quotes`) turns them into client requests. It is **off unless `BIM_IMAP_ENABLED`** is set, and runs only on production from a scheduled task ([Development](Development.md#quotation-import-production-only)).

- **Mailbox, read-only** (`mailbox.py`): one IMAP folder (`BIM_IMAP_FOLDER`) is selected read-only and every fetch is `BODY.PEEK`, so no mail is marked read, flagged, moved or deleted. Mail from the last 14 days (`--days`) from each `BIM_IMAP_ACCEPTED_SENDERS` address is searched; the From address is then checked exactly (IMAP matches parts of it). The header is read first and a known Message-ID is skipped without downloading the message. Each PDF attachment whose name contains `quotation` or `quote`, looks like a quote number (`LB-Q-3985 Rev 2 - Client.pdf`, `QT26-7635.1-SH.pdf`) is imported (any case); invoice PDFs such as `posinvoiceretail 6873.pdf` are not (`is_quotation_filename`). A message without a Message-ID gets a stable stand-in key from From, Date and Subject. The IMAP client comes from `Command.imap_factory`, so tests use a fake.
- **PDF text** (`pdf_text.py`, `pypdf`): in memory, layout mode with plain mode as fallback, at most 20 pages. An attachment over `BIM_IMAP_MAX_ATTACHMENT_MB` (default 15 MB) is never handed to the parser: it is logged and kept as a pending quotation saying it is too large. The PDF, its bytes and its raw text (which holds prices) are never stored. An unreadable or password-protected PDF is kept as a pending quotation with the reason.
- **Parser** (`parser.parse_quotation_text(text)`): quote number (`Quotation No`, `Quote #`, `Ref`, `Proforma`, ...), client name (`Customer`, `Client`, `Bill To`, `To:` ..., value on the same or the next line), client phone and email (from the client's block, else the last one before the table, since a letterhead comes first), and lines (`description`, `quantity`, optional `code`) from the table under a header holding a description word and a quantity word: columns lined up with the header when they are, else quantity first or last with trailing prices dropped; `2 x item @ price` lines also without a header. A wrapped description joins the line above. The table ends at totals or terms. Software, licence and services lines (by section heading, Type column, or words like licence, subscription, installation, support) are only counted (`skipped_lines`). Prices are recognised only to be dropped. **Built without a real accounting sample: tune it on one** (the synthetic layouts are in `apps/quotes/tests/fixtures.py`).
- **Matching** (`matching.py`): a client by exact name, else email, else the last 7 digits of a phone; a product by code (SKU or barcode), exact description, SKU inside the text, brand and model words, or every word of the product's description. Only a single candidate counts; anything ambiguous is left for review. Only active records.
- **Services** (`apps/quotes/services.py`): `import_quotation()` skips a Message-ID already seen and keeps a quote number already seen (on an `IncomingQuotation` or typed on a `ClientRequest`) as Dismissed, "Already imported", so it is not read again. When the client matches and at least one hardware line matches a product it creates the request through `create_client_request` (Requested, no unit touched, lines naming one product added up, reference = email subject, request date = the email's date), notes "Imported from email." plus the lines it could not match, and a `Source` row in the request's history; the quotation is `approved` with no reviewer. Otherwise it waits as `pending` with the reason in `problem`. `create_request_from_quotation()` (the reviewer's client, possibly a new one by name, and lines) and `dismiss_quotation()` act on pending ones only, under a row lock.
- **Shared importer** (`importer.import_email(mail)`): the per-email loop (all PDFs of one email in one transaction) used by the IMAP command, `--from-folder` and the upload. It returns one result per PDF: `{attachment, outcome (created|pending|skipped|failed), text, quotation_id, request_number, rolled_back}`.
- **Email files** (`emailfile.read_email_file(filename, data)`): `.eml` (stdlib `email`, `policy.default`) or Outlook `.msg` (`extract-msg`) become the same `QuotationEmail`: Message-ID (else the stable hash stand-in), sender address, subject, date and the quotation PDFs. Files over 25 MB are refused unread; any parser error becomes an `EmailFileError` ("Could not read this file."), never a 500. Any other extension returns `None`. `--from-folder` reads `.eml` and `.msg`.
- **Remembered matches** (`QuotationAlias`: `kind` client/product, normalized lower-case `text`, unique per kind, `client` or `product` FK, cascade). `match_client(name, phone, email, subject)` reads the email title first, because the printed name is often a person: an alias on the whole subject, then a client whose full name (5+ characters, whole words) is in the subject if exactly one is. Then an alias on the printed name, then the rules above. An unread table row is quoted, without its prices, in `problem`. Advancing to Waiting for PO may carry `line_suppliers`. A request can take over a whole reservation made by hand for its client (`use_client_reservation`, `POST client-requests/<id>/use-reservation/`; no status change); detail responses list them in `client_reservations`. A cancelled request no longer counts as already imported, and its email can be added again. In a table with price columns, a line with no price whose text ends left of the QTY column is part of the description above, not an item. `match_product` tries an alias on the description first (a product in a product group is judged on the group's merged stock as usual, so lines are unchanged). `create_request_from_quotation` stores the aliases in the same transaction: the quotation's client name (and the subject, when the chosen client differs from the auto-match) for the client, and each line's description for its product. A line's description comes from the optional `description` in `line_inputs`, else from the quotation line at the same position when both lists have the same length. Aliases are configuration, not records: no history, global search or dashboard entry, and no role has permissions on them (`roles.NEVER_GRANTED`).
- **Suggestions** (`suggestions.py`): closest active clients (name and subject) and products (brand + model + description) by character similarity and shared words, at most 5 each, score 0.3 or more.
- **Outcomes** are logged (logger `apps.quotes.import`) and printed one per attachment, then a totals line. Missing settings while enabled stop the run naming the missing variables, never their values; a refused login or a server error stops the run. One email's quotation PDFs are kept together or not at all: if one fails (an error, not an unreadable PDF, which waits for review), the email's other PDFs are rolled back too, so the email stays unknown and the next run reads all of it again without duplicating anything.

| Endpoint (under `/api/quotes/`) | Methods | Permission |
|---|---|---|
| `incoming/` (`status`: `pending` default, `approved`, `dismissed`, `all`; `q`), `incoming/<id>/` | GET | view incoming quotation |
| `incoming/<id>/create-request/` `{client or client_name_input, line_inputs, quotation_number?, reference?, request_date?, notes?}` | POST | change incoming quotation + add client request |
| `incoming/<id>/dismiss/` `{reason?}` | POST | change incoming quotation |
| `incoming/upload/` multipart `files` (1 to 20 `.msg`/`.eml`, 25 MB each) | POST | change incoming quotation + add client request |
| `incoming/<id>/suggestions/` | GET | view incoming quotation |

`upload/` answers `{"results": [{"file", "outcome": created|pending|skipped|failed|ignored, "message", "quotation": id|null, "request_number": str|null}]}`, one row per PDF found (`ignored`: not an email file, or no quotation PDF inside). Files are read in memory; neither the email nor its PDF is stored. A PDF that was dismissed before answers `dismissed`; posting it again with `replace_dismissed=1` removes that entry and reads it as new (the drop zone's **Add as new**). `suggestions/` answers `{"client": [{"id","name","score"}], "lines": [{"index", "products": [{"id","label","score"}]}]}`. Client requests carry a read-only `source_email: {"sender","subject"} | null` (the newest quotation email linked to them; one query per list).

Roles: Administrator and IT Support get view and change, Viewer view only; nobody gets `delete_incomingquotation` (`roles.NEVER_GRANTED`; the admin is read-only), since the rows are what stops an email being imported twice. Global search has an Incoming Quotations group (quote number, client, subject). Command Center: `incoming_quotations_dashboard` adds a Needs Attention row (module `operations`) while any quotation is pending.

## Generic (no-serial) units

Units received without a typed serial are "generic": `ProductUnit.serial_is_generated=True`. `backend/apps/stock/serials.py` generates the serial (`generate_receiving_serials`, `generate_unit_serial`; unique against existing serials) but never changes a status or writes a movement. `services.py` is not involved in this feature.

- Receive Stock: each item input takes `serial_numbers` (typed/scanned only) and `auto_serial_count`; `len(serial_numbers) + auto_serial_count` must equal `quantity`. `ReceivingRecordSerializer.create` generates the missing serials, calls `create_receiving_record` unchanged, then flags exactly those units, all inside one `transaction.atomic()`.
- Add Unit (`POST /api/stock/product-units/`): `serial_number` may be omitted or blank on create; the backend generates it and flags the unit. Blank is still rejected on update.
- `serial_is_generated` is read-only on `ProductUnitSerializer` and appears on every item serializer (receiving, delivery, reservation, issue, repair, removal, client return) so record pages can group generic lines.
- Replacing a generated serial with a typed one (unit edit `details/`, `PATCH product-units/<id>/`, Django admin) sets the flag to `False`.
- `GET /api/stock/client-returns/returnable-generic-groups/` (`q`, `delivery`; needs the client return view permission) returns generic sold units grouped per product and client: `count` and `unit_ids` ordered oldest delivery first. Only units `create_client_return_record` would accept are included. `returnable-units/` no longer lists generic units unless `q` equals the serial exactly.
- The pickers resolve a quantity to specific unit ids before submitting, so every workflow endpoint receives the usual `unit_ids`. If a picked unit was taken meanwhile, the existing service validation answers with a normal 400 message.

## Stock for an office employee

Items for staff are assigned, never delivered; delivery is only for clients.

- `POST receiving-records/` takes at most one destination: `reserve_for_client` / `reserve_client_name_input`, `reserve_for_internal` / `reserve_internal_name_input` / `reserve_internal_kind_input`, or `assign_to` / `assign_to_name_input` / `assign_to_kind_input`. Units of the lines with `reserve` true (default) go there. `create_receiving_record` calls `create_reservation_record` or `create_issue_record` in the same transaction; an assignment is dated with the receiving date and has no expected return. The response carries `reservation` or `assignment`. Movements per unit: `received`, then `reserved` or `issued`.
- Reserving needs the reservation add permission and product-unit change; assigning needs the issue add permission and product-unit change, besides the receiving pair.
- `POST issues/` with `from_reservation` assigns an active employee reservation: `create_issue_record` calls `release_reservation_record` (reason `Assigned to <name>`) and assigns every unit of it, atomically. Movements: `reservation_released`, `issued`, both dated with the assignment date, which cannot precede the reservation. Client, supplier and closed reservations and partial unit lists are refused. It needs issue add, reservation change and product-unit change. (Delivering from a reservation asks only for the delivery pair.)
- `GET reservations/` carries `assignment`; assignment payloads carry `from_reservation` and `from_reservation_number`.
- Pending work counts (`selectors.pending_issue_count`, `overdue_issue_count`) include only assignments with an expected return date; one without a date is permanent.
- `ProductUnit.status_label` and `StockMovement.type_label` read "Assigned" for an assignment with no expected return date. Lists that show unit status prefetch `issue_items__issue`.

## Record signatures

`RecordSignature` (`models.py`, migration `0045`) holds a drawn PNG signature for a Receiving, Delivery, Assignment (Issue), Client Return, Reservation or Repair record, keyed by `record_type` + `record_id` like `RecordChange`. Logic lives in `backend/apps/stock/signatures.py` (`SIGNABLE_RECORDS` registry, `validate_signature_png`, `add_record_signature`), not in `services.py`: it never changes a unit status and never writes a `StockMovement`. Adding another signable type is one registry entry.

- `GET /api/stock/signatures/?type=&id=` lists a record's signatures (oldest first, metadata and `image_url` only). Needs `VIEW_RECORD_SIGNATURE` and the record type's view permission.
- `POST /api/stock/signatures/` `{type, id, image, signer_name, role_label}` adds one. Needs `ADD_RECORD_SIGNATURE` and the record type's view permission, checked before the body is read. It deliberately does not need `CHANGE_PRODUCT_UNIT` (convention 2's pairing is for writes that mutate units; this touches none). Viewer cannot add; IT Support can.
- `GET /api/stock/signatures/<id>/image/` serves the PNG (`Cache-Control: private, no-store`), same permissions. Signatures are stored in the database (not `media/`), so one backup or rollback carries records and signatures together.
- Append-only: no PUT/PATCH/DELETE routes, read-only admin, no group is given a delete path. A cancelled record keeps its signatures and can still be signed.
- Validation: PNG only, at most 204800 bytes, at most 1600x800, not blank; a non-blank signer name is required (a blank or whitespace-only name is a 400), role max 50 and optional, name max 150. Each signature writes a "Signature added" `RecordChange` row in the same atomic block.
- A drawn image is evidence a person signed, not a cryptographic signature.

## Selectors

Stock read/query helpers live in `backend/apps/stock/selectors.py`.

Use selectors for reusable read logic that feeds dashboards, summaries, and app-shell data.

Dashboard receiving counts and recent receiving panels are based on real active `ReceivingRecord` rows. ProductUnit-only rows from manual Add Unit are inventory maintenance records, not receiving records.

Recent delivery panels and delivery activity are based on real active `DeliveryRecord` rows. Sold `ProductUnit` rows that are not linked to a delivery item are not shown as delivery records and must not generate fake delivery detail links.

Product movement history is based on real `StockMovement` rows. Product detail reads movement rows through `/api/stock/products/<id>/movements/`, which requires the stock movement view permission. With `?limit=` (max 200) and `?offset=` it answers `{count, next, previous, results}` for the whole history; with no `limit` it returns the newest 50 as a plain list.

Product unit statuses for office deployment are `available`, `reserved`, `issued`, `sold`, `repair`, `removed`, and `inactive`. `removed` is the permanent status set by a Removal Record (damaged, lost, stolen, written off); `inactive` is only set by cancelling a receiving record or resolving a repair as deactivated. `returned` and `damaged` are not status values. Client Return moves sold units back to available or repair through its own operational record.

Reservation record list search supports reservation number, reserved-for text, the current name of the linked client, supplier or employee, reason, product-unit serial number, product description, and product SKU. Reservation list/detail access uses the reservation record view permission. Creating a reservation requires both the reservation record add permission and product-unit change permission because selected stock units are marked reserved. Releasing or cancelling a reservation requires both reservation record change permission and product-unit change permission because linked units return to available stock.

Issue record list search supports issue number, issued-to text, the current name of the linked employee or department, reason, product-unit serial number, product description, and product SKU. Issue list/detail access uses the issue record view permission. Creating an issue requires both the issue record add permission and product-unit change permission because selected stock units are marked issued. Returning an issue requires both issue record change permission and product-unit change permission because linked units return to available stock.

Create Issue only accepts active available product units. Issued units cannot be delivered directly by Create Delivery; they must be returned to available first.

Repair record list search supports repair number, repair reason, supplier name, the client or employee the item came from, product-unit serial number, product description, and product SKU. Repair list/detail access uses the repair record view permission. Creating a repair requires both repair record add permission and product-unit change permission because selected stock units are marked repair. Resolving a repair requires both repair record change permission and product-unit change permission because linked units return to available or are made inactive.

Create Repair only accepts active available product units. Reserved units must be released/cancelled first, issued units must be returned first, and sold units must go through Client Return before they can enter repair.

Client return record list search supports return number, original delivery number, linked client name, compatibility client text, received-from text, reason, product-unit serial number, product description, and product SKU. The API field `customer_name` remains for compatibility, while new office records can also link to `client`. Client return list/detail access uses the client return record view permission. Creating a client return requires both client return record add permission and product-unit change permission because selected sold units are moved back to available or repair.

Create Client Return only accepts active sold product units linked to active items on completed delivery records. It blocks duplicate returns through active return-item checks and blocked status checks. Delivery cancellation remains a separate correction workflow; client return is a real operational return event and does not change the original delivery record status.

## Services

Stock write workflows that span multiple models live in `backend/apps/stock/services.py`.

Current services:

- `create_stock_movement`: centralized helper for operational stock movement rows.
- `create_receiving_record`: creates operational receiving records and items, and creates/links `ProductUnit` rows when serial numbers are supplied.
- `update_receiving_record_header`: updates safe receiving header fields and line cost/notes, synchronizing available linked stock-unit purchase metadata.
- `cancel_receiving_record`: cancels a receiving record only while linked stock units are still unused and available.
- `create_delivery_record`: creates operational delivery records and items, marks selected product units sold, and records delivery movements.
- `update_delivery_record_header`: updates safe delivery header fields and delivery item notes, synchronizing sold dates only for untouched sold units.
- `cancel_delivery_record`: cancels a delivery record only while linked stock units are still untouched sold units for that delivery.
- `create_reservation_record`: creates operational reservation records and items, marks selected available product units reserved, and records reservation movements.
- `release_reservation_record`: releases or cancels a reservation only while linked stock units are still untouched reserved units for that reservation.
- `create_issue_record`: creates operational issue records and items, marks selected available product units issued, and records issue movements. With `from_reservation` it first releases that employee reservation.
- `return_issue_record`: returns an issue only while linked stock units are still untouched issued units for that issue.
- `create_repair_record`: creates operational repair records and items, marks selected available product units repair, and records repair movements.
- `resolve_repair_record`: resolves a repair only while linked stock units are still untouched repair units for that repair, returning units to available or making them inactive.
- `create_client_return_record`: creates operational client return records and items, validates selected units are active sold units linked to completed delivery items, moves them to available or repair, clears sold date, and records client-return movements.
- `plan_client_upgrade_rollout` and the updater and upgrade services: see [Client versions and upgrades](#client-versions-and-upgrades).

Receiving creation, receiving cancellation, delivery creation, delivery cancellation, reservation creation, reservation release/cancel, issue creation, issue return, repair creation, repair resolution, client return creation, manual Add Unit, and direct product-unit status updates now write `StockMovement` rows going forward. Clean deployments do not need legacy backfill.

Every `update_*` function in `services.py` (receiving, delivery, reservation, issue, repair, client return, client upgrade, updater, product unit details, product group) is `@transaction.atomic`, so a header edit and its `RecordChange` log rows are saved together or not at all.

Keep views thin. Broader stock adjustment workflows should write movements through services instead of direct ad hoc model updates.

## Admin

Django admin remains a supported operational surface for non-technical staff. Admin configuration should stay readable, searchable, and permission-aware.

## Reports

`apps/stock/reports.py` holds the read-only reports; `GET /api/stock/reports/<kind>/` (`ReportAPIView`) serves them, each behind its own view permission. Counts only, never a price.

- `stock` (`VIEW_PRODUCT_UNIT`): `{rows}`, one row per active product that has units on hand: `product`, `sku`, `brand`, `category`, `available`, `reserved`, `issued`, `repair`, `total`. `sold`, `removed` and inactive units are not on hand (as `Product.total_units`).
- `movements` (`VIEW_STOCK_MOVEMENT`): `{from, to, rows}`, `StockMovement` rows in the range counted per type: `type`, `label`, `movements`, `units` (distinct).
- `deliveries` (`VIEW_DELIVERY_RECORD`): `{from, to, rows}`, completed deliveries in the range grouped by the name on the record: `client`, `client_name`, `deliveries`, `units`.

- `low-stock` (`VIEW_PRODUCT_UNIT`): products and groups out of stock (with an alert level set) or at/below it, judged by `selectors.stock_alert_entries` like the Inventory filters: `id`, `name`, `category`, `available`, `alert_level`, `state`.
- `held-out` (`VIEW_ISSUE_RECORD` and/or `VIEW_RESERVATION_RECORD`; each record type only for users who may view it, 403 with neither): active issues and reservations, longest first: `kind`, `number`, `holder`, `since`, `days`, `due` (issues only), `units`, `href`.
- `repairs` (`VIEW_REPAIR_RECORD`): active repairs, longest first: `number`, `vendor`, `reason`, `since`, `days`, `units`, `href`.
- `client-history` (`VIEW_DELIVERY_RECORD` and `VIEW_CLIENT`): `?client=<id>` (400 without, 404 unknown) returns `{client_name, rows}`, each unit of the client's completed deliveries, newest first: `date`, `delivery`, `invoice`, `product`, `serial`, `now` (the unit's status label), `href`.

- `orders` (`VIEW_CLIENT_REQUEST`): every open client request in workflow order, longest in its stage first: `number`, `client_name`, `stage`, `supplier`, `po_number`, `products` (sum of line quantities), `since` (date the stage was reached), `days_in_stage`, `days_open`, `expected`, `overdue` (ordered and past the expected date), `href`. No prices or approvals.
- `receiving` (`VIEW_RECEIVING_RECORD`, dated): recorded receivings grouped by supplier: `supplier`, `supplier_name`, `receivings`, `units` (sum of item quantities). Never the cost.

The dated ones take `from` / `to` (`YYYY-MM-DD`, inclusive, default the current month); a bad date or `from` after `to` answers 400. An unknown kind answers 404. Tests: `tests/test_reports.py`.

## Activity log

`apps/stock/activity.py` and `GET /api/stock/activity/` (`ActivityLogAPIView`): one newest-first feed of stock movements (`StockMovement`, needs `VIEW_STOCK_MOVEMENT`) and record edits (`RecordChange`, each record type behind its own view permission, the list in `activity.EDIT_TYPES`, same rule as `RecordHistoryAPIView`). A user with none of those gets 403; with some, only those sources. Query: `kind` (`movement` / `edit`), `from`, `to`, `user` (id), `q` (serial, product, reason, record number, field), `offset`, `limit` (default 50, at most 100). Answers `{rows, has_more, people}` (`people` only at offset 0, for the Who filter); each row has `kind`, `at`, `by`, `what`, `reference`, `detail`, `href`. Costs are never returned: an edit to a field whose label contains cost or price reads "<label> changed". Tests: `tests/test_activity.py`.
