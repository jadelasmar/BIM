# Client version and upgrade tracking — design

Date: 2026-11-30. Backlog item: "Operations | Client upgrades: updaters catalogue, rollout planning, schedule, calendar reminders, grouped UI".
The request fixed the features and waived review between steps; this spec records it, how things work today, and the calls made to fill gaps.

## Today

`ClientUpgradeRecord` (`UPG-YYYY-####`, statuses `needs_upgrade` / `upgraded` / `cancelled`) holds a client, an optional date (planned, or done once upgraded), a free-text `updater` and notes. It has no items and writes no `StockMovement`. Its services are create / update (logged in `RecordChange`) / cancel. The list page filters in the browser; the Command Center shows "Need an upgrade" and an overdue row.

## Goal

Know which client is on which version, plan who gets upgraded when, and be reminded without email.

## Non-goals

Not task management: no comments, priorities, chat or generic tasks (Tasklogger owns those; ticketing is a project non-goal). No email or push notifications. No new upgrade statuses, no change to `UPG-YYYY-####` numbering. No stock units are touched. No delete for updaters or upgrade records.

## Approaches

**Moving the free text to a catalogue**
1. *(chosen)* Three migrations: add `Updater` and a temporary nullable link; copy data in Python; drop the old column and rename the link to `updater`. Each step is reversible and testable, and no migration mixes schema and data.
2. One migration doing all of it. Rejected: schema and data in one transaction is fragile outside SQLite and cannot be tested at the half-way point.
3. Keep the text column beside a new link. Rejected: two sources of truth.

**Overdue / Today / This week / Later**
1. *(chosen)* The server computes `due_group` for each record from its own date (Asia/Beirut). The list, the updater page and the Command Center use that one rule.
2. The browser computes it from its own clock. Rejected: counts could disagree with the Command Center.

**Rollout**
1. *(chosen)* Its own page under the updater and one atomic service call that returns created and skipped.
2. A panel inside the updater page. Rejected: client search, multi-select and per-client dates need a full page.
3. The browser creating records one by one. Rejected: not atomic.

## Design

### Updater

`Updater`: `number` (unique, max 50, e.g. "741"), `release_date` (optional), `notes`, `isactive` (default true), `created_by`, `crdate`.

- A number is trimmed and may not repeat another one ignoring case (compared in Python, in `Updater.clean()`, so the app and the admin both enforce it).
- Only active updaters can be newly chosen or rolled out. A record that already points at an inactive one keeps it and stays editable.
- Edits go through `update_updater` and are logged (`UPDATER_HISTORY_FIELDS`: release date, number, active, notes).

Pages: `/operations/updaters/` (search, clickable rows, counts of overdue / planned / upgraded records), `/operations/updaters/new/`, `/operations/updaters/<id>/`, `/operations/updaters/<id>/rollout/`. Form order: Release Date, Updater Number, Active (edit only), Notes.

The updater page lists every upgrade record for the updater grouped **Overdue / Planned / Upgraded / Cancelled** with counts. Planned includes today, later and undated records.

### Migration of the old text

`0047` schema, `0048` data, `0049` swap. `0048`: trim each value; create one `Updater` per distinct trimmed value (exact, case-sensitive); link each record; blank values stay unlinked. It prints the mapping, the unlinked records, and **look-alike groups**: values that differ only by case, spaces, punctuation, a leading "v" / "ver" / "version" / "updater" / "upd" / "u" / "no", or leading zeros. Look-alikes are never merged. All matching is in Python. Reverse copies the number back into the text column.

To merge look-alikes by hand: open each record of the wrong updater, pick the right one, then deactivate the wrong updater.

### Rollout

`plan_client_upgrade_rollout(updater, entries, created_by)`, atomic. Each entry is a client and an optional planned date. A client who already has a `needs_upgrade` or `upgraded` record for that updater is skipped and returned with the existing record number; cancelled records do not count. A client listed twice, an inactive client, an inactive updater or an empty list refuses the whole call.

The page: date mode (one date for all, default; or a date per client), client search, checkboxes, "Select all not yet on this updater", a badge on clients who already have it (selectable; they are skipped and reported), a summary, and a result listing created and skipped records.

### Scheduling

`ClientUpgradeRecord` gains `upgrade_time` (optional) and `assigned_to` (optional user). Both are in `CLIENT_UPGRADE_HISTORY_FIELDS`.

- A time needs a date. Clearing the date clears the time.
- The time is a plan: it is cleared when the record becomes Upgraded.
- Only an active user can be newly assigned; an unchanged assignee who was later deactivated is accepted.
- Form, edit panel, summary and detail order: Date, Planned Time, Client, Status, Updater, Assigned To, Notes (convention 7). Planned Time is hidden for Upgraded.
- The updater becomes a pick list of active updaters; it cannot be typed or created from the upgrade form.

### Due groups

For a `needs_upgrade` record: **overdue** date before today; **today**; **week** after today through Sunday of the current week (Monday–Sunday); **later** after that, or no date. Otherwise `upgraded` or `cancelled`.

### Reminders

- Command Center (Clients card provider): Needs Attention rows for overdue (unchanged), **due today** and **due later this week**, linking to `?filter=overdue|today|week`. Stats add **Updaters** and **My upgrades** (open records assigned to the viewer, linking to `?mine=1&filter=needs_upgrade`).
- **Add to calendar** on every open upgrade that has a planned date (upgrade list, upgrade detail, updater page, client page): `GET /api/stock/client-upgrades/<id>/calendar/` returns an `.ics` built with the standard library: client, updater, date and time, link back to the record, display alarms 1 day and 1 hour before. A timed event is written in UTC and lasts one hour; without a time it is an all-day event (so the alarms fire relative to midnight). Needs the upgrade view permission. Not open or no date: 400.

### Lists and pages

- Upgrade list: grouped **Overdue / Today / This week / Later / Upgraded** with counts (Cancelled stays behind its own filter). Existing KPI cards and chips stay; Today, This week and Later chips and a **My upgrades** toggle are added. `q`, `filter`, `client`, `updater` and `mine` are kept in the URL. Chip counts follow the client, updater and My upgrades choices. Rows use `ClickableRow`.
- Client page: **Current version** (updater of the latest Upgraded record by upgrade date, then newest record) and the full upgrade history, shown with the upgrade view permission. Data from `GET /api/stock/clients/<id>/upgrades/`.
- Global search: an **Updaters** group (number, notes), inactive ones included and marked, so old versions can be found.
- Operations page: an **Add Updater** card in the Clients group; the upgrade list and updater list link to each other.

### Permissions

`VIEW_UPDATER`, `ADD_UPDATER`, `CHANGE_UPDATER`. Viewer reads, IT Support creates and edits, Administrator gets the same: no group gets `delete_updater` or `delete_clientupgraderecord`, there are no DELETE routes, and the admin refuses deletion of both.

| Action | Needs |
|---|---|
| Updater list, detail, history | view updater |
| Create / edit updater | add / change updater |
| Rollout candidates | add upgrade, view updater, view client |
| Rollout save | add upgrade, view updater |
| Calendar file | view upgrade |
| Assignable users list (id and name only) | add or change upgrade |
| Client upgrade history | view client, view upgrade |

No unit is touched, so none of these pair with `CHANGE_PRODUCT_UNIT`.

## Left unchanged

The single "Add Client Upgrade" form can still record a second upgrade of the same client to the same updater; only the rollout skips them.
