# Orders Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An `/orders/` board where every open client request is a card in the column of what it waits for, with a side panel for each next step.

**Architecture:** Two new hand-moved request stages (Sent to accounting, Invoiced) and a quotation number on `ClientRequest`; the server adds `board_column`, `days_in_stage` and held `units` to the request payload. The board is a React page that only calls existing endpoints (client-requests advance/reserve, receiving-records, deliveries, signatures), so stock still changes only in `services.py`.

**Tech Stack:** Django 6 + DRF + SQLite; React 19 + Vite + Tailwind 3.4.

**Spec:** `docs/superpowers/specs/2026-12-18-orders-board-design.md`

## Global Constraints

- No prices, costs, approvals or payments on the request, board or panels; PO, quotation and invoice numbers are references only.
- Unit status changes only through `services.py`; the board adds no new path. Unit Cost / Reference Sale Price are neither shown nor sent by the panels.
- The app sends no email (`mailto:` only).
- Cards and panels solid; only nexus tokens; both themes; `font-mono` only for numbers and serials.
- Dev server port 8001 only; never 8000. Never deploy.
- No new npm/pip dependency. Frontend files under ~60 KB; `AppRouter.jsx` only gets the route.

## Review Focus

- A request filled from stock while still in "Waiting for PO": expected to jump to "To send to accounting" (Task 1 test `test_stock_fill_goes_to_ready_stage_and_keeps_it`).
- Releasing a reservation of an Invoiced request: falls back to the manual stage, and returns to Invoiced when filled again (same test).
- Repeated click on a panel's Save (double submit): advance refuses the second (named-stage rule; Task 1 test `test_new_stages_move_one_at_a_time`); receiving uses an idempotency key (Task 5).
- Deliver with two reservations where the second fails: the toast names the delivery that was saved; the board reloads (Task 5, manual check in Task 7).
- Viewer opening the board: sees cards, no action buttons; APIs still refuse (Task 3 test `test_viewer_sees_board_without_write_flags`).

---

### Task 1: Request stages and quotation number (backend)

**Files:**
- Modify: `backend/apps/stock/models.py` (ClientRequest), `backend/apps/stock/services.py` (client request section), `backend/apps/stock/selectors.py` (attention)
- Create: `backend/apps/stock/migrations/0054_client_request_accounting.py` (makemigrations)
- Test: `backend/apps/stock/tests/test_orders_board.py`

**Interfaces:**
- Produces: `ClientRequest.STATUS_SENT_TO_ACCOUNTING = "sent_to_accounting"`, `STATUS_INVOICED = "invoiced"`, `READY_STATUSES = (received, sent_to_accounting, invoiced)`, `OPEN_STATUSES = MANUAL_STATUSES + READY_STATUSES`, property `ready_stage`; fields `quotation_number`, `accounting_sent_date`, `invoice_number`, `invoice_date`. `advance_client_request(..., accounting_sent_date=None, invoice_number="", invoice_date=None)`, `update_client_request(..., quotation_number=None, accounting_sent_date=None, invoice_number=None, invoice_date=None)`, `create_client_request(..., quotation_number="")`. `CLIENT_REQUEST_ATTENTION` values become `(statuses tuple, field, days)`.

- [ ] **Step 1: Write failing tests** in `test_orders_board.py` (`ClientRequestTestCase`):
  - `test_new_stages_move_one_at_a_time`: reserve to Received; advance `sent_to_accounting` with `accounting_sent_date=today` → status and date; repeat refused "not the next stage"; advance `invoiced` with `invoice_number=" INV-9 "`, `invoice_date=today` → `"INV-9"`; history has `("Stage", "Received", "Sent to accounting")` and `("Invoice number", "", "INV-9")`; no new StockMovement from the advances.
  - `test_new_stage_fields_required_in_date_order`: missing date → "Sent to accounting date is required."; date before received → "Sent to accounting date cannot be before the received date."; invoice without number → "Invoice number is required."; invoice date before sent → "Invoice date cannot be before the sent to accounting date."
  - `test_step_back_new_stages`: Invoiced → Sent to accounting (invoice fields cleared) → Received (date cleared) → refused "cannot be stepped back".
  - `test_stock_fill_goes_to_ready_stage_and_keeps_it`: request in Requested, reserve all → Received; advance to Invoiced; release the reservation → "requested", `invoice_number` kept; reserve again → "invoiced".
  - `test_delivery_from_invoiced_is_delivered` and `test_cancel_from_invoiced_releases`.
  - `test_quotation_number_saved_edited_and_logged`: create with `quotation_number="Q-12"`, update to "Q-13", history `("Quotation #", "Q-12", "Q-13")`.
  - `test_undelivered_attention_covers_ready_stages`: received 8 days ago and Invoiced → `"undelivered"` in attention and count 1.
