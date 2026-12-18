# Orders Board: design

Date: 2026-12-18. Status: approved by delegation (the owner asked for spec, plan and implementation without reviews in between; the finished result is reviewed). Calls the owner did not make are listed under "Builder's calls".

## Intent

Client orders are tracked as Client Requests (`REQ-YYYY-####`), but the work itself is spread over the request page, Receive Stock, Create Delivery and email. The Orders board becomes the daily screen: every open request is one card in the column that says what it waits for, and every next step is done from a side panel without leaving the board. Accounting sits in the middle of the flow (they need the serial list to invoice), so two hand-moved stages are added after Received: Sent to accounting and Invoiced.

## Goals

- `/orders/` board: one card per open request, six columns, filters (mine / everyone, client, search), phone layout with the columns as tabs.
- One side panel per step: ask for PO, record PO, order, reserve from stock, receive, send to accounting, record invoice, deliver, new order.
- Request gains **Quotation #** (searchable) and the stages **Sent to accounting** (date) and **Invoiced** (invoice number and date) between Received and Delivered, with Step Back.
- Everything that moves stock goes through the existing endpoints and services, so the board writes exactly the records and movements the normal pages write.

## Non-goals and anti-goals

- No prices, costs, approvals or payments anywhere on the request, the board or its panels. PO, quotation and invoice numbers are references only.
- The app sends no email: Email is a `mailto:` link the user's mail program opens.
- No new path that changes a unit status. The board calls the same receiving, reservation, delivery and signature endpoints as the existing pages.
- Unit Cost (Receive Stock) and Reference Sale Price (Create Delivery) are not changed. The panels do not show or send them (both are optional on the API).
- The request detail page, Receive Stock, Create Delivery and Create Reservation stay for non-order stock work.
- Not built now (Backlog): one supplier delivery received against several orders at once.
- No glass: glass is planned for the shell and KPI cards only (separate shell redesign); the board's cards and panels are solid.

## Columns

| Column | Request stages | Card's primary button | Panel |
|---|---|---|---|
| Waiting for PO | Requested, Waiting for PO | Ask for PO / Record PO | date sent / PO number + approved date |
| To order | PO approved | Order | supplier, order date, expected date |
| Waiting for supplier | Ordered | Receive | supplier and PO pre-filled, serials per line |
| To send to accounting | Received | Send to accounting | serial list: Copy, Print, Email; date sent |
| Waiting for invoice | Sent to accounting | Record invoice | invoice number + date |
| To deliver | Invoiced | Deliver | all reserved units, receiver, invoice #, optional signature |

**Reserve from stock** is a secondary button on any card in the first three columns whose lines still need units that are in stock. Orders filled from stock become Received through the existing sync and so land in "To send to accounting".

The column is decided by the server (`selectors.client_request_board_column`), with `days_in_stage` counted from the date the current stage was reached (request date, PO sent, PO approved, ordered, received, sent to accounting, invoiced), by the server date.

## Backend

### Model (migration)

`ClientRequest` gets `quotation_number` (100, blank), `accounting_sent_date` (date, null), `invoice_number` (100, blank), `invoice_date` (date, null) and the statuses `sent_to_accounting` ("Sent to accounting") and `invoiced` ("Invoiced"), placed between Received and Delivered. `READY_STATUSES = (received, sent_to_accounting, invoiced)`; `OPEN_STATUSES` = manual + ready. Property `ready_stage`: Invoiced when an invoice number is stored, else Sent to accounting when a sent date is stored, else Received.

### Rules

- `sync_client_request`: all delivered → Delivered; all filled → `ready_stage` (was: Received); else the manual stage. Received and Delivered stay derived only here.
- `advance_client_request`: Received → Sent to accounting (`accounting_sent_date`, required) → Invoiced (`invoice_number` and `invoice_date`, required). Dates in order: received date ≤ sent to accounting ≤ invoice date. Same one-step, named-stage rule as today.
- `step_back_client_request` (Administrator, reason): Invoiced → Sent to accounting → Received, clearing that stage's fields. Received itself still cannot be stepped back.
- `update_client_request`: quotation number always (while not cancelled); the sent date and invoice fields once reached; same date-order checks.
- `create_client_request`: takes `quotation_number`.
- History: `quotation_number`, `accounting_sent_date`, `invoice_number`, `invoice_date` are logged.
- Cancel: allowed in the new stages (not Delivered), releasing reservations as today.
- Attention "undelivered" (received more than 7 days ago, not delivered) now covers all three ready stages, so a request does not drop out of the alert by being sent to accounting.
- Search (list `q`, global search) also matches the quotation number.

### Payload additions

`quotation_number`, `accounting_sent_date`, `invoice_number`, `invoice_date`, `board_column`, `days_in_stage`, and `units`: the units held for the request in active reservations for its client (`id`, `product`, `product_name`, `serial_number`, `serial_is_generated`, `reservation`, `reservation_number`), null without the reservation view permission. The board needs them for the accounting list and the delivery.

### Pages, navigation, Command Center

- Django URL `/orders/` (name `orders`) renders the React shell; primary navigation gets **Orders** (after Operations; enabled with the client request view permission). Both `ui_config.py` and `uiRegistry.js` get the `orders` item; `statusStyles.js` and `recordStatus` get the two stages.
- Command Center: the Client Requests card links to the board ("Open Orders board"); its stage stats include the two new stages automatically. No new provider: the board is a view of client requests.
- Global search: no new group (requests are already searchable; quotation number added).

