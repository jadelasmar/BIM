# Database

Local development uses SQLite:

```text
db.sqlite3
```

Django settings point to the root database file from `backend/bim/settings.py`.

## Stock Models

### Category

Groups products into a product family.

Fields:

- `name`

### Brand

Stores manufacturer or brand names.

Fields:

- `brandname` unique

### ProductModel

Stores a model under a brand.

Fields:

- `brand`
- `modelname`

Constraint:

- unique `(brand, modelname)`

### Product

Product definition. This is not a physical stock unit.

Fields:

- `descript`
- `category`
- `model`
- `sku`
- `barcode`
- `image`
- `reorder_stock_level`
- `crdate`
- `isactive`

Meta permission `merge_client` (migration `0056`).

### ClientDuplicateDismissal

A pair of clients the owner marked "Not the same", so the duplicate finder hides it. `client_a`, `client_b` (ordered, `client_a < client_b`, unique together), `dismissed_by`, `created_at`. Migration `0056`.

Rules:

- SKU is auto-generated from category, brand, and model.
- Product quantity is calculated from active `ProductUnit` rows.
- Soft delete uses `isactive`.
- Current image upload path is `products_images/`.

### Supplier

Stores companies or people stock is bought from.

Fields:

- `name` unique
- `contact_person`
- `phone` (optional; the Orders board's WhatsApp PO draft uses its digits)
- `email` (optional; the PO email draft's recipient)
- `notes`
- `crdate`
- `isactive`

### Client

Stores simple client master data for delivery and client return records.

Fields:

- `name` unique
- `client_code` ("Client ID"), optional, unique when set (case-insensitive; constraint `unique_client_code_when_set`). Migration `0052`.
- `group` optional text (the brand or company an outlet belongs to). Migration `0053`.
- (InternalParty, employees: `department` text and `tasklogger_id`, unique when set, not editable; migration `0058`.)
- `tasklogger_id` (unique when set), `tasklogger_name`: bookkeeping for the Tasklogger sync (Tasklogger's company id and the business name last seen there); not editable, not in record history. Migration `0057`. Permission `sync_clients`.
- `is_silverlight`, `is_closed`, `is_blacklisted`: markers, separate from `isactive`. A closed client is marked, never hidden or detached; its records stay visible. Migration `0052`.
- `contact_person`
- `phone`
- `email`
- `notes`
- `crdate`
- `isactive`

### ProductUnit

One physical stock item.

Fields:

- `product`
- `serial_number`
- `serial_is_generated`
- `status`
- `supplier`
- `cost`
- `selling_price`
- `purchase_date`
- `sold_date`
- `notes`
- `crdate`
- `isactive`

Statuses:

- `available`
- `reserved`
- `issued`
- `sold`
- `repair`
- `removed`
- `inactive`

`serial_is_generated` marks a **generic** unit: nobody typed or scanned a serial, so the backend made one (`apps/stock/serials.py`). Real typed/scanned serials stay `False`. Formats, built from the product's own SKU: Receive Stock `<SKU>-<6-digit batch>-<line, 2 digits>-<index, 3 digits>`, Add Unit `<SKU>-<6-digit batch>-<index, 3 digits>`. The flag is read-only in the API and is set only where the serial is generated (receiving and Add Unit, in the serializer, in the same transaction that creates the unit). Client-owned repair intake, Django admin and `seed_demo_data` take typed serials, so those units are real. When a person later replaces a generated serial with a typed one (unit edit, unit API, admin), the flag becomes `False`. Workflow pickers offer generic units by quantity; record pages show them as one line with a count. Migration `0044` marked existing units `True` only when the serial is exactly the product's own SKU plus one of the two formats (matched in Python); other generated-looking serials were reported as near-misses and left `False`.

When a unit is saved as sold, `sold_date` is filled if empty.
Reserved units are operational holds and must be released back to available before delivery.
Issued units are assigned to staff, temporarily when the assignment has an expected return date. Repair units physically exist but are not usable while under repair, testing, or decision.
Client Return moves sold units to available or repair; it does not introduce a permanent returned status.

### ReceivingRecord

Operational inbound receiving record. This is not a supplier invoice or accounting document.

Fields:

- `receiving_number`
- `supplier`
- `reference_number`
- `received_date`
- `notes`
- `status`
- `cancel_reason`
- `cancelled_at`
- `cancelled_by`
- `created_by`
- `crdate`
- `isactive`

Rules:

- Supplier is optional for direct/manual receiving.
- Reference number stores an optional supplier document/reference.
- Receiving numbers are generated as `RCV-YYYY-0001`.
- Status is `recorded` or `cancelled`.
- Cancellation is operational only and does not create accounting, invoice, payment, tax, voucher, or financial posting behavior.
- Cancelling a receiving record requires all linked product units to still be active and available.
- Successful cancellation marks the receiving record cancelled/inactive, marks related receiving items inactive, and marks linked available product units inactive.
- Supplier, reference number, received date, and `isactive` are the header fields expected to support future supplier, document/reference, date-range, and active/cancelled receiving reports.
- Clean deployments use `ReceivingRecord` and `ReceivingItem` from the start for all receiving history.

### ReceivingItem

Line item for a receiving record.

Fields:

- `receiving`
- `product`
- `product_unit`
- `quantity`
- `serial_number`
- `cost`
- `notes`
- `crdate`
- `isactive`

Rules:

- `quantity` supports non-serialized receiving.
- Serialized receiving creates one item per serial number and links each item to a `ProductUnit`. A line may mix typed serials with `auto_serial_count` units whose serials are generated (flagged `serial_is_generated`).
- `cost` is operational/reference cost only; it does not create accounting, invoice, tax, payment, or voucher behavior.
- Product, serial number, product-unit link, and line `isactive` support future item receiving reports and serial traceability.
- Correction workflows may update line cost and notes. Product, product-unit link, quantity, and serial number are not directly editable after creation.

### DeliveryRecord

Outbound delivery record.

Fields:

- `delivery_number`
- `client`
- `customer_name`
- `receiver_name`
- `delivery_date`
- `notes`
- `status`
- `cancel_reason`
- `cancelled_at`
- `cancelled_by`
- `created_by`
- `crdate`
- `isactive`

Rules:

- Delivery numbers are generated as `DLV-YYYY-0001`.
- Current default status is completed.
- Creating a delivery is operational only; it marks selected active available product units sold and sets their sold date to the delivery date.
- Cancellation is operational only and does not create accounting, invoice, payment, tax, voucher, or financial posting behavior.
- Cancelling a delivery record requires all linked product units to still be active, sold, and linked to this delivery.
- Successful cancellation marks the delivery record cancelled, stores cancellation audit fields, marks related delivery items inactive, and returns linked product units to available stock.
- Client, receiver name, delivery date, notes, and `isactive` are the header fields expected to support future client, receiver, date-range, and active/cancelled delivery reports. The compatibility field remains `customer_name` in the database for now.
- Delivery records do not create accounting, invoice, payment, tax, voucher, or financial posting behavior.

### DeliveryItem

Connects delivered stock units to a delivery record.

Fields:

- `delivery`
- `product_unit`
- `product`
- `notes`
- `crdate`
- `isactive`

Rules:

- `product_unit` is one-to-one to prevent one physical unit from being delivered more than once.
- Item lines preserve the delivered product and product-unit serial relationship for delivery detail views and future stock history.
- Correction workflows may update line notes. Product, product-unit link, delivered units, and serial number are not directly editable after creation.

### ReservationRecord

Operational hold record for available stock units. This is not a financial commitment, invoice, payment, or ERP reservation.

Fields:

- `reservation_number`
- `reserved_for`
- `reason`
- `expected_release_date`
- `notes`
- `status`
- `reserved_by`
- `reserved_at`
- `release_reason`
- `released_by`
- `released_at`
- `crdate`
- `isactive`

Rules:

- Reservation numbers are generated as `RSV-YYYY-0001`.
- Status is `active`, `released`, or `cancelled`.
- Creating a reservation requires active available product units.
- Creating a reservation marks linked product units reserved.
- Releasing or cancelling a reservation requires linked units to still be active, reserved, and linked to active items on that reservation.
- Successful release or cancellation marks reservation items inactive and returns linked product units to available stock.
- Reserved units cannot be delivered directly by Create Delivery; they must be released first.

### ReservationItem

Connects reserved stock units to a reservation record.

Fields:

- `reservation`
- `product_unit`
- `product`
- `notes`
- `crdate`
- `isactive`

Rules:

- Item lines preserve the reserved product and product-unit serial relationship for reservation detail views and movement history.
- Product, product-unit link, and serial number are not directly editable after creation.

### IssueRecord

Operational assignment of stock to an employee, temporary when it has an expected return date. This is not a sale, invoice, payment, or ERP posting.

Fields:

- `issue_number`
- `issued_to`
- `department`
- `branch_or_site`
- `reason`
- `issue_date`
- `expected_return_date`
- `returned_date`
- `notes`
- `status`
- `issued_by`
- `returned_by`
- `return_reason`
- `returned_at`
- `from_reservation` (nullable; the employee reservation it was assigned from, migration `0046`)
- `crdate`
- `isactive`

Rules:

- Issue numbers are generated as `ISS-YYYY-0001`.
- Status is `active`, `returned`, or `cancelled`.
- Creating an issue requires active available product units.
- Creating an issue marks linked product units issued.
- Returning an issue requires linked units to still be active, issued, and linked to active items on that issue.
- Successful return marks issue items inactive and returns linked product units to available stock.
- Issued units cannot be delivered directly by Create Delivery; they must be returned first.

### IssueItem

Connects issued stock units to an issue record.

Fields:

- `issue`
- `product_unit`
- `product`
- `notes`
- `crdate`
- `isactive`

Rules:

- Item lines preserve the issued product and product-unit serial relationship for issue detail views and movement history.
- Product, product-unit link, and serial number are not directly editable after creation.

### RepairRecord

Operational repair/testing record for stock units that physically exist but are not usable. This is not a financial, invoice, payment, or ERP posting.

Fields:

- `repair_number`
- `repair_reason`
- `reported_by_name`
- `repair_location`
- `technician`
- `repair_date`
- `expected_resolution_date`
- `resolved_date`
- `resolution`
- `resolution_notes`
- `notes`
- `status`
- `sent_by`
- `resolved_by`
- `resolved_at`
- `crdate`
- `isactive`

Rules:

- Repair numbers are generated as `RPR-YYYY-0001`.
- Status is `active`, `resolved`, or `cancelled`.
- Creating a repair requires active available product units.
- Creating a repair marks linked product units repair.
- Resolving a repair requires linked units to still be active, repair, and linked to active items on that repair.
- Resolution supports only repair to available or repair to inactive in v1.
- Inactive resolution marks linked product units inactive.
- Reserved units must be released/cancelled first, issued units must be returned first, and sold units require Client Return before repair.

### RepairItem

Connects repair stock units to a repair record.

Fields:

- `repair`
- `product_unit`
- `product`
- `notes`
- `resolution_notes`
- `crdate`
- `isactive`

Rules:

- Item lines preserve the repaired product and product-unit serial relationship for repair detail views and movement history.
- Product, product-unit link, and serial number are not directly editable after creation.

### ClientReturnRecord

Operational return record for sold units that came back from a client. This is not delivery cancellation and not a refund, credit note, invoice, payment, tax, voucher, or financial posting.

Fields:

- `return_number`
- `delivery`
- `client`
- `customer_name`
- `received_from`
- `return_date`
- `reason`
- `resolution`
- `notes`
- `received_by`
- `crdate`
- `isactive`

Rules:

- Return numbers are generated as `RET-YYYY-0001`.
- Resolution is `available` or `repair`.
- Creating a client return requires active sold product units linked to active items on completed delivery records.
- Creating a client return moves linked product units from sold to available or repair and clears `sold_date`.
- The original delivery record remains completed; delivery cancellation remains a separate correction workflow.
- A unit cannot be returned twice while an active client return item already exists for that unit.

### ClientReturnItem

Connects returned stock units to a client return record and the original delivery item.

Fields:

- `client_return`
- `delivery_item`
- `product_unit`
- `product`
- `notes`
- `crdate`
- `isactive`

Rules:

- Item lines preserve the original delivery item, returned product, and product-unit serial relationship for traceability.
- Product, product-unit link, delivery-item link, and serial number are not directly editable after creation.

### Updater

Catalogue of software updaters a client can be upgraded to. Migration `0047`.

Fields:

- `number` (unique, max 50, e.g. "741")
- `release_date` (optional)
- `notes`
- `isactive`
- `created_by`
- `crdate`

Rules:

- The number is trimmed and may not repeat another one ignoring case (checked in Python; the database constraint alone is case-sensitive on SQLite).
- Never deleted; retire one with `isactive`.

### ClientUpgradeRecord

Where a client stands on an updater. Not a stock workflow: no items, no unit changes, no movements.

Fields:

- `upgrade_number`
- `client`, `client_name` (name snapshot)
- `upgrade_date` (planned while open, done once upgraded)
- `upgrade_time` (optional planned time, migration `0050`)
- `assigned_to` (optional user, migration `0050`)
- `updater` (nullable link to `Updater`, protected)
- `notes`
- `status`
- `cancel_reason`, `cancelled_at`, `cancelled_by`
- `created_by`
- `crdate`
- `isactive`

Rules:

- Numbers are generated as `UPG-YYYY-0001`.
- Status is `needs_upgrade`, `upgraded` or `cancelled`. Upgraded needs a date and an updater.
- A planned time needs a date; it is empty once upgraded.
- A client's current version is the updater of its latest Upgraded record.
- Migrations `0047`-`0049` replaced the free-text `updater` column. `0048` created one `Updater` per distinct trimmed value (matched exactly, in Python), linked the records, left blank ones unlinked, and printed the mapping and any look-alike values (for example "741" and "v741"), which it never merges. To merge by hand, move each record to the right updater and deactivate the other. Reversing copies the number back into the text column.

### ClientRequest

One client request, from the email to delivery. Migration `0051`. It holds no prices, costs, approvals or payments, and never changes a stock unit.

Fields:

- `request_number`
- `client` (required, protected)
- `request_date`, `reference` (free text, e.g. the email subject), `quotation_number` (our quotation's number, a reference), `handled_by` (optional user; no longer shown or set by the UI, kept so old data survives), `notes`
- `status`
- `po_sent_date`, `po_approved_date`, `po_number` (accounting's purchase order, stored as a reference)
- `order_date`, `supplier` (protected; the summary of the lines' suppliers, see ClientRequestLine), `expected_date`
- `received_date`, `filled_from_stock`, `delivered_date` (set by `services.sync_client_request()`, never by hand)
- `accounting_sent_date`, `invoice_number`, `invoice_date` (migration `0054`; references only, no amounts)
- `cancel_reason`, `cancelled_at`, `cancelled_by`
- `created_by`, `crdate`

Rules:

- Numbers are generated as `REQ-YYYY-0001`, by the year of the request date.
- Status is `requested`, `waiting_po`, `po_approved`, `ordered`, `received`, `sent_to_accounting`, `invoiced`, `delivered` or `cancelled`. The first four, and Sent to accounting and Invoiced, are moved by hand one at a time; each stage's fields are required and dates cannot go backwards. `READY_STATUSES` are Received, Sent to accounting and Invoiced.
- `received`: every line is reserved for the client or delivered. `delivered`: every line is delivered. Otherwise the request is at the furthest stage whose date is filled.
- Never deleted. History is in `RecordChange` with record type `client_request`.
- Custom permission `step_back_clientrequest` (Administrator only).

### ClientRequestLine

Fields: `request`, `product` (protected), `quantity`, `supplier` (optional, set null on delete; migration `0055`), `isactive`, `crdate`.

Rules:

- `supplier` is who this line is bought from, chosen when the request is ordered, so one request can be bought from several suppliers (POS from one, a printer from another). `ClientRequest.supplier` stays as the summary: the supplier every supplied line shares, else empty. A line already filled from stock needs none. Migration `0055` copied the request-level supplier onto the lines of existing requests; a request whose lines have none still reads as bought from its own supplier (`selectors.client_request_stock`, `services._effective_line_suppliers`). No prices are stored.

- One active line per product per request. Removing a line deactivates it.
- `ReservationItem.request_line` and `ReceivingItem.request_line` (nullable, protected) are the only links between a request and stock records. Reservations, receivings, deliveries and per-line progress are derived from them.

### IncomingQuotation (`apps.quotes`, app label `bim_quotes`)

Migration `bim_quotes.0003` adds `kind` (`quotation`, `invoice`, empty when unreadable) and the status `no_hardware`; `quote_number` is the short Number. `ClientRequest.quotation_number` is labelled **Number** (`bim_stock.0059`).

One quotation PDF read from accounting's email by `import_quotations`. Migration `bim_quotes.0001_incoming_quotation` (depends on `bim_stock.0054`). It holds **no prices and no PDF**: only what was read from the text.

Fields:

- `message_id`, `attachment_name` (unique together), `sender`, `subject`, `received_at`
- `quote_number`, `client_name`, `client_phone`, `client_email` (as read), `client` (the one matched client, set null)
- `lines` (JSON `[{description, quantity, code?, product}]`, `product` the matched product id or null), `skipped_lines` (software and services lines left out)
- `problem` (why it was not imported automatically)
- `status` (`pending`, `approved` = request created, `dismissed`), `client_request` (protected), `reviewed_by` (empty when created automatically), `reviewed_at`, `dismiss_reason`, `created_at`

Rules: never deleted (a row is what stops the same email or quote number being imported again); changed only by `apps/quotes/services.py`.

### QuotationAlias (`apps.quotes`)

Migration `bim_quotes.0002_quotation_alias`. Wording the reviewer matched by hand: `kind` (`client` or `product`), `text` (normalized lower-case words; unique with `kind`), `client` or `product` (cascade), `created_at`, `created_by` (set null). Written by `create_request_from_quotation`, read by `matching.py`. Configuration: no history, search or dashboard entry; no role holds permissions on it.

### StockMovement

Durable operational movement ledger for physical product units.

Fields:

- `product_unit`
- `product`
- `movement_type`
- `from_status`
- `to_status`
- `reason`
- `notes`
- `performed_by`
- `movement_date`
- `receiving_record`
- `delivery_record`
- `reservation_record`
- `issue_record`
- `repair_record`
- `client_return_record`
- `reference`
- `crdate`
- `isactive`

Movement types:

- `received`
- `receiving_cancelled`
- `delivered`
- `delivery_cancelled`
- `manual_add`
- `manual_update`
- `reserved`
- `reservation_released`
- `issued`
- `issue_returned`
- `sent_to_repair`
- `repair_resolved`
- `repair_deactivated`
- `client_returned_available`
- `client_returned_repair`

Rules:

- Movement rows are operational audit records, not accounting or financial postings.
- Movement rows are written by stock services and allowed product-unit maintenance APIs.
- Receiving creation writes `received` rows for serialized linked product units.
- Receiving cancellation writes `receiving_cancelled` rows when linked product units move to inactive.
- Delivery creation writes `delivered` rows when selected product units move from available to sold.
- Delivery cancellation writes `delivery_cancelled` rows when linked product units return from sold to available.
- Reservation creation writes `reserved` rows when selected product units move from available to reserved.
- Reservation release or cancellation writes `reservation_released` rows when linked product units return from reserved to available.
- Issue creation writes `issued` rows when selected product units move from available to issued.
- Issue return writes `issue_returned` rows when linked product units return from issued to available.
- Repair creation writes `sent_to_repair` rows when selected product units move from available to repair.
- Repair resolution writes `repair_resolved` rows when linked product units move from repair to available.
- Repair deactivation writes `repair_deactivated` rows when linked product units move from repair to inactive.
- Client Return writes `client_returned_available` rows when sold units move to available.
- Client Return writes `client_returned_repair` rows when sold units move to repair.
- Manual Add Unit writes `manual_add` rows.
- Direct product-unit status updates write `manual_update` rows when the status changes.
- Clean deployments record movements going forward; old local development data is not backfilled automatically.

## Migration Strategy

- Preserve existing migrations.
- Do not rename app labels.
- Avoid unnecessary migrations.
- Keep `bim_stock` and `bim_accounts` labels for compatibility.
- Add new models only when the workflow needs durable data.

### RecordSignature

Append-only drawn signature on an operational record (Receiving, Delivery, Issue, Client Return). Keyed by type and id, not a foreign key, like `RecordChange`.

Fields:

- `record_type`, `record_id`, `record_number` (copied at signing time)
- `signer_name`, `role_label` (both optional)
- `image` (BinaryField, validated PNG, at most 204800 bytes)
- `signed_at`
- `captured_by`

Rules:

- Never edited or deleted by the app; the admin is read-only.
- Stored in the database (not `media/`) so a backup or rollback carries signatures with the records.
- Index on `(record_type, record_id)`. Migration `0045`.

## Future Data Expansion

Likely future models:

- attachments/documents
- assets
- audit logs

## Latest amounts on Product (0061)

`Product.last_cost` and `last_sale_price` hold the newest non-zero cost (stock units) and sale price (delivery lines), so they change when stock is received or delivered; correctable on the product. Client requests still store no amounts.

## One-time number cleanup (0060)

Migration `0060_clear_old_record_numbers` blanked the invoice, quotation and PO numbers on the deliveries, receiving records and client requests that existed when it ran; each old value is in that record's history (`RecordChange`, no user).
