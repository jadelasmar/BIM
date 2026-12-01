# Client Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track one client request from email through PO, order, receiving and delivery.

**Architecture:** Two new models (`ClientRequest`, `ClientRequestLine`) plus a nullable `request_line` on `ReservationItem` and `ReceivingItem`. All rules live in `services.py`; existing stock services call `sync_client_request()` after changing a linked record. The UI is new pages in `AppRouter.jsx` plus small additions to Receive Stock, the client page and Operations.

**Tech Stack:** Django 6, DRF, SQLite, React 19, Tailwind 3.4.

**Spec:** `docs/superpowers/specs/2026-12-01-client-requests-design.md`

## Global Constraints

- No prices, costs, approvals or payments on a request; only the PO number.
- The request never sets `ProductUnit.status`; it goes through `create_reservation_record`, `release_reservation_record`, `create_receiving_record`, `create_delivery_record`.
- Numbers `REQ-YYYY-####`, year of `request_date`.
- Statuses: `requested`, `waiting_po`, `po_approved`, `ordered`, `received`, `delivered`, `cancelled`.
- `CLIENT_REQUEST_PO_WAIT_DAYS = 3`, `CLIENT_REQUEST_UNDELIVERED_DAYS = 7` ("more than").
- Permission constants only; no group gets delete; `step_back_clientrequest` is Administrator only.
- Every `update_*` service is `@transaction.atomic`; edits logged with `log_record_changes`, record type `client_request`.
- Field order: date, external party, internal references, Notes last.
- Rows use `ClickableRow`; tokens in `ui_config.py` and `uiRegistry.js` / `statusStyles.js` stay in step.
- Existing function names that `tests.py` slices `AppRouter.jsx` by must stay in their relative order.
- Dev database only; never deploy.

## Review Focus

- Double-clicked stage button: the second `advance` with the same `to_stage` is refused, not applied to the next stage. (Task 2)
- Two receiving lines pointing at one request line that together exceed outstanding: refused, nothing saved. (Task 2)
- Reservation on a request edited to another client, then delivered: it does not count and the request is not marked Delivered. (Task 2)
- Cancel when one linked reservation can no longer be released: nothing changes at all. (Task 2)
- Delivery cancelled after the request read Delivered: it returns to its manual stage. (Task 2)

---

### Task 1: Schema, permissions, admin

**Files:** Modify `backend/apps/stock/{models,constants,roles,admin}.py`; create `migrations/0051_client_requests.py` (via `makemigrations`).

**Produces:** `ClientRequest` (fields per spec; `OPEN_STATUSES`, `MANUAL_STATUSES`; property `manual_stage`; `get_filled_from_stock_display`), `ClientRequestLine(request, product, quantity, isactive, crdate)` with `related_name="lines"`, `ReservationItem.request_line` (`related_name="reservation_items"`), `ReceivingItem.request_line` (`related_name="receiving_items"`); constants `VIEW_/ADD_/CHANGE_CLIENT_REQUEST`, `STEP_BACK_CLIENT_REQUEST`.

- [ ] Add models, constants; `roles.NEVER_GRANTED` gains `delete_clientrequest`, `delete_clientrequestline`; new `ADMIN_ONLY = ("step_back_clientrequest",)` excluded from IT Support.
- [ ] Read-only admin with a read-only line inline.
- [ ] `python manage.py makemigrations bim_stock -n client_requests`, then `python manage.py migrate`.
- [ ] Commit `Client requests: models and permissions`.

### Task 2: Services

**Files:** Modify `backend/apps/stock/services.py`; test `backend/apps/stock/tests.py`.

**Produces:**
- `client_request_line_progress(lines) -> {line_id: {"held","delivered","filled","received","from_stock","delivered_dates"}}`
- `sync_client_request(client_request, *, changed_by=None, on_date=None) -> ClientRequest`
- `create_client_request(*, lines, client=None, client_name_input="", request_date=None, reference="", handled_by=None, notes="", created_by=None)`; `lines = [{"product", "quantity"}]`
- `update_client_request(client_request, *, changed_by=None, lines=None, client=None, client_name_input="", supplier_name_input="", **header_and_stage_fields)`
- `advance_client_request(client_request, *, to_stage, changed_by=None, po_sent_date=None, po_number="", po_approved_date=None, supplier=None, supplier_name_input="", order_date=None, expected_date=None)`
- `step_back_client_request(client_request, *, reason, changed_by=None)`
- `cancel_client_request(client_request, *, cancel_reason, cancelled_by=None)`
- `reserve_client_request_stock(client_request, *, selections, reserved_by=None) -> ReservationRecord`; `selections = [{"line", "unit_ids"}]`
- `create_receiving_record` accepts `item_data["request_line"]` and sets `receiving.request_reservations = [(request, reservation)]`.

Tests (`ClientRequestTestCase(StaffStockTestMixin)` helper base):