## Frontend

Files: `pages/orders/OrdersBoardPage.jsx` (page, filters, rail, columns, cards), `pages/orders/orderPanels.jsx` (panel shell, PO, order, reserve, receive, invoice), `pages/orders/orderDeliveryPanels.jsx` (accounting, deliver, new order), `pages/orders/ordersBoard.js` (columns, helpers). Each well under 60 KB.

- **Data**: `GET client-requests/?open=1`, refreshed after every panel action. Filters live in the URL: `mine=1`, `client=<id>`, `q`, `col` (the phone tab). Mine/everyone uses the server's `handled_by_me`.
- **Panels**: a solid right-hand drawer (`bg-nexus-panel`, 480px; full screen on phone) over a `bg-black/70` scrim; Escape and Close dismiss it; focus moves into it. Saving shows a toast, closes the panel and reloads the board.
- **Receive**: date (today), supplier (request's supplier), PO number (request's PO), notes; per outstanding line a quantity (pre-filled with what is still needed) and a scan/type box adding serials one by one; serials left blank become generated serials (the existing generic-unit rule, said in the panel). Posts `receiving-records/` with `request_line` per line and an idempotency key, exactly as Receive Stock's From Request does; the units are reserved for the client by `create_receiving_record` as today.
- **Reserve from stock**: per line, the quantity still needed (capped at what is available) is pre-filled; one click reserves the oldest available units (`oldestGenericUnits` order) through `client-requests/<id>/reserve/`. A link opens the request page to choose specific serials.
- **Send to accounting**: the list (client, quotation #, PO number, request number, then product and serial per unit; generic units grouped "No serial × N"), **Copy** (shared clipboard helper), **Print** (a white A4 sheet in the existing print portal; no prices), **Email** (`mailto:` with subject and the same text), then the sent date and **Mark sent to accounting**.
- **Deliver**: every active reservation of the request with its units; delivery date (today), receiver, invoice # (the request's), notes; optional signature (the shared `SignaturePad`, signer name defaulting to the receiver). Saves one delivery per reservation through `deliveries/` with `from_reservation`, then the signature on each delivery through `signatures/`. If a later one fails, the toast names what was saved.
- **New order**: request date, client, quotation #, handled by, notes, products with `AvailableCount`, and **Reserve what is in stock now** (on by default when anything is in stock). Creates the request, then reserves as above. Opened from the board's **New order** button and `/orders/?new=1` (the shell's "+ New" menu does not exist yet; the shell redesign links it there).
- **Existing pages**: the request detail page links to the board, shows the two new stages in its stage track and next-step panel, and offers Step Back for them. New request and Edit Details get Quotation # (after Client, per the field-order rule). The list shows the new stages.

## Visual direction (frontend-design, within DesignSystem.md)

Chosen: **the pipeline rail**. The six column headers are one connected rail in the Stage Track language (a thin segment bar on top, label, count, oldest age), because the board is one flow left to right, not six unrelated lists. It doubles as the KPI strip (no separate KPI cards) and, at phone width, as the tab list. Cards stay quiet and dense: request number (mono, orange link), client with markers, quotation #, a one-line item summary, handled by, and an age line ("5 days here") whose left edge turns warning at 3 days and danger at 7, always with the words, never colour alone. The card's next-step button is an outline button; the orange solid button is kept for the one Save in an open panel, so a column of cards is not a wall of orange.

Considered and dropped: a classic kanban of identical rounded cards with separate KPI tiles above (templated, and repeats the counts twice); a grouped table (that is the existing list page, and does not show the flow).

Only existing tokens (`bg-nexus-panel`, `border-nexus-line`, `text-nexus-*`, tone variables), Inter, `font-mono` only for numbers and serials, both themes.

## Permissions

The board needs the client request view permission. Each button shows only with the same flag the existing pages use: advance (`canEditClientRequest`), reserve (`canReserveForClientRequest`), receive (`canReceiveFromRequest`), deliver (`canCreateDelivery`), signature (`canAddSignature`), new order (`canCreateClientRequest`). The APIs stay authoritative.

## Tests

New stages and Step Back; dates in order; sync keeps the ready stage across release and re-reserve and becomes Delivered on delivery; cancel from the new stages; board column and days for every stage; quotation search; a panel-shaped receiving POST and delivery POST write the same records and movements as the normal pages; the board page source uses those endpoints.

## Builder's calls (check these)

1. Invoiced also stores an invoice date (pre-filled with today), so "days in this column" has a start and the dates can be checked in order.
2. If a request falls back below Received (a reservation released), its sent date and invoice number are kept; once filled again it returns straight to the stage they show.
3. Delivering before the invoice is recorded is still allowed (the normal Create Delivery always allowed it); the board only offers Deliver in "To deliver".
4. The "Delivery overdue" alert counts from the received date across Received, Sent to accounting and Invoiced.
5. Reserve from stock takes the oldest available units; choosing specific serials stays on the request page.
6. The New order button is on the board (and `?new=1`); the shell "+ New" menu is part of the shell redesign.
7. Command Center: the Client Requests card opens the board; no separate Orders card.
8. The builder check was done in this session (no separate reviewer), since nothing could be asked back.