- [ ] **Step 2: Run** `python manage.py test apps.stock.tests.test_orders_board` → FAIL.
- [ ] **Step 3: Implement.** Model fields/statuses (`status` max_length 20 fits). `CLIENT_REQUEST_NEXT_STAGE` gains received→sent, sent→invoiced; `CLIENT_REQUEST_STAGE_FIELDS` gains `sent_to_accounting: (("accounting_sent_date", "Sent to accounting date"),)` and `invoiced: (("invoice_number", "Invoice number"), ("invoice_date", "Invoice date"))`; history fields add `("quotation_number", "Quotation #")` after reference and the three new fields after delivered/received. New `_validate_ready_stages(request, stage)` (required fields, order received_date ≤ accounting_sent_date ≤ invoice_date). `sync` uses `ready_stage`; `step_back` sets status to `ready_stage` for ready statuses, clears char fields to "". Run makemigrations and migrate dev.
- [ ] **Step 4: Run** the new module plus `apps.stock.tests.test_client_requests` → PASS.
- [ ] **Step 5: Commit** "Client requests: Sent to accounting, Invoiced and Quotation #".

### Task 2: Request payload, API and search

**Files:** `serializers.py` (ClientRequestSerializer, Correction, Advance), `selectors.py` (`client_request_stock`, global search), `api_views.py` (list `q`), test module of Task 1.

**Interfaces:**
- Produces payload keys: `quotation_number`, `accounting_sent_date`, `invoice_number`, `invoice_date`, `board_column`, `days_in_stage`, `units` (`[{id, product, product_name, serial_number, serial_is_generated, reservation, reservation_number}]` or null).
- Produces `selectors.CLIENT_REQUEST_BOARD_COLUMNS` (ordered `[(key, label, statuses)]`: `waiting_po` "Waiting for PO" (requested, waiting_po); `to_order` "To order" (po_approved); `waiting_supplier` "Waiting for supplier" (ordered); `to_accounting` "To send to accounting" (received); `waiting_invoice` "Waiting for invoice" (sent_to_accounting); `to_deliver` "To deliver" (invoiced)), `client_request_board_column(status) -> str | None`, `client_request_days_in_stage(request, today=None) -> int | None`.

- [ ] **Step 1: Failing tests**: `test_board_column_and_days_for_each_stage` (every open status maps as above; delivered/cancelled → None; days = today − stage date); `test_payload_lists_held_units_for_the_board` (two units reserved → `units` has both serials with reservation number; null for a user without reservation view); `test_quotation_number_is_searchable` (list `?q=Q-77` and `/api/stock/search/?q=Q-77`); `test_advance_api_takes_new_stage_fields`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (`units` from the reservation items already loaded in `client_request_stock`, with `product_unit__product`, only active reservations for the client). **Step 4: Run** → PASS. **Step 5: Commit** "Client request payload: board column, days in stage, held units".

### Task 3: Page, navigation and Command Center

**Files:** `apps/core/urls.py` (`path("orders/", views.module_launcher, name="orders")`), `apps/core/views.py` (nav item after Operations, `routes.orders`), `apps/core/ui_config.py` (`orders` item, icon `kanban` or existing clipboard icon, label "Orders", tone orange), `apps/stock/dashboard.py` (card href/linkLabel "Open Orders board"), tests in `test_orders_board.py`.