- `test_create_numbers_and_logs` : `REQ-<year>-0001`, `-0002`; timeline has Stage "" -> "Requested"; duplicate product, zero quantity, no lines, missing client refused.
- `test_stages_move_one_at_a_time_with_their_fields` : skipping and repeating a `to_stage` raise; each missing field raises; earlier date raises; no manual `received`/`delivered`.
- `test_step_back_clears_the_left_stage` : ordered -> po_approved clears supplier/order/expected; reason required; refused for received, requested, cancelled.
- `test_reserve_from_stock_links_and_fills` : movements `["reserved"]`; reservation party = client; all filled -> `received`, `filled_from_stock`; wrong product / over quantity refused with no movement.
- `test_release_moves_back_to_the_manual_stage`.
- `test_one_receiving_fills_two_requests` : two reservations, each unit `["received","reserved"]`, both `received`, `filled_from_stock` false.
- `test_partial_receipt` : progress "1 of 2 received", status `ordered`.
- `test_receiving_refusals` : not receivable status, wrong product, over-allocation across two lines, quantity-only line; nothing saved.
- `test_delivered_only_when_every_unit_is_delivered` then `cancel_delivery_record` -> back to manual stage; movements `["reserved","delivered","delivery_cancelled"]`.
- `test_delivery_to_another_client_does_not_count`.
- `test_cancel_releases_reservations` : movements `["reserved","reservation_released"]`; refused release leaves everything unchanged; delivered cannot be cancelled.
- `test_edit_rules` : client locked while units held; quantity below filled refused; line with filled units cannot be removed; adding a line moves `received` back.

- [ ] Write the tests, run them, see them fail.
- [ ] Implement; hooks go in `release_reservation_record`, `create_delivery_record`, `cancel_delivery_record`, `update_delivery_record_header`, `create_receiving_record`, `cancel_receiving_record`, `update_reservation_record_header`.
- [ ] `python manage.py test apps.stock.tests -k ClientRequest` passes.
- [ ] Commit `Client requests: stage rules, reserve, receive and delivery sync`.

### Task 3: API, search, dashboard, shell data

**Files:** Modify `serializers.py`, `api_views.py`, `api_urls.py`, `selectors.py`, `dashboard.py`, `apps/core/{dashboard,ui_config,urls,views}.py`; test `tests.py`.

**Produces:** routes `client-requests/`, `client-requests/handlers/`, `client-requests/<pk>/`, `.../advance/`, `.../step-back/`, `.../cancel/`, `.../reserve/`; list params `q`, `client`, `open=1`, `receivable=1`; `selectors.client_request_attention(record, today)`, `selectors.CLIENT_REQUEST_ATTENTION`; `dashboard.client_requests_dashboard`; URL names `operations_client_requests`, `operations_create_client_request`, `operations_client_request_detail`; `initial_data.api.clientRequests|clientRequestDetail|clientRequestHandlers`, `routes.clientRequests|createClientRequest`, permissions `canViewClientRequest, canCreateClientRequest, canEditClientRequest, canStepBackClientRequest, canReserveForClientRequest, canReceiveFromRequest`.

Tests:
- `test_role_matrix` : Viewer 200 reads / 403 writes; IT Support creates, advances, cancels, 403 step back; Administrator steps back; DELETE 405; no group has delete.
- `test_reserve_cancel_and_receive_permission_pairs` : each missing codename -> 403 and nothing saved.
- `test_payload_has_progress_links_and_availability`.
- `test_handlers_hide_pending_and_inactive_users`.
- `test_global_search` : number, client, reference (also supplier, PO number); hidden without view permission.
- `test_command_center_counts_and_attention` : boundaries at exactly 3 / today / 7 days excluded; hrefs `?attention=...`; list payload `attention` matches the counts.
- Add `client-requests/1/...` routes to the existing write matrix expectations if needed.

- [ ] Tests fail, implement, tests pass.
- [ ] Commit `Client requests: API, search and Command Center`.

### Task 4: Frontend

**Files:** Modify `frontend/src/routes/AppRouter.jsx`, `constants/{statusStyles,uiRegistry}.js`.

**Produces:** `ClientRequestsPage`, `CreateClientRequestPage`, `ClientRequestDetailPage`, `ClientRequestSection`, `ReceiveFromRequests`, routes, Operations card. Request pages go together after `OperationsPage`'s neighbours that no test slices (just before `function RemovalRecordsPage`).

- [ ] Load the frontend-design skill; reuse existing primitives.
- [ ] Build the pages per the spec's Interface section.
- [ ] `npm run build` succeeds; `collectstatic`.
- [ ] Commit `Client requests: pages, receive from request and client page`.

### Task 5: Docs

- [ ] Update `Backlog.md` (item + decision), `Roadmap.md`, `Backend.md`, `Database.md`, `Frontend.md`, `CodeMap.md`, `DesignSystem.md`, `CLAUDE.md` (domain note).
- [ ] Commit `Docs: client requests`.

### Task 6: Verify and push

- [ ] `python manage.py check`, `makemigrations --check --dry-run`, focused tests, full suite, `npm run build`, `git diff --check`.
- [ ] Playwright full run (two requests, one receiving, delivery).
- [ ] Self-review the diff against the spec and Review Focus; fix.
- [ ] `git push origin main`.
