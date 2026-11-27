# Receiving stock for an office employee — design

Date: 2026-11-27. Backlog item: "Operations | Receive stock directly assigned to an office employee; assign from internal reservation".
The request fixed the design and waived review between steps; this spec records it, the Step 0 findings, and the calls made to fill gaps.

## Step 0 — how it works today

**a) Can Receive Stock reserve on receipt for an Internal party?** No, only for a client. `create_receiving_record` takes `reserve_for_client` / `reserve_client_name_input` and hardcodes `reserved_for_type=client`; the serializer and the Receive Stock form have only a client field. `create_reservation_record` itself already accepts client, supplier and internal parties, so only the receiving path needs widening.

**b) Which party types does a Temporary Assignment accept, and are employees stored or free text?** Internal parties only. `IssueRecord.assigned_to` is a foreign key to `InternalParty`, a stored table (kind `employee`, plus legacy `department` rows that stay selectable). A typed new name is get-or-created as an employee (`assigned_to_name_input`). `issued_to` is a name snapshot of that row.

**c) Can an assignment be created from an active reservation, like a delivery can?** No. `create_issue_record` accepts only available units, `IssueRecord` has no link to a reservation, and the reservation page offers only Create Delivery (clients) and Release.

None of the answers makes the requested design wrong. (c) means two additions the request implies: a `from_reservation` path on the assignment service, and a stored link so the two records can point at each other the way a delivery and its reservation do.

## Goal

Stock meant for a member of staff is assigned, never delivered. It can be assigned at the moment it is received, or from a reservation that was holding it for that employee.

## Non-goals

No rename of models, permissions, statuses, URLs or API paths. No new reservation or unit status. No expected return date on Receive Stock. No Destination choice on Add Unit (it never had reserve-on-receipt). No change to what counts as a pending action.

## Approaches

**Receipt to assignment**
1. *(chosen)* `create_receiving_record` takes destination arguments and calls `create_issue_record` inside its own transaction, as reserve-on-receipt already calls `create_reservation_record`. One request, atomic, normal records and movements.
2. The browser posts the receipt, then the assignment. Rejected: a failed second call leaves the stock available.
3. A new "receive and assign" endpoint. Rejected: a second way to receive, with its own permission and idempotency handling.

**Reservation to assignment**
1. *(chosen)* `create_issue_record(from_reservation=...)`, like `create_delivery_record(from_reservation=...)`: it calls `release_reservation_record`, then assigns, in one transaction, and stores the new `IssueRecord.from_reservation` link (migration 0046, one nullable column).
2. No schema change; name the assignment only in the release reason. Rejected: the records could not link to each other, unlike delivery.
3. Reserved straight to issued with a new reservation status "assigned". Rejected: the request asks for release + assign through the existing services, and a new status is a wider change.

## Behaviour

### Receive Stock: Destination

A **Destination** field sits after Supplier (convention 7: date, external party, internal references, notes):

| choice | extra fields | result | movements per unit |
|---|---|---|---|
| Keep in stock (default) | none | as today | `received` |
| Reserve for... | Reserved For Type (Client or Employee) and the matching picker | receipt + reservation, reason `Reserved on receipt RCV-...` | `received`, `reserved` |
| Assign to employee | Assigned To picker | receipt + assignment, assignment date = receiving date, no expected return, reason `Assigned on receipt RCV-...` | `received`, `issued` |

- "Reserve for..." is offered with permission to create reservations, "Assign to employee" with permission to create assignments. With neither, the field is hidden.
- Each product line keeps its checkbox ("Reserve for X" / "Assign to X"); unticked lines stay available. At least one line must be ticked.
- Only one destination per receipt. Supplier reservations are not offered here (unchanged).
- The summary panel shows Destination and Reserved For / Assigned To in the same position. The success message names the new reservation or assignment.
- Anything failing rolls back the whole receipt, including a newly typed employee. A repeated submit (same idempotency key) creates nothing new.

### Reservation: Assign

- An **active reservation for an Employee** gets an **Assign** button. A client reservation keeps Create Delivery and has no Assign; a supplier reservation has neither.
- Assign opens `/operations/issues/new/?reservation=<id>`: the employee is prefilled (editable, as the client is on delivery), the units are fixed to the whole reservation, the unit search is hidden. The user sets dates, reason and notes.
- Saving releases the reservation (`release_reason` = `Assigned to <name>`) and creates the assignment, atomically. Movements: `reservation_released`, then `issued`, both dated with the assignment date.
- The assignment date cannot be before the reservation date (it would put the history out of order).
- The reservation shows a link to the assignment and, in the UI only, the status "Assigned" (stored status stays `released`). The assignment and its printed note show "From reservation".
- Refused: a reservation that is not active, not for an employee, or a unit list that is not exactly the reservation's units.

### Wording

An assignment with **no expected return date** reads **Assigned**; one with a date is **temporary**.

- Names covering both kinds drop "Temporary": Assignments (page, search group, filter), Create Assignment, Return Assignment, "On assignment" on the Command Center, CSV column `Issued`.
- One record: while active its status reads `Assigned` (no date) or `Temporary` (date), on the list, detail page, printed note and Recent Activity.
- A unit held by an undated assignment has the status label `Assigned` instead of `Issued` (Stock Units, product page, record item tables, search, CSV). Its movement reads `Assigned`.
- "Temporary assignment is overdue" stays: only dated assignments can be overdue.
- Aggregates that count both kinds keep `Issued` (KPI cards, stock bars, group tiles, status filters). Stored values and raw status codes in the movement table are unchanged.
- Labels are worked out from the record's current expected return date, so editing the date changes them.

Departments that already exist count as employees for this wording.

## API

| endpoint | change |
|---|---|
| `POST receiving-records/` | write-only `reserve_for_internal`, `reserve_internal_name_input`, `reserve_internal_kind_input`, `assign_to`, `assign_to_name_input`, `assign_to_kind_input`; response gains `assignment: {id, issue_number, issued_to}` or null |
| `POST issues/` | optional `from_reservation`; response gains `from_reservation`, `from_reservation_number` |
| `GET reservations/` | each record gains `assignment: {id, issue_number, status}` or null |

## Permissions (convention 2: every record type touched, plus the unit change)

| action | permissions |
|---|---|
| Receive, keep in stock | add receiving, add unit (unchanged) |
| Receive + reserve (client or employee) | the above + add reservation + change unit |
| Receive + assign | the above + add assignment + change unit |
| Assign from reservation | add assignment + change reservation + change unit |

Delivering from a reservation asks only for the delivery pair; that is unchanged here.

## Other conventions

Status changes stay in the existing services (1). No new editable field, so edit history is unchanged (8). Reservation and assignment numbers are links wherever they appear (clickable-row rule). No new record type: the existing global search groups and Command Center provider already include these records; only their wording changes.

## Testing

Service and API tests for: exact movement sequences for all three paths, rollback, mixed ticked lines, generic units, one-destination rule, refusal for client / supplier / inactive reservations and partial unit lists, date rule, every permission pair, the labels. Playwright on the dev database for the two user flows.