- [ ] **Step 1: Failing tests**: `test_orders_page_renders_shell_with_navigation` (GET `/orders/` 200; nav item "Orders" active); `test_viewer_sees_board_without_write_flags`; `test_command_center_card_opens_the_board`.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS (plus `test_dashboard`/core tests that name the nav).
- [ ] **Step 5: Commit** "Orders page URL, navigation and Command Center link".

### Task 4: Existing request pages know the new stages and Quotation #

**Files:** `utils/clientRequests.js` (stages, open stages, next steps, standing), `constants/statusStyles.js`, `constants/uiRegistry.js` (`orders`), `utils/recordStatus.js` if it lists request stages, `clientRequestPanels.jsx` (stage track 8 columns, next step for received/sent), `ClientRequestDetailPage.jsx` (Step Back for new stages, Quotation row, "Open on the Orders board" link), `clientRequestForm.jsx` and `CreateClientRequestPage.jsx` (Quotation # after Client, summary too), `routes/AppRouter.jsx` (`/orders/` → `OrdersBoardPage`).

- [ ] Implement; `npm run build` passes; frontend source tests that name changed declarations still pass (`apps.stock.tests` modules reading client request sources). Commit "Client request pages: new stages and Quotation #".

### Task 5: The board and its panels

**Files:** Create `frontend/src/pages/orders/ordersBoard.js`, `OrdersBoardPage.jsx`, `orderPanels.jsx`, `orderDeliveryPanels.jsx`.

**Interfaces:** consumes Task 2 payload; endpoints `data.api.clientRequests` (`?open=1`, `{id}/advance/`, `{id}/reserve/`), `data.api.receivingRecords` (POST with `item_inputs[].request_line`, `auto_serial_count`, `idempotency_key`), `data.api.deliveries` (POST `from_reservation`, `unit_ids`, `client`, `receiver_name`, `invoice_number`, `delivery_date`, `notes`), `data.api.signatures` (POST `{type: "delivery", id, image, signer_name, role_label: "Receiver"}`), `data.api.productUnits?status=available&product=`.

- [ ] Build the page per the spec's Frontend and Visual direction sections (rail, columns, phone tabs, filters in URL, drawer panels, New order with `?new=1`). Exported names: `OrdersBoardPage`, `OrderPanel`, `AskForPoPanel`, `RecordPoPanel`, `OrderFromSupplierPanel`, `ReserveFromStockPanel`, `ReceiveOrderPanel`, `RecordInvoicePanel`, `SendToAccountingPanel`, `DeliverOrderPanel`, `NewOrderPanel`, `accountingListText`.
- [ ] Test `test_board_panels_use_the_existing_endpoints` (react_declarations): `ReceiveOrderPanel` source contains `receivingRecords` and `request_line`; `DeliverOrderPanel` contains `deliveries` and `from_reservation` and no `unit_sale_prices`; no orders file contains `price` or `cost`. Plus `test_panel_receiving_payload_writes_the_same_records` (POST the exact panel shape → receiving, reservation for the client, movements `received` then `reserved`, request Received) and `test_panel_delivery_payload_writes_the_same_records` (delivery per reservation → `delivered` movements, request Delivered).
- [ ] `npm run build`; commit "Orders board with step panels".

### Task 6: Docs and backlog

- [ ] Backend.md (client requests: stages, fields, payload, attention, board), Frontend.md (routing `/orders/`, pages table, Orders board section), DesignSystem.md (pipeline rail, drawer panel, new stage badges), CodeMap.md (pages/orders files, flow), Roadmap.md (Orders board in Completed; Near-Term order: Orders board, then employees import, then shell redesign), Backlog.md (decision "2026-12-18 Client orders are worked from the Orders board; invoice and quotation numbers are references only"; item "Receiving | One supplier delivery received against several orders at once | feature | open"). Commit "Docs: Orders board".

### Task 7: Verify and push

- [ ] `collectstatic` then full suite `python manage.py test --parallel`; all pass.
- [ ] Playwright on `http://127.0.0.1:8001/orders/`: one test request through every column, every panel, both themes, phone width 390px; screenshots of the board and each panel.
- [ ] `git push` (never deploy).
