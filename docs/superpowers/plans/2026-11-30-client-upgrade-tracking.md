# Client Version And Upgrade Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Updaters catalogue, rollout planning, schedule, calendar reminders and grouped views for client upgrades.

**Architecture:** A new `Updater` model replaces the free-text updater; all writes stay in `services.py`; due grouping is one server rule in `selectors.py` used by the API, the dashboard provider and the pages; the `.ics` file is built by a small standard-library module.

**Tech Stack:** Django 6, DRF, SQLite, React 19, Tailwind 3.4. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-client-upgrade-tracking-design.md`

## Global Constraints

- Client version and upgrade tracking only: no comments, priorities, chat or generic tasks.
- Statuses `needs_upgrade` / `upgraded` / `cancelled` and `UPG-YYYY-####` numbering unchanged.
- No `ProductUnit` is touched; no `StockMovement`.
- All matching in Python (SQL Anywhere friendly). No database-specific SQL.
- Permission strings only from `stock/constants.py`; Viewer reads, IT Support creates and edits, nobody deletes.
- Form order (convention 7): Date, Planned Time, Client, Status, Updater, Assigned To, Notes. Updater form: Release Date, Updater Number, Active, Notes.
- Every list row uses `ClickableRow`; theme tokens only; UI tokens mirrored in `ui_config.py` and `uiRegistry.js`.
- Dev database only. Commit per task on `main`; push at the end; never deploy.

## Review Focus

1. Old updater text with non-ASCII characters: the migration report must not crash a Windows console (Task 1).
2. Editing a record whose updater or assignee has since been deactivated: it saves (Tasks 2, 3).
3. Client names with commas, semicolons, line breaks or long non-Latin text in the `.ics`: escaped, folded at 75 bytes, no split characters (Task 5).
4. Sunday: "This week" is empty and today's rows stay under Today (Task 5).
5. A client whose only record for an updater is cancelled: rollout creates a new one (Task 4).

---

### Task 1: Updater model and data migration

**Files:** Modify `backend/apps/stock/models.py`; create `migrations/0047_updater.py`, `0048_link_upgrade_updaters.py`, `0049_replace_updater_text.py`; test in `tests.py`.

**Interfaces — Produces:** `Updater(number, release_date, notes, isactive, created_by, crdate)`, `Updater.clean()`; `ClientUpgradeRecord.updater` = nullable `ForeignKey(Updater, PROTECT, related_name="upgrade_records")`. In `0048`: `lookalike_key(value) -> str`, `plan_updater_mapping(rows: list[(pk, number, text)]) -> {"numbers": {trimmed: [rows]}, "blank": [numbers], "lookalikes": [[trimmed, ...]]}`.

- [ ] Write `UpdaterMigrationTests(TransactionTestCase)`: migrate to `0046`, create records with `" 741 "`, `"741"`, `"v741"`, `""`, `"7४1"`; migrate to `0049`; assert updaters are exactly the distinct trimmed values, `" 741 "` and `"741"` share one, `"v741"` is separate, blank is unlinked; reverse to `0046` restores trimmed text. `lookalike_key` equal for `"741"`, `"v741"`, `"V 741"`, `"ver.741"`, `"Updater 741"`, `"0741"`, `"#741"`; different for `"742"`, `"740"`.
- [ ] Run `python manage.py test apps.stock.tests.UpdaterMigrationTests`; expect failure.
- [ ] Add the model and the three migrations (`ascii()` for every printed value).
- [ ] Run again; expect pass.

### Task 2: Updater services, API, permissions, admin, search

**Files:** Modify `constants.py`, `roles.py`, `services.py`, `serializers.py`, `api_views.py`, `api_urls.py`, `admin.py`, `selectors.py`; tests.

**Interfaces — Produces:**
- `VIEW_UPDATER`, `ADD_UPDATER`, `CHANGE_UPDATER`; `roles.NEVER_GRANTED = ("delete_updater", "delete_clientupgraderecord")`.
- `create_updater(*, number, release_date=None, notes="", created_by=None)`, `update_updater(updater, *, number=None, release_date=_UNSET, notes=None, isactive=None, changed_by=None)`.
- `GET/POST /api/stock/updaters/` (`q`), `GET/PATCH /api/stock/updaters/<id>/`; payload `id, number, release_date, notes, isactive, created_by_name, crdate, overdue_count, planned_count, upgraded_count` (counts null without the upgrade view permission).
- Record history type `updater`; search group `updaters`.

- [ ] Tests `UpdaterApiTests`: viewer GET 200 / POST 403 / PATCH 403; IT Support creates and edits; DELETE 405; no group has a delete permission for either model; admin `has_delete_permission` false; `" v741 "` trimmed; `"741A"` after `"741a"` refused; edit logs `Updater number`, `Active`; search returns an inactive updater marked "Inactive" only with view permission.
- [ ] Run, expect failure; implement; run, expect pass.

### Task 3: Updater link and scheduling on upgrade records

**Files:** Modify `models.py` (+ `0050_clientupgraderecord_schedule.py`), `services.py`, `serializers.py`, `api_views.py`, `api_urls.py`, `admin.py`, `selectors.py`; update the existing upgrade tests.

