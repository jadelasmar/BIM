# Receiving Stock For An Employee Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let received stock be assigned to an office employee at receipt or from an employee reservation, and word undated assignments as "Assigned".

**Architecture:** Both new paths are arguments to existing services (`create_receiving_record`, `create_issue_record`) that call the existing reservation and assignment services inside one transaction. One nullable FK, `IssueRecord.from_reservation`, links the two records. Labels are derived from the assignment's expected return date by two model properties.

**Tech Stack:** Django 6 / DRF, SQLite, React 19 + Vite, Tailwind 3.4.

**Spec:** `docs/superpowers/specs/2026-11-27-receive-for-employee-design.md`

## Global Constraints

- Never set `ProductUnit.status` outside `services.py`; no new status values; no model, permission or URL renames.
- Permission checks use `stock/constants.py` constants, per the spec's permission table.
- Errors, verbatim: `Choose only one destination for the received stock.` / `Tick at least one received line to reserve it for the client.` / `Tick at least one received line to reserve it for the employee.` / `Tick at least one received line to assign it to the employee.` / `Only active reservations can be assigned.` / `Only reservations for an employee can be assigned. Client reservations are delivered.` / `An assignment from a reservation must include all of that reservation's units.` / `Assignment date cannot be before the reservation date.`
- Field order: date, external party, internal references, notes; form and summary match.
- `AppRouter.jsx` stays one file; `tests.py` slices it by function name.
- Dev database only. Commit per task; push after the last; never deploy.

## Review Focus

- Assignment fails during a receipt (employee name over 150 characters): nothing is saved, no receipt, unit or employee.
- Receive-and-assign submitted twice with one idempotency key: one receipt, one assignment.
- Assign pressed on a reservation that was already released or assigned: refused, no second movement.
- Assignment date earlier than the reservation: refused.
- Generic (no-serial) units assigned on receipt: still flagged generated, shown as "No serial".

---

### Task 1: Assign from a reservation (service, model, API)

**Files:** Modify `backend/apps/stock/models.py` (`IssueRecord`), `services.py`, `serializers.py`, `api_views.py`; Create `migrations/0046_*.py`; Test `tests.py` (`AssignFromReservationTests`).

**Interfaces:**
- Produces: `IssueRecord.from_reservation` (FK `ReservationRecord`, SET_NULL, blank, null, `related_name="issues"`); `release_reservation_record(..., released_date=None)` dates the movements; `create_issue_record(..., from_reservation=None)`; API fields from the spec table.

- [ ] Write failing tests:
  - `test_assigning_a_reservation_releases_then_assigns`: movements for the unit, oldest first, are exactly `["reserved", "reservation_released", "issued"]`; reservation `released`, `release_reason == "Assigned to Rami"`, items inactive; issue `from_reservation`, `assigned_to` defaults to the reservation's employee; unit `issued`; both new movements carry the assignment date.
  - `test_client_supplier_and_closed_reservations_are_refused`, `test_partial_unit_list_is_refused`, `test_date_before_reservation_is_refused`, `test_second_assign_is_refused`: the verbatim error, and movement count unchanged.
  - `test_failed_assignment_leaves_the_reservation_active` (expected return before the assignment date).
  - `test_api_needs_assignment_and_reservation_permissions`: POST `/api/stock/issues/` with `from_reservation` returns 403 when any one of `add_issuerecord`, `change_reservationrecord`, `change_productunit` is missing, 201 with all three; reservation GET shows `assignment.issue_number`; issue GET shows `from_reservation_number`.
- [ ] Run `python manage.py test apps.stock.tests.AssignFromReservationTests`; expect failures.
- [ ] Implement; `python manage.py makemigrations bim_stock` then `python manage.py migrate`. Prefetch `issues` beside `deliveries`; `select_related("from_reservation")` on issue querysets; add the field to the admin as read-only.
- [ ] Tests pass. Commit.

### Task 2: Destinations on receipt

**Files:** Modify `services.py` (`create_receiving_record`), `serializers.py` (`ReceivingRecordSerializer`), `api_views.py` (`perform_create`); Test `tests.py` (`ReceivingDestinationTests`).

**Interfaces:**
- Consumes: `create_issue_record`, `create_reservation_record`.
- Produces: `create_receiving_record(..., reserve_for_internal=None, reserve_internal_name_input="", reserve_internal_kind_input="", assign_to=None, assign_to_name_input="", assign_to_kind_input="")`, setting `receiving.created_reservation` and `receiving.created_assignment`; serializer field `assignment`.

