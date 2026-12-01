# Client Requests: design

Date: 2026-12-01. Status: approved by delegation (the owner asked for spec, plan and implementation without reviews in between). Calls the owner did not make are listed under "Builder's calls".

## Intent

A client emails asking for equipment. We get the cost, accounting raises a purchase order, it is signed on paper, money is released, we order, receive, reserve for the client and deliver. About 10 requests a month, updated by two people. BIM Nexus only knows about an item from receiving onward; everything before lives in email. Client Request tracks one request from email to delivery so anyone can see where it stands and what is stuck.

## Goals

- One record per request, `REQ-YYYY-####`, with client, request date, reference, handled by, notes and product lines.
- Stages: Requested, Waiting for PO, PO approved, Ordered, Received, Delivered, plus Cancelled. Every change and edit is logged (who, when) and shown as a timeline.
- Check available stock first and reserve from it.
- Receive one or several requests in one receiving, with the units reserved for each request's client.
- Received and Delivered set themselves from the stock records.
- List, detail, client page, global search, Command Center, permissions.

## Non-goals and anti-goals

- No prices, costs, approvals or payments on a request. The PO stays accounting's document; only its number is stored.
- No email integration.
- The request never changes a stock unit itself. Every unit change goes through the existing services and writes the same `StockMovement` rows as doing it by hand.
- No new delivery or reservation screens: delivering from a reservation works as today.
- Glass styling is not part of this; existing solid styles.

## Approaches

**How a request knows its stock records.**

1. A nullable `request_line` foreign key on `ReservationItem` and `ReceivingItem`. Linked reservations, receivings, deliveries and per-line counts are all derived from it. *Picked:* one link per unit per line, no second copy of unit state, nothing to drift.
2. A separate allocation table (line, unit, reservation item, receiving item). Same information in a fourth place that must be kept in step.
3. Foreign keys from the record headers to the request. Cannot say which line a unit fills, and one receiving fills several requests.

**How Received and Delivered are set.**

1. Derived from the links by one `sync_client_request()` function that the stock services call after they change a linked record, and stored on the request. *Picked:* filterable and countable, and it follows corrections (release, cancel) as well as progress.
2. Computed on every read. Nothing to filter on in the database, and no "who and when" for the timeline.
3. Set once and never revisited. A cancelled delivery would leave a request reading Delivered.

## Data model (migration)

`ClientRequest`: `request_number` (`REQ-YYYY-####`, year of the request date), `client` (required, protected), `request_date`, `reference` (200), `handled_by` (optional user), `notes`, `status` (`requested`, `waiting_po`, `po_approved`, `ordered`, `received`, `delivered`, `cancelled`), `po_sent_date`, `po_number` (100), `po_approved_date`, `supplier`, `order_date`, `expected_date`, `received_date`, `filled_from_stock`, `delivered_date`, `cancel_reason`, `cancelled_at`, `cancelled_by`, `created_by`, `crdate`. Custom permission `step_back_clientrequest`.

`ClientRequestLine`: `request`, `product` (protected), `quantity`, `isactive`, `crdate`. One active line per product per request.

`ReservationItem.request_line` and `ReceivingItem.request_line`: nullable, protected.

## Rules

### Line progress

For a line, counted from linked reservation items:

- **held**: the item is active, its reservation is active and for the request's client.
- **delivered**: a completed delivery made from that reservation, to the request's client, has an active line for that unit. A later client return does not undo it.
- **filled** = held + delivered. **outstanding** = quantity - filled.
- **received**: filled units whose receiving line (not cancelled) is linked to the same line. The rest of filled came from stock.

Shown per line: "1 of 2 received", "2 of 2 reserved from stock", "2 of 3 received or reserved", "2 of 2 delivered".

### Status