**Interfaces — Produces:**
- Fields `upgrade_time` (TimeField, null), `assigned_to` (FK user, SET_NULL, `related_name="assigned_client_upgrades"`).
- `create_client_upgrade_record(*, client, client_name_input, status, updater=None, upgrade_date=None, upgrade_time=None, assigned_to=None, notes="", created_by=None)`; `update_client_upgrade_record(..., updater=_UNSET, upgrade_time=_UNSET, assigned_to=_UNSET)`.
- Payload adds `updater` (id), `updater_number`, `upgrade_time`, `assigned_to`, `assigned_to_name`, `assigned_to_me`, `due_group` (Task 5).
- List filters `q`, `updater=<id>`, `client=<id>`; `GET /api/stock/client-upgrades/assignees/` → `[{id, name}]`.

- [ ] Tests `ClientUpgradeScheduleTests`: time without date 400; clearing date clears time; becoming upgraded clears time; inactive user or updater refused when newly chosen, kept when unchanged; history rows `Planned time` "14:30", `Assigned to` username, `Updater` number; assignees needs add or change and returns only `id`, `name`.
- [ ] Run, expect failure; implement; run all upgrade tests, expect pass.

### Task 4: Rollout

**Files:** `services.py`, `serializers.py`, `api_views.py`, `api_urls.py`; tests.

**Interfaces — Produces:**
- `plan_client_upgrade_rollout(updater, entries: list[{"client": Client, "upgrade_date": date|None}], *, created_by=None) -> (created: list[ClientUpgradeRecord], skipped: list[{"client": Client, "record": ClientUpgradeRecord}])`.
- `GET /api/stock/updaters/<id>/rollout/` → `[{id, name, current_version, existing: {id, upgrade_number, status} | null}]`; `POST {entries}` → `{created, skipped: [{client, client_name, status, upgrade_id, upgrade_number}]}`, 201 if anything was created else 200.

- [ ] Tests `RolloutTests`: skips open and upgraded, creates for cancelled-only and for another updater; per-client and blank dates; duplicate client, inactive client, inactive updater, empty list each create nothing; a failure on the second create leaves zero new records; permissions per the spec table.
- [ ] Run, expect failure; implement; run, expect pass.

### Task 5: Due groups, dashboard, calendar, client history

**Files:** `selectors.py`, `dashboard.py`, create `ics.py`, `api_views.py`, `api_urls.py`; tests.

**Interfaces — Produces:**
- `upgrade_week_end(today)`, `upgrade_due_group(status, upgrade_date, today=None) -> "overdue"|"today"|"week"|"later"|"upgraded"|"cancelled"`.
- `client_upgrades_due_today_count()`, `client_upgrades_due_this_week_count()`, `my_open_client_upgrade_count(user)`, `current_versions(client_ids=None) -> {client_id: record}`.
- `ics.build_upgrade_event(upgrade, record_url, now=None) -> str`; `GET /api/stock/client-upgrades/<id>/calendar/`.
- `GET /api/stock/clients/<id>/upgrades/` → `{current_version: record|null, upgrades: [record]}`.
- Attention keys `client_upgrades_due_today`, `client_upgrades_due_this_week`; stat keys `updaters`, `my_upgrades`.

- [ ] Tests `UpgradeReminderTests` with `timezone.localdate` patched to Wednesday 2026-12-02 and Sunday 2026-12-06: groups, counts, hrefs, labels, My upgrades per user; calendar for timed (Beirut 14:30 → `T123000Z`) and date-only events, `-P1D` and `-PT1H` alarms, escaping, every line ≤ 75 bytes, 403 without view, 400 when upgraded, cancelled or undated, `Content-Disposition` filename; current version by upgrade date then newest, ignoring planned and cancelled; client endpoint permissions.
- [ ] Run, expect failure; implement; run, expect pass.

### Task 6: Shell data and frontend

**Files:** `apps/core/urls.py`, `views.py`, `ui_config.py`; `frontend/src/constants/uiRegistry.js`, `statusStyles.js`, `utils/formatters.js`, `routes/AppRouter.jsx`; tests.

**Interfaces — Produces:** route names `operations_updaters`, `operations_create_updater`, `operations_updater_detail`, `operations_updater_rollout`; permissions `canViewClientUpgrade`, `canViewUpdater`, `canCreateUpdater`, `canEditUpdater`, `canPlanRollout`; api `updaters`, `updaterDetail`, `updaterRollout`, `clientUpgradeAssignees`, `clientUpgradeCalendar`, `clientUpgradeHistory`; routes `updaters`, `createUpdater`; UI token `create_updater` ("Add Updater", `layers`, `indigo`).
Components: `UpdaterRecordsPage`, `CreateUpdaterPage`, `UpdaterDetailPage`, `UpdaterRolloutPage`, `ClientUpgradeSection`, `AddToCalendarLink`; regrouped `ClientUpgradeRecordsPage`.

- [ ] Tests `UpdaterPageTests`: write pages 403 for Viewer, 200 for IT Support; list and detail 200; Operations quick action "Add Updater"; update the two quick-action label sets; source test that `appRoutes` renders the four updater pages.
- [ ] Run, expect failure; implement backend then frontend; `npm run build` and tests pass.

### Task 7: Documentation

- [ ] `Backend.md`, `Database.md`, `Frontend.md`, `DesignSystem.md`, `CodeMap.md`, `Backlog.md` (item line and decision dated 2026-11-30), `Roadmap.md`.

### Task 8: Verification

- [ ] `migrate` on the dev database (keep the printed mapping), `check`, `makemigrations --check --dry-run`, `npm run build`, `collectstatic`, full `test`, `git diff --check`.
- [ ] Playwright on `http://127.0.0.1:8001/`: create updater 742, roll out to 3 clients, mark one upgraded, check updater page, client current version, Command Center rows, download one `.ics`.
- [ ] Push `main`.