- [ ] Write failing tests:
  - `test_receive_and_assign_writes_received_then_issued`: per unit `["received", "issued"]`; one assignment dated `received_date`, no expected return, reason `Assigned on receipt <RCV>`; unticked line stays `available` with `["received"]`.
  - `test_receive_and_reserve_for_employee_writes_received_then_reserved`.
  - `test_two_destinations_are_refused`, `test_no_ticked_line_is_refused`, `test_failed_assignment_saves_nothing` (151-character name: no receipt, unit, or employee), `test_repeated_submit_assigns_once`.
  - `test_api_assigns_generic_units_and_returns_the_assignment` (`auto_serial_count`; units `serial_is_generated`).
  - `test_api_permission_pairs`: destination assign needs `add_issuerecord` and `change_productunit`; reserve for employee needs `add_reservationrecord` and `change_productunit`; each missing one gives 403 and no receipt; keep-in-stock needs neither.
- [ ] Run, expect failures; implement; pass. Commit.

### Task 3: "Assigned" labels and neutral names (backend)

**Files:** Modify `models.py`, `serializers.py`, `selectors.py`, `dashboard.py`, `api_views.py`, `apps/core/views.py`, `apps/core/ui_config.py`, `management/commands/seed_demo_data.py`; Test `tests.py` (`AssignedWordingTests`, existing label assertions).

**Interfaces:**
- Produces: `ProductUnit.status_label -> str`; `StockMovement.type_label -> str`; action label `Create Assignment`; Recent Activity type `Assignment` with status `Assigned` or `Temporary`; search group label `Assignments` (key unchanged).

- [ ] Write failing tests: undated assignment gives unit `status_label == "Assigned"` in `product-units/` and in the assignment's item lines, movement label `Assigned` (API and unit journey), search subtitle ends `Assigned`; dated gives `Issued` / `Issued`; Recent Activity statuses; dashboard stat label `On assignment`, overdue label unchanged; the unit list's query count does not grow with the number of assigned units.
- [ ] Update the existing assertions that expect "Temporary Assignment" wording.
- [ ] Run, expect failures; implement (prefetch `issue_items__issue` on the unit list and issue querysets); pass. Commit.

### Task 4: Receive Stock Destination (frontend)

**Files:** Modify `frontend/src/routes/AppRouter.jsx` (`StockEntryPage`, `ReservedForPicker`).

**Interfaces:** Consumes Task 2 fields. `ReservedForPicker` gains `typeOptions` (default `RESERVED_FOR_TYPE_OPTIONS`).

- [ ] Destination select and pickers via `usePartyLookups` (replaces the local client list), line checkbox, validation, payload via `reservedForPayload` / `internalPartyPayload`, summary rows, toast.
- [ ] `npm run build`. Commit.

### Task 5: Assign from a reservation, and wording (frontend)

**Files:** Modify `AppRouter.jsx`, `components/print/noteTypes.js`, `tests.py` source assertions.

- [ ] Reservation detail: **Assign** button (needs `canCreateIssue` and `canReleaseReservation`), type-aware description and release text, Assignment row with link, `reservationStatusLabel` shows `Assigned`.
- [ ] `CreateIssuePage`: `?reservation=` mode mirroring `CreateDeliveryPage`; `SelectedUnitsTable` hides Remove when `onRemove` is absent.
- [ ] Assignment detail and print note: From Reservation row. `issueStatusLabel`: active without date `Assigned`, with date `Temporary`; used by the print note too.
- [ ] Neutral wording per the spec; `genericGroupKey` includes the status label.
- [ ] `npm run build`; targeted source tests pass. Commit.

### Task 6: Docs and verification

- [ ] `docs/Backend.md`, `Frontend.md`, `Database.md`, `CodeMap.md`, `Roadmap.md`, `Backlog.md` (item and a Decisions line dated 2026-11-27).
- [ ] `npm run build`, `python manage.py collectstatic --noinput`, `python manage.py check`, `makemigrations --check --dry-run`, `python manage.py test`, `git diff --check`: all clean.
- [ ] Playwright on `http://127.0.0.1:8001/`: receive 2 units assigned to an employee (Stock Units "With <name>", "Assigned" on the product page, movements Received then Assigned); reserve one unit for an employee, then Assign it; both themes.
- [ ] Review the whole diff. Commit and push.