- Manual stages move forward one at a time. Each asks only its own fields, all required: Waiting for PO (PO sent date); PO approved (PO approved date, PO number); Ordered (order date, supplier, expected date). Dates may not go backwards (request date, sent, approved, ordered, expected).
- `sync`: every line delivered in full → Delivered; else every line filled → Received; else the last manual stage reached (read from the stage dates). Cancelled never changes.
- Received stores the date it became ready (the receiving date when a receiving completed it, else today) and "filled from stock" (no filled unit came from a linked receiving). A fully reserved request therefore skips the purchase stages. Delivered stores the latest delivery date.
- Releasing a linked reservation, or cancelling a linked delivery, moves the request back to the manual stage it had reached.
- Step back (Administrator only, reason required): Ordered → PO approved → Waiting for PO → Requested, clearing the left stage's fields. Received and Delivered follow the stock records, so they are changed by changing those records. Cancelled is final.
- Cancel (reason required; not for Delivered): marks the request cancelled, then releases every still-active reservation linked to it and still for its client through `release_reservation_record`. If any release is refused, nothing is cancelled. Delivered units are untouched.

### Reserve from stock

For any open request: pick available units per line (generic units by quantity, real serials one by one). One reservation for the request's client is created through `create_reservation_record` (reason `Client request REQ-...`), and its items are linked to the lines. Refused when a unit is not the line's product or the quantity exceeds what is outstanding.

### Receive from requests

Receive Stock gets "From request", listing requests that are PO approved or Ordered with something outstanding. Picking them prefills one line per outstanding request line, the supplier when they agree on one, and the PO number(s). Each receiving item may carry `request_line`. `create_receiving_record` then creates one reservation per request through the same reserve-on-receipt path (`create_reservation_record`), so each unit logs `received` then `reserved`. Linked lines are outside the receipt's own Destination. Refused when the request is not receivable, the product differs, the quantity exceeds what is outstanding, or the line creates no units. Over-delivery goes on an ordinary line.

### Edits

Request date, client, reference, handled by, notes, reached stage fields and lines are editable while not cancelled. Delivered requests keep their client and lines. The client cannot change while the request holds or has delivered units. A line cannot go below its filled quantity or be removed while it has filled units. Handled by offers `assignable_users()`; an existing value is kept.

## Interface

- **Operations > Client Requests** (`/operations/client-requests/`): one table grouped by stage with counts. Chips: Open (default), each stage, All. Filters in the URL: `stage`, `handled_by`, `client`, `mine`, `attention`, `q`. Clickable rows.
- **New request**: Request Date, Client, Reference, Handled By, Notes; product lines showing available stock; summary in the same order.
- **Detail**: stage progress strip, next-stage panel, details, lines (requested, available now, progress, Reserve from stock), linked reservations (with Create Delivery on active ones), receivings and deliveries, timeline, Edit / Step Back / Cancel.
- **Receive Stock**: "From request" section; summary row.
- **Client page**: that client's open requests.
- **Global search**: number, client, reference, and (as every record search matches shown party names and references) supplier and PO number.
- **Command Center**: provider with counts per open stage and Needs Attention rows: waiting for PO more than `CLIENT_REQUEST_PO_WAIT_DAYS` (3) days; ordered and past the expected date; received but not delivered for more than `CLIENT_REQUEST_UNDELIVERED_DAYS` (7) days. Each links to the list filtered to exactly those rows.

## Permissions

| Action | Permission |
|---|---|
| Read | view client request |
| Create | add client request |
| Edit, move stage | change client request |
| Step back | change + step back (Administrator only) |
| Reserve from stock | change client request, add reservation, change product unit |
| Cancel | change client request; plus change reservation and change product unit when it releases any |
| Receive from request | receiving pair, add reservation, change product unit, change client request |

No group may delete requests or lines; there are no DELETE routes; Django admin is read-only.

## Constraints

Existing conventions apply: services own every state change, atomic and locked; permission constants; record history; clickable rows; field order (date, external party, internal references, notes); UI tokens mirrored; dev database only.

## Builder's calls (check these)

1. Stage fields are all required, including expected date.
2. Received/Delivered fall back automatically when a reservation is released or a delivery cancelled.
3. Step back covers the manual stages only.
4. A delivery counts only when made from the request's reservation and to its client. Delivering a loose available unit does not count.
5. Delivered requests cannot be cancelled.
6. Search also matches supplier and PO number.

## Left to the builder

Endpoint shapes, component layout, wording of timeline entries.
