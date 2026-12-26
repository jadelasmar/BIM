# BIM Nexus — project handover

Last updated: 9 December 2026. Upload this file to the new project's knowledge. The repo (`C:\Projects\BIM`: CLAUDE.md, AGENTS.md, docs/) stays the source of truth; this file is the summary and the "where we are".

## 1. What BIM Nexus is

BIMPOS's internal IT operations platform, growing from a stock system into the company's operations app. Built by Jad (support specialist); Claude Code writes the code, the advisor chat plans, reviews and writes prompts.

Not accounting, invoicing or payments. No prices, approvals or money on operational records (PO numbers are stored as references only).

## 2. Stack and environments

| Item | Value |
|---|---|
| Backend | Django 6 + DRF, `services.py` is the only place unit status changes, every change writes a `StockMovement` |
| Frontend | React 19 + Vite + Tailwind 3.4 (not v4). Pages in `frontend/src/pages/<area>/`, shared code in `components/`, `utils/`, `hooks/`. `AppRouter.jsx` is only the route table (split done 3 Dec). |
| Database | SQLite, `transaction_mode IMMEDIATE`, 20 s timeout, no WAL (rollback copies only the main file). Keep SQL Anywhere compatibility in mind. |
| Production | Work PC **jad-elasmar**, `C:\Projects\BIM-Release`, Windows service **BIMNexus** (Waitress via nssm), **port 8000**, `db_prod.sqlite3`, `.env.production` |
| Dev | `C:\Projects\BIM`, **port 8001**, `db.sqlite3`. Port 8002 for throwaway servers. Never touch 8000 from dev work. |
| Dev data | Refreshed from production's newest backup with `deploy\refresh-dev.ps1` — it holds **real company data**; don't share screenshots. |
| Tests | `backend/apps/stock/tests/` package (~550 tests). Full suite: `manage.py test --parallel` (~3.6 min). `tblib` is dev-only (`requirements-dev.txt`). |
| Other machines | `jadlaptop`, `elbrown` (home). The claude.ai chat's PC link follows whichever Claude desktop app is sending messages; always check which PC before acting. |

## 3. Deploy, backup, rollback

- **Deploy:** Jad runs `C:\Projects\BIM-Release\deploy.bat` himself. `deploy.ps1`: config preflight (secret key, DEBUG) → verified DB backup → copy to share + media (robocopy /E) → `git pull --ff-only` → pip install if `requirements.txt` changed → npm build → collectstatic → migrate → restart → health check.
- **Backups:** `deploy\backup.ps1` scheduled 13:00 and 23:00 (`db_prod_daily_*`, keep 28) to `\\hostserver\Technical Dep\Jad\BIM Nexus` with media. Status card + alert on the Command Center for admins (15 h threshold).
- **Rollback:** `rollback.bat` (code and/or DB, optional media restore after a DB restore).
- **Tasklogger client import to production:** `deploy\import-tasklogger.ps1` (dry run by default, `-Apply` backs up first, reruns to prove 0 changes).

## 4. What's built (high level)

