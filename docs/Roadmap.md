# Roadmap

This roadmap documents product direction, not implementation history.

## Completed / Active

- Command Center
- Inventory list
- Product Details
- Add Product
- Receive Stock using `ReceivingRecord`
- Add Unit
- Create Delivery
- Delivery records API
- Delivery Records list frontend
- Delivery Record detail frontend
- Delivery record edit/cancel correction workflow
- Receiving records backend API
- Receiving Records list frontend
- Receiving Record detail frontend
- Receiving record edit/cancel correction workflow
- StockMovement operational ledger foundation
- Reservation records workflow
- Issue and return-from-issue workflow
- Repair workflow
- Client return workflow using sold-to-available and sold-to-repair transitions
- Removal workflow (`RemovalRecord`, `RMV-YYYY-####`): permanently removes units from stock as damaged, lost, stolen, written off or other; create-only, no undo
- Client Upgrade workflow (`ClientUpgradeRecord`, `/operations/upgrades/...`): tracks which clients still need a software upgrade and which are done; it never touches stock units
- Client version tracking: updaters catalogue (`/operations/updaters/`), rollout planning, planned time and assigned user, Command Center reminders and calendar files, current version on the client page. It stays version and date tracking, not task management
- Upgrade views on the upgrades page: a This week board (overdue lane, day columns, Share week as text) and an Upgraded report for a date range (copy as text, print, CSV)
- Product edit (`/inventory/products/<id>/edit/`) and Product Groups (`/inventory/groups/`)
- Uploaded media (`/media/`) requires a login and `backend\media` is copied to the backup share on deploy
- Global search across products, groups, units, suppliers, clients and every record type, permission-gated
- Record edit history (`RecordChange`) shown on detail pages, plus the per-unit journey from `StockMovement`
- Digital signatures (append-only, stored in the database) and printable A4 notes for Receiving, Delivery, Assignment and Client Return
- Office-ready ProductUnit status vocabulary
- First office testing/deployment checklist
- Supplier and Client master data modules
- Django admin for stock and users
- Login and password setup
- Dark/light theme
- Quotation import from email (`apps.quotes`): a read-only IMAP poller on production turns accounting's quotation PDFs into Requested client requests, or keeps them on Incoming Quotations for review. The parser was built without a real quotation sample and still needs tuning on one
- React/Vite/Tailwind frontend shell
- Command Center as a module dashboard: Needs Attention list plus one summary card per module, fed by per-module dashboard providers (`apps/core/dashboard.py`)
- Inventory Stock Units view (every serial with where it is now, editable) and CSV export of products or units
- Operations page grouped by purpose with live counts and its open work
- Stock for office employees: assign on receipt or from an employee reservation; undated assignments read "Assigned"
- Client Requests (`ClientRequest`, `REQ-YYYY-####`, `/operations/client-requests/`): one request tracked from the client's email through PO, order, receiving and delivery. It reserves stock and receives through the existing workflows, stores only the PO number (no prices, approvals or payments) and has no email integration
- Orders board (`/orders/`): the daily screen for client orders, one card per open request in the column of what it waits for (PO, order, supplier, accounting, invoice, delivery), with a side panel for each step. Adds the Sent to accounting and Invoiced stages and Quotation #; invoice and quotation numbers are references only
- New look ("B Modern"): neutral black and warm off-white themes, Geist type, 16px panels, pill badges, grouped sidebar with an orange active item, sticky top bar, Ctrl K search focus, neutral Command Center tiles. Still to come in their own plans: Serial lookup, Needs-action list, search palette, progress bars and avatars on the Orders board ([spec](superpowers/specs/2026-12-19-ordering-and-ui-overhaul-design.md))
- Share messages on the Orders board: the accounting serial list, a PO draft to the supplier and a serials message to the client open as an email or WhatsApp click-to-chat draft, or copy; the user always presses Send, never prices

- Search and serial lookup (spec step 4): Serial Lookup page (`/serial-lookup/`, any unit by a full or partial serial, with its whole history from the client request through every movement), faster serial search in global search (best match first, no query per unit, results open the lookup), the Ctrl K search palette with grouped results and permission-gated actions, and the Command Center's Needs action rows (one button each)

## Current Product Focus

First internal office testing is complete and passed. BIM Nexus is moving to shared use by several office users at once; the focus is stability, backups and keeping the docs current before reports or secondary modules.

Receiving and delivery records now have operational create/list/detail workflows under `/operations/...`. Manual Add Unit remains a direct stock unit workflow under inventory.

StockMovement now records receiving, receiving cancellation, delivery, delivery cancellation, reservation, reservation release, issue, issue return, repair creation, repair resolution, client return creation, manual Add Unit, and direct product-unit status update movements going forward. The ProductUnit status set is available, reserved, issued, sold, repair, removed and inactive (`removed` is the permanent write-off status set by a Removal Record; `inactive` is only set by cancelling a receiving record or resolving a repair as deactivated). Client Return v1 moves sold units to available or repair without adding a permanent returned status.

## Near-Term Modules

- In order: the Orders board (done), the Employees page and import (done), then the shell redesign (glass on the shell and KPI cards only)
- Decide how permanently assigned items count in Pending Actions and open assignments (today they count like loans)
- Better stock history views
- Broader office stock polish around operational usability

## Future Modules

- Advanced supplier/client relationship views
- Assets
- Knowledge Base
- More reports (shipped: low stock, issued and reserved, open repairs, client history, stock on hand, movements, deliveries by client; still wanted: orders pipeline, receiving by supplier; see Frontend.md > Reports)
- Forms/Documents
- Notifications (client upgrade reminders deliberately use the Command Center and calendar files, not email)
- A dedicated audit-log browser (record history and stock movements are recorded and shown per record/unit today; there is no system-wide log page)
- Users/Roles operational UI

## Explicit Non-Goals

BIM Nexus is not:

- accounting software
- invoicing software
- payment software
- financial posting software
- public signup software
- ticketing or Tasklogger replacement software

Accounting software owns official invoices, payments, and financial posting.