- Stock: products, units (generic serials flagged `serial_is_generated`, picked by quantity, oldest first), receiving (incl. reserve or assign on receipt), reservations, temporary/permanent assignments, deliveries, repairs, client returns, removals, client upgrades.
- Client Upgrades: updaters catalogue, rollout planning, schedule, assigned to, `.ics` calendar reminders.
- Client Requests (REQ-YYYY-####): email → PO approved → ordered → received → delivered, linked to reservations, receivings and deliveries.
- Signatures (canvas pad, stored in DB, append-only) + printable Receiving / Delivery / Assignment / Client Return / Reservation / Repair notes (browser print, no prices).
- Clients: Client ID, Group (brand), Silverlight, Closed, Blacklisted markers; list chips; pickers hide closed with "Include closed"; record history on client pages.
- Command Center, global search (with available counts), clickable rows everywhere, light/dark themes, CSV exports.

## 5. Key decisions (keep)

- Stock status changes only through `services.py` with a `StockMovement`.
- Items for staff are **assigned**, never delivered; delivery is only for clients.
- Signatures: append-only, in the database, attached after the record, never written by stock services.
- Closed clients are marked, never hidden or detached; their history always stays visible.
- Upgrades and Client Requests are tracking, not task management (Tasklogger owns tasks/tickets).
- Password setup links are generated in Django admin and sent by hand; the app sends no email.
- Glass goes on the shell and KPI cards only; tables, forms and printed notes stay solid.
- Free tools only; no new libraries without asking.

## 6. Tasklogger (BIMPOS's own task app)

- Web app `tasklogger.io`, Search ID `bimpos.lb`, cookie-session API at `api.tasklogger.io/api/v1/`.
- Companies: `/companies?selectedBranchIds=60` — **Lebanon = branch 60**: 2,657 companies (906 open, 1,751 closed, 54 Silverlight = `***` prefix, 49 blacklisted). Each has a unique `client_id`.
- Users: `/users?selectedBranchIds=60` — 39 Lebanon users (name, department); ~7 are shared/test accounts.
- No API key or service account yet. Exports are done from a logged-in browser (bookmarklet planned). Import only names, IDs, groups and markers — no phones, emails or contacts.

## 7. In progress (updated 23 Dec)

1. **Tasklogger client import** — reviewed files done (`imports\` on the work PC, gitignored), applied on dev (2,648 clients), screen checks passed. **Pending:** picker fix (search by Client ID/Group, no "Create" when a closed client matches or for ID-like text), security review of the import commits (plugin sign-in had expired), then production: `deploy.bat` → copy 5 files to `BIM-Release\imports` → dry run → compare with dev (~2,602 created, 26 linked) → `-Apply`.
2. **Employees** (built, 23 Dec): the Employees page `/employees/` with an Import from Tasklogger checklist (the extension reads `/users`; shared/test logins start unticked). See [Backend](Backend.md#employees).
3. **App shell redesign** (started 23 Dec): the sidebar now has Workspace / Directory (Clients, Suppliers, Employees) / System groups. A topbar "+ New" menu and breadcrumbs are in too. Still to do: a mobile pass on wide tables and forms, glass on the shell and KPI cards (one pause for 2–3 visual directions).
4. **Tasklogger refresh** (built, 22 Dec): the Clients page **Update from Tasklogger**: the browser extension (or a bookmark, or a saved file) reads the companies in the user's own signed-in Tasklogger tab and sends them to the page (Tasklogger refuses server-side logins with 403, so no password is stored); it updates Client ID, name and status, and adds new companies (matched by Tasklogger's company id; Group is never touched). See [Backend](Backend.md#updating-clients-from-tasklogger).

## 8. Open backlog (short)

- Signatures + notes for Reservation and Repair.
- Deploy: stop the service before pip install when requirements change.
- `seed_demo_data` fails on client-return data.
- Lazy-load pages (bundle size warning).
- Merge duplicate clients (El Moda / ElModa Sportswear, LU / Lebanese University Cafeteria); groups for Transit, Yasmine Bakery, Ichkhanian, Keyrouz.
- Real mouse middle-click on rows untested.
- (Full list in `docs/Backlog.md`, done items in `docs/BacklogDone.md`.)

## 9. How we work with Claude Code

- Prompts: read `docs/README.md` (routing table) and only the docs it names; narrow scope; end with files changed, docs updated, checks run, results, not verified, next step; include the `docs/Backlog.md` update inside the prompt.
- Small fixes go direct (Sonnet). Features and schema changes: superpowers spec → plan → implement (Opus). `/clear` between tasks, never mid-task.
- Commit locally and push are allowed; **never deploy** (Jad runs `deploy.bat`). Affected tests per commit, full suite before push.
- Risky data changes: refresh dev from production, dry-run, review the report, then apply on dev, then production.
- Claude Code permissions (`.claude/settings.json`): everything runs without asking except deletes, database wipes, anything with `db_prod` / `BIM-Release` / deploy / rollback / `BIMNexus` / nssm / schtasks, and destructive git commands. Click **Allow**, don't type in the box.
- Never paste passwords or tokens into a chat.
