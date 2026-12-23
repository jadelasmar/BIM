# Development

## Prerequisites

- Python
- Node.js and npm
- PowerShell on Windows

Use a fresh local virtual environment. Do not use checked-in `venv` or `.venv` folders.

## Recommended VS Code Extensions

Recommended extensions:

- Claude Code
- Codex / OpenAI coding agent
- Python
- Pylance
- Django
- Error Lens
- SQLite Viewer
- Tailwind CSS IntelliSense

Purpose:

- Python and Pylance are used for Django backend development.
- Django provides Django template and project support.
- Error Lens surfaces editor diagnostics inline.
- ESLint and Prettier are intentionally not recommended: the project has no configuration for them. Add them back to `.vscode/extensions.json` together with their config.
- SQLite Viewer supports inspection of the local development database.
- Tailwind CSS IntelliSense is used for Tailwind class autocomplete and validation.
- Claude Code and Codex are used as coding assistants. Claude Code project tooling (plugins, MCP servers, hooks) is configured in `.claude/settings.json`, `.mcp.json` and `.claude/hooks/`.
- Claude Code permissions (`permissions` in `.claude/settings.json`): every Bash and PowerShell command runs without asking, except what is listed under `permissions.ask`: database deletion (`manage.py flush`, `migrate ... zero`, `dropdb`, deleting, moving or copying over any `*.sqlite3` file, plus `manage.py dbshell` and `shell`), anything mentioning `db_prod` or `C:\Projects\BIM-Release` (production), deploy and rollback scripts (`deploy.bat/.ps1`, `rollback.bat/.ps1`, `grant-restart-permission.ps1`), scheduled tasks (`schedule-backup.bat`, `schtasks`), the dev data refresh (`refresh-dev.ps1`, which replaces `db.sqlite3`), and destructive delete or git commands (`rm -rf`, `Remove-Item -Recurse/-Force`, `git reset --hard`, `git clean`, force push, `git checkout --`, `git branch -D`). A normal `git push` does not ask. Ask rules win over the allow rule, and reads of `.env` files and `db*.sqlite3` stay denied. Edits to generated files are still blocked or confirmed by `.claude/hooks/guard.mjs`.
- The Claude Code LSP plugins (`typescript-lsp`, `pyright-lsp`) need their language servers installed separately (`typescript-language-server`, `pyright`).

Ruff is not currently configured as a project tool. Add it only with project configuration and a documented verification command; do not enable formatter-on-save globally.

When adding new required extensions, update `.vscode/extensions.json` and this section.

Project-level VS Code settings are stored in `.vscode/settings.json`. These settings keep format-on-save disabled, select the project virtual environment, define Tailwind language support, and hide generated folders.

VS Code terminals open in `backend/` and use the project `.venv` through terminal environment variables. Python extension auto-activation is disabled so new terminals do not print an activation command.

## Backend Setup

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements-dev.txt
cd backend
python manage.py migrate
python manage.py runserver 8001
```

`backend/requirements-dev.txt` includes `requirements.txt` and adds the development-only packages (`tblib`, so `test --parallel` can show tracebacks from its worker processes). Production installs only `backend/requirements.txt`: `deploy\deploy.ps1` installs it when a deploy pulls a change to it (see [Production deploy scripts](#production-deploy-scripts)).

Open:

```text
http://127.0.0.1:8001/
```

**Ports on this PC:** 8001 is the development server; 8000 is production (the `BIMNexus` service). Never stop, restart or send test traffic to port 8000. Always give `runserver` the port, because without one it uses 8000.

## Frontend Setup

```powershell
cd frontend
npm install
npm run build
```

The build writes generated files to:

```text
backend/static/frontend/
```

Do not edit generated build files manually.

When Django runs with `DEBUG=true`, the Vite manifest is re-read for each rendered page so a new `npm run build` is picked up without restarting Django. Production mode caches the manifest for efficiency and should be restarted after deploying a new frontend build.

## Vite Dev Server

Django needs `BIM_VITE_DEV_SERVER` set (see `backend/bim/settings.py`) to point at the Vite dev server for hot reload during development; without it, the shell template does not pick up live frontend changes.

Terminal 1:

```powershell
cd frontend
npm run dev
```

Terminal 2:

```powershell
$env:BIM_VITE_DEV_SERVER = "http://127.0.0.1:5173"
cd backend
python manage.py runserver 8001
```

## Common Commands

Backend checks:

```powershell
cd backend
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test --parallel
```

Frontend build:

```powershell
cd frontend
npm run build
```

Whitespace check:

```powershell
git diff --check
```

## Agent verification

For coding agents. Agents run tests by default, without being asked ([CLAUDE.md](../CLAUDE.md#testing)); this says when and how, keeping output and token use small.

- Before each commit that changes backend or frontend code, run the affected test module(s), from `backend/`: `python manage.py test apps.stock.tests.test_receiving` (any `test_<area>` module in `backend/apps/stock/tests/`, or the owning app's tests).
- Before pushing commits that change backend or frontend code, run the full suite (`python manage.py test --parallel`) once, not before every commit. It takes about 4 minutes on 4 logical processors (about 13 serially), so run it in the background and push after it passes. Parallel failures show their tracebacks through `tblib` (in `backend/requirements-dev.txt`); if one is still unusable, rerun that module without `--parallel`.
- Docs-only or config-only changes need no tests.
- After `npm run build`, run `python manage.py collectstatic --noinput` before tests: page-render tests use the static manifest.
- For UI checks, prefer screenshots over full page snapshots, and check only the pages that changed.
- Route check: `python manage.py test apps.stock.tests.test_routes` logs in as an Administrator and GETs every Django page URL (expects 200 and the React shell) and every `/api/stock/` and `/api/quotes/` route (expects no 5xx), and checks statically that every `AppRouter.jsx` page component exists and every page path the frontend links to has a React route and a Django URL. Run it after adding or renaming a page, route or link.

## Automatic Migrations After Pull

This repository includes `.githooks/post-merge`. After a successful merge-based `git pull`, the hook automatically runs existing Django migrations with:

```powershell
.\.venv\Scripts\python.exe backend\manage.py migrate --noinput
```

Activate the versioned hooks once for each local clone:

```powershell
git config --local core.hooksPath .githooks
```

The hook resolves the repository root internally, so it does not depend on the terminal's current directory. It requires the local interpreter at `.venv/Scripts/python.exe`.

If the virtual environment is missing, the hook prints a setup error and exits non-zero. If a migration fails, it prints a prominent failure message and exits non-zero so an outdated database does not go unnoticed. A failing `post-merge` hook cannot undo a pull that Git has already merged successfully; resolve the reported migration error before starting BIM Nexus.

The hook only applies migration files already committed to the repository. It never runs `makemigrations` and never creates migration files automatically.

`post-merge` runs for merge-based pulls only. Rebase-based pulls do not invoke this hook and remain outside the current automatic-migration scope.

## Environment Variables

Django reads these values from the OS environment, or from `backend/.env` if present (loaded automatically via `django-environ`; real deployments should set actual OS env vars instead of shipping a `.env` file).

- `DJANGO_SECRET_KEY`
- `DJANGO_DEBUG`
- `DJANGO_ALLOWED_HOSTS`: comma-separated, e.g. `localhost,127.0.0.1,192.168.1.101`.
- `DJANGO_DB_NAME`: SQLite filename, lives at repo root; defaults to `db.sqlite3`.
- `BIM_EMAIL_BACKEND`
- `BIM_EMAIL_HOST`
- `BIM_EMAIL_PORT`
- `BIM_EMAIL_USE_TLS`
- `BIM_EMAIL_HOST_USER`
- `BIM_EMAIL_HOST_PASSWORD`
- `BIM_DEFAULT_FROM_EMAIL`
- `BIM_ADMIN_EMAIL`: recipient for login-page account access requests; defaults to `jad.alasmar@bimpos.com` when unset.
- `TASKLOGGER_EMAIL`, `TASKLOGGER_PASSWORD`: the Tasklogger login the Update from Tasklogger button signs in with (an email, not a username). `TASKLOGGER_BRANCH_ID` (default `bimpos.lb`) and `TASKLOGGER_API_URL` (default `https://api.tasklogger.io/api/v1`) rarely change. Development: `backend/.env`. Production: `backend/.env.production` (the launcher does not read `.env`). Never commit them; without them the button answers that the login is not saved yet.
- `BIM_VITE_DEV_SERVER`
- `BIM_SKIP_DOTENV`: set to `1` by `run_production.py` only; `settings.py` then does not read `backend/.env`. Do not set it for development.
- `BIM_IMAP_ENABLED` (default off), `BIM_IMAP_HOST`, `BIM_IMAP_PORT` (default 993), `BIM_IMAP_USER`, `BIM_IMAP_PASSWORD`, `BIM_IMAP_FOLDER`, `BIM_IMAP_ACCEPTED_SENDERS` (comma-separated addresses), `BIM_IMAP_MAX_ATTACHMENT_MB` (default 15; a larger quotation PDF is never parsed and waits for review): the [quotation import](#quotation-import-production-only). Production only; leave them out of a development `.env`.

## Database Concurrency

Production runs under Waitress with several threads on one SQLite file. `select_for_update()` does nothing on SQLite, so `backend/bim/settings.py` sets `OPTIONS = {"transaction_mode": "IMMEDIATE", "timeout": 20}`: every `transaction.atomic` block (all of `services.py`) takes the write lock when it starts, so overlapping workflows queue instead of racing, and the second one re-reads the unit, sees its new status and is refused with a normal validation error (HTTP 400) rather than "database is locked". WAL mode is deliberately not enabled: `deploy\rollback.ps1` copies only the main `.sqlite3` file, which would lose or corrupt `-wal`/`-shm` data.

## Production Launcher Checks

`backend/run_production.py` refuses to start when `DJANGO_SECRET_KEY` is missing or still the insecure development default, when `DJANGO_DEBUG` is true, or when `DJANGO_DEBUG` is missing from `.env.production` or is anything but `true`, `false`, `1` or `0` (case-insensitive; `y`, `yes`, `on`, `ok` and an empty value fail). Settings read it the same way (`backend/bim/env_flags.py`) and raise `ImproperlyConfigured` for any other spelling. It prints a warning at start-up when `BIM_EMAIL_BACKEND` is unset or console/dummy/locmem, because password-setup emails would then be printed to the log instead of delivered.

`python run_production.py --check-config` (from `backend/`) loads `.env.production` the same way, applies the same checks and exits 0 or 1 without starting the server. It prints the reasons, never the configured values. `deploy.ps1` runs it as its preflight, so the rules live only in `run_production.py`.

The launcher never prints a secret or a whole `.env.production` line, on a normal start or with `--check-config`: it silences django-environ's "Invalid line" log (which printed the line) and instead warns on stderr about each line that is not `KEY=value`, by line number and, when the text before `=` is a plain key name, that key (`.env.production line 7 (key BIM_EMAIL_HOST_PASSWORD) is not in KEY=value form and was ignored.`). Such a line is ignored, as before; if it was a required setting the check fails for that setting.

The launcher sets `BIM_SKIP_DOTENV=1` before Django loads, and `settings.py` then skips `backend/.env`. A setting missing from `.env.production` therefore comes from the OS environment or Django's default, never from a development `.env`.

## Local Database

Local SQLite database:

```text
db.sqlite3
```

Do not commit local database files.

For first office testing, take a copy of `db.sqlite3` before entering real test data and after each test session. Also back up `backend/media/` if uploaded product images or files are used.

`/media/` (uploaded product images) requires a logged-in session: `backend/bim/urls.py` wraps the media view in `login_required`, so anonymous requests are redirected to the login page. Images in the app still load because the browser sends the session cookie with each image request.

## Refreshing dev data from production

`deploy\refresh-dev.ps1` replaces the development data with a copy of production's, so a change can be tried on real data before release. It only reads from `C:\Projects\BIM-Release`; everything it writes is inside the development checkout. It refuses to run from the release checkout (which receives the script through `git pull`).

Stop the dev server (port 8001, Ctrl+C in its terminal), then from `C:\Projects\BIM`:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\refresh-dev.ps1
```

It:

1. Stops without changing anything if something is listening on port 8001.
2. Saves the current `db.sqlite3` to `backend\backups\dev\db_dev_YYYYMMDD_HHMMSS.sqlite3` (SQLite online backup, integrity checked) and keeps the newest 5 of those.
3. Copies the newest `db_prod_daily_*.sqlite3` from `BIM-Release\backend\backups\` to `db_incoming.sqlite3`, runs `PRAGMA integrity_check` on the copy and only then moves it over `db.sqlite3`. A bad copy is removed and the dev database is left as it was.
4. Copies production's `backend\media` into `backend\media` with `robocopy /E`: production files are added or overwrite same-named ones, dev-only files stay (never `/MIR`). Exit codes 0-7 are success.
5. Runs `migrate` on the dev database, so it matches the current code.
6. Prints which backup was used and its age, where the dev database was saved, units per status, clients, products, each record type, and the migrations applied.

The data is as old as the backup (at most about half a day on working days, see [Scheduled daily backup](#scheduled-daily-backup)). Parameters (`-RepoRoot`, `-ReleaseRoot`, `-PythonExe`, `-DevPort`, `-KeepDev`) exist for testing against throwaway folders.

**After a refresh, dev holds real company data.**

- Do not share screenshots, exports or copies of it, including in bug reports and chats.
- User accounts and passwords are production's: log in with your production login. Dev-only users are gone until you restore.
- Real people's email addresses are in it. Keep `BIM_EMAIL_BACKEND` in `backend\.env` unset or on the console backend, so dev never emails them.
- `db.sqlite3`, `backend\backups\` and `backend\media\` are ignored by git. Keep it that way.

### Going back to the saved dev database

Stop the dev server, then copy the saved file back (pick the one the summary printed, or by its timestamp):

```powershell
cd C:\Projects\BIM
Get-ChildItem backend\backups\dev
Copy-Item backend\backups\dev\db_dev_YYYYMMDD_HHMMSS.sqlite3 db.sqlite3 -Force
```

Then run `python manage.py migrate` from `backend\` if the code has moved on since it was saved. Each refresh saves whatever `db.sqlite3` holds at that moment, so after 5 more refreshes your own test data is pruned: copy it somewhere else under `backend\backups\` first if you want to keep it. Production media copied into `backend\media` stays after a restore; the restored database does not refer to it.

## Updating clients from Tasklogger (the button)

The Clients page has **Update from Tasklogger** (Administrator and IT Support). It works from a file made by a bookmark in your own signed-in Tasklogger tab (the Tasklogger API refuses server-side logins with HTTP 403, so `TASKLOGGER_EMAIL` / `TASKLOGGER_PASSWORD` ([Environment Variables](#environment-variables)) are only for the server-side path, which no page uses today) and keeps clients in step with Tasklogger; the rules are in [Backend](Backend.md#updating-clients-from-tasklogger). It replaces the monthly refresh that was planned as a bookmarklet export. Set up once from the panel ("First time?"): load the extension in `tools\tasklogger-extension` (Chrome or Edge, Developer mode, Load unpacked; its README has the steps), or use the bookmark. Each update is then one click on the Clients page: BIM opens Tasklogger, the extension reads the companies with your own sign-in and sends them back, and the tab closes (without the extension, click the bookmark in that tab; or choose a saved `tasklogger-companies.json`). Be signed in to Tasklogger in that browser. The first update links every imported client by Client ID and only stores Tasklogger's ids and names; a second update right after should report 0 updated and 0 created. The CSV import below is the one-time import and is not needed for updates.

## Rerunning the Tasklogger client import

The import is a two-step job around two review files you edit in Excel. The CSVs are not in git (`imports/` is ignored): copy the Tasklogger export (UTF-8 with BOM; columns `client_id, company, business_name, is_silverlight, is_closed, ...`, open and closed companies) to the machine yourself. From `backend\`:

```powershell
# 1. Write imports\review-open-companies.csv and imports\review-existing-clients.csv (never replaces them without --force)
python manage.py make_tasklogger_review ..\imports\tasklogger-lebanon-all-companies.csv
# 2. After editing them:
python manage.py import_tasklogger_clients ..\imports\tasklogger-lebanon-all-companies.csv --dry-run --report ..\imports\dry-run.txt
python manage.py import_tasklogger_clients ..\imports\tasklogger-lebanon-all-companies.csv --apply --report ..\imports\apply.txt
```

- `review-open-companies.csv`: one row per open company, flagged rows first (`NOT_BRAND_BRANCH`, `GROUP_SPELLING_VARIANT`, `POSSIBLE_EXISTING`, `NAME_COLLISION`, `SILVERLIGHT`, `BLACKLISTED`). Edit `approved_name` and `approved_group` (prefilled with the proposals). To point a row at a client already in BIM, put that client's name in `link_existing_client` (or `yes` to take `existing_bim_client`).
- `review-existing-clients.csv`: every BIM client with up to three similar Tasklogger rows; put the right Tasklogger `client_id` in `confirm_client_id`.
- The import refuses to run, listing the rows, if an `approved_name` is blank or used twice, an open row is missing from the review file, a name is already a BIM client's, or a link conflicts (a client linked to two rows, a client that already has another Client ID).
- `excluded-rows.csv` (next to the Tasklogger CSV, columns `client_id, reason`) lists test and junk rows to leave out; they are listed in the report. A row repeating an earlier Client ID is created without a Client ID, named from the cleaned business name.
- `closed-names.csv` (`client_id, name, group`, optional) gives closed rows of reviewed brands the same `Brand - Branch` names, country for outlets abroad and Group as the open rows; other closed rows keep the cleaned business name. Unlinked existing clients named like a reviewed brand get that Group and nothing else.
- A Group needs 2+ clients. After the Groups are worked out (approved_group, `closed-names.csv`, brand Groups for unlinked clients), a Group that only one imported or linked client would hold is left blank; reviewed `approved_group` values follow the same rule. New clients get the Tasklogger company in their notes, beside the business name. A `closed-names.csv` Group longer than the Group field refuses the run like `approved_group`. The dry-run report counts the Groups kept and blanked.
- `--groups-report ..\imports\review-groups.csv` (dry run or apply) writes every Group with 2+ clients (`group, client_count, client_names, client_ids, tasklogger_companies`) for review by hand; nothing reads it back. Run it on a refreshed dev database: once the rows are imported, the plan has nothing left to create and the file comes out nearly empty.
- A linked client keeps its name; it gets the Client ID, the Group, and Silverlight, Closed and Blacklisted switched on when Tasklogger has them. Closed rows that are not linked are created as Closed, named from the cleaned business name (the Client ID is appended when a name is taken).

On production run `deploy\import-tasklogger.ps1` (dry run) and `deploy\import-tasklogger.ps1 -Apply` after `deploy.bat`: it needs the five files above in `imports\`, backs up the database, applies, and reruns. If the rerun created or changed anything (clients created, linked clients changed, or clients given a Group) the script stops with `IMPORT FAILED` and says the import is not stable; the data was already applied, so restore the pre-import backup if that is not acceptable.

`--dry-run` is the default and writes nothing. The full report goes to the `--report` file; the console prints totals only. Run `--apply` a second time: it should report 0 created and 0 changed, because everything it wrote is found again by Client ID. Back up the database first (production: the daily backup, or copy the file while the service is stopped).

## Quotation import (production only)

`manage.py import_quotations` reads accounting's quotation emails from one folder of an **Outlook mailbox over IMAP** (the accounts are IMAP/SMTP, not Microsoft 365) and creates client requests or Incoming Quotations ([Backend](Backend.md#quotation-import-from-email)). It opens the folder read-only and never marks, moves or deletes mail.

**Enable it only on production, never in development.** It is off unless `BIM_IMAP_ENABLED` is true; a development checkout must not set any `BIM_IMAP_*` value, so development never reads the real mailbox (the tests use a fake IMAP client). Off, it prints that it is off and reads nothing; on with a value missing, it stops and names the missing variables.

One-time setup on the production server:

1. In Outlook, make a mail rule that copies accounting's quotation emails into a dedicated folder (for example `Quotations`), so the import only looks there.
2. Add to `backend\.env.production` (never to code, docs or git):
   ```text
   BIM_IMAP_ENABLED=true
   BIM_IMAP_HOST=<the account's incoming (IMAP) server, as shown in Outlook's account settings>
   BIM_IMAP_PORT=993
   BIM_IMAP_USER=<mailbox address>
   BIM_IMAP_PASSWORD=<its password or app password>
   BIM_IMAP_FOLDER=Quotations
   BIM_IMAP_ACCEPTED_SENDERS=<accounting address>,<another accounting address>
   ```
   Only the IMAP protocol is used (SSL, port 993). Do not put these in system-wide environment variables: the development checkout on the same PC would see them.
3. After `deploy.bat` has brought the code (it installs `pypdf` and `extract-msg` (reads Outlook `.msg` files, used by the Incoming quotations upload) from `requirements.txt` and migrates), run it once by hand from the release checkout: `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Projects\BIM-Release\deploy\import-quotations.ps1`, then read the end of `backend\backups\quotation-import.log`.
4. Schedule it every 5 minutes, in an Administrator prompt (Windows asks for the account's password, as for the backup tasks):
   ```bat
   schtasks /Create /F /TN "BIM Nexus Quotation Import" /SC MINUTE /MO 5 /RU "<PC\account>" /RP * /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Projects\BIM-Release\deploy\import-quotations.ps1"
   ```

`deploy\import-quotations.ps1` imports `backend\run_production.py` before running the command, so it uses `.env.production` (production database and `BIM_IMAP_*`) and never `backend\.env`, exactly like the service, and it appends each output line to `backend\backups\quotation-import.log` with `OK` or `FAILED`. A failed run exits non-zero, so Task Scheduler's "Last Run Result" shows it. To stop the import, set `BIM_IMAP_ENABLED=false` or disable the task.

**Try it without the mailbox.** `python manage.py import_quotations --from-folder <folder>` imports saved `.eml` or Outlook `.msg` files (in Outlook, drag a quotation email to a folder on the desktop) with no login and no `BIM_IMAP_*` settings, from any sender, still only PDFs whose name looks like a quotation (contains `quotation` or `quote`, or a quote number such as `LB-Q-3985` / `QT26-...`). Run it against the dev database (port 8001, `db.sqlite3`), then open Client Requests and Incoming Quotations to see what was created or is waiting for review. Running it again skips emails it already imported.

The parser is tuned on two real accounting layouts, kept as sanitized fixtures (`LAYOUT_PREPARED_FOR`: a "PREPARED FOR" client block, `No.  LB-Q-3985 Rev 2`, one table per section; `LAYOUT_CATEGORY_COLUMN`: the client's name at the top, `Quote No#`, rows starting with their category, quantity then warranty then unit price and line amount; the amounts only decide which number is the quantity and are never kept). If a new quotation layout is read wrongly, check the Incoming Quotations page, then take the PDF's text (`extract_pdf_text`, with prices and personal details replaced) as a new fixture in `backend/apps/quotes/tests/fixtures.py` and adjust `parser.py`.

## UI smoke testing (Playwright)

The project `.mcp.json` registers a Playwright MCP server so Claude Code can drive the app in a browser. `db.sqlite3` is the local development database, so Playwright may run against the normal dev server at `http://127.0.0.1:8001/` and create or edit records there (never `:8000`, which is production). Log in yourself in the Playwright browser window; Claude does not create users or store credentials. Never point it at production (`db_prod.sqlite3`); production changes only go out through a build and release.

Optionally, to keep dev data untouched, run a second dev server against a throwaway database. `DJANGO_DB_NAME` selects the SQLite filename at the repo root (see `backend/bim/settings.py`):

```powershell
cd backend
$env:DJANGO_DB_NAME = "smoke_ui.sqlite3"
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 8002
```

Point Playwright at `http://127.0.0.1:8002/`. Migrating the throwaway file also creates the Administrator / IT Support / Viewer groups. `*.sqlite3` is already in `.gitignore`, so the file is never committed; delete it any time to reset. Create the test user and enter its password yourself; Claude should not create users or store credentials. If you want Vite hot reload, also set `BIM_VITE_DEV_SERVER` as described above.

The first time Claude Code opens this project it asks you to approve the project-scoped `playwright` and `context7` MCP servers (`claude mcp list` shows them as "Pending approval" until then). On native Windows they are wrapped as `cmd /c npx ...`, because Claude Code cannot spawn `npx` directly there.

## Deployment Notes

### One-off release step: clear scheduled upgrades

Before the new Upgrades week board is used, cancel every scheduled client upgrade (still needed, with a planned date, overdue ones included) with `python manage.py cancel_scheduled_upgrades`. It is a dry run that only prints the count; add `--apply` to cancel them (`--reason "text"` changes the saved reason). It uses the same cancel as the Cancel button, so each record stays in the list as Cancelled with its reason; upgrades with no date and finished upgrades are never touched. The deploy script backs the database up first. Run it once on production after the deploy (with the production environment), then it is not needed again.

- Set a real `DJANGO_SECRET_KEY`.
- Set `DJANGO_DEBUG=false`.
- Configure allowed hosts for the target environment.
- Run `npm run build` before collecting/serving static assets.
- Configure static and media serving for production.
- Replace SQLite if production requires a server database.
- Use [Office Testing](OfficeTesting.md) for the first internal deployment checklist, user roles, database backups, and stock workflow smoke tests.

### Release checkout

`C:\Projects\BIM-Release` is a separate clone of the same repository used for production. It holds `db_prod.sqlite3` and runs the scripts below. Develop and test in `C:\Projects\BIM`. Once a change is verified, commit and push it to GitHub, then run `deploy.bat` in `BIM-Release`. It is a thin wrapper (with `rollback.bat`) around the versioned `deploy\deploy.ps1`, which pulls from GitHub, so nothing is copied from `BIM` directly and unpushed work never reaches production.

The wrappers are four untracked files in the root of `BIM-Release`: `deploy.bat` runs the root `deploy.ps1`, which runs `deploy\deploy.ps1`; `rollback.bat` and the root `rollback.ps1` do the same for rollback. They are in use, so do not delete them, and recreate them if the checkout is ever cloned again.

### Production deploy scripts

The scripts live in `deploy/` and are run on the production server (see `backend/run_production.py` for how the app itself runs):

- `deploy\deploy.ps1` first runs `backend\run_production.py --check-config` (see [Production Launcher Checks](#production-launcher-checks)); if it fails, the deploy stops before the backup, pull or restart and nothing has changed. It runs the check again right after `git pull`, because the pull can change the rules; a failure there stops the deploy with the new code on disk but nothing built or migrated and the service not restarted, so fix `.env.production` and run it again. A deploy uses the script that was on disk when it started, so a change to `deploy.ps1` itself takes effect from the following deploy. After the first check it backs up `db_prod.sqlite3` to `backend\backups\` using SQLite's online backup, verifies the copy with `PRAGMA integrity_check` and stops if it is not valid. The verified backup is also copied to `\\hostserver\Technical Dep\Jad\BIM Nexus` and checked by hash; if the share is unreachable or the copy does not match, the deploy stops before changing anything. It then copies `backend\media` to a `media` folder on the same share with `robocopy /E` (adds and updates files, never deletes from the share; robocopy exit codes 0-7 are success, 8 or more stops the deploy; skipped with a message if `backend\media` does not exist). Only after the database copy is confirmed does it delete older timestamped backups, locally and on the share, keeping the newest `$KeepBackups` (default 1, set at the top of the script). `db_prod_prerollback_*` safety copies are never deleted. Then it runs `git pull --ff-only`. If the pulled commits changed `backend\requirements.txt`, it installs that file (never `requirements-dev.txt`) into the project `.venv`; if `pip` fails, the deploy stops with the new code on disk but nothing built or migrated and the service not restarted. Running the deploy again would skip the install (nothing new is pulled), so first run the `pip install` command from the failure message. After that it rebuilds the frontend, runs `collectstatic` and `migrate`, restarts the `BIMNexus` service, then checks that the site answers and serves the new frontend build. It stops on the first failure and prints which step failed.
- `deploy\rollback.ps1` stops the service, lets you pick a commit and/or a database backup to go back to, and starts it again. It lists the newest 30 `db_prod_*.sqlite3` files in `backend\backups\`, which includes deploy backups, daily backups (`db_prod_daily_*`) and pre-rollback safety copies. Before restoring a backup it saves the current database as `db_prod_prerollback_<timestamp>.sqlite3`, so a restore never destroys data. Only after it has restored a database backup does it ask whether to restore `backend\media` from the share's `media` folder (a code-only rollback, or one that restores nothing, never asks, because media is not tied to a commit). Only `y` or `yes` does it; blank or anything else skips. It copies with `robocopy /E` (never `/MIR`): files on the share are added, a local file with the same name that differs is overwritten by the share's copy, and local files that are not on the share are kept. If the share is unreachable or the copy fails, the service is still started, and the script ends with an error saying the media restore failed.
- `deploy\backup.ps1` is the scheduled daily backup (see [Scheduled daily backup](#scheduled-daily-backup) below).

`db_prod.sqlite3` and `backend\backups\` are ignored by git and are never touched by `git pull`. The share copy protects against a disk failure on the server. The deploying Windows account needs write access to the share.
- `deploy\grant-restart-permission.ps1` is a **one-time** setup, run in an Administrator PowerShell. It lets the deploying Windows account start and stop only the `BIMNexus` service, so `deploy.ps1` finishes without an elevated prompt. Without it the deploy completes every step except the restart, which then needs an Administrator window.


### Scheduled daily backup

`deploy\deploy.ps1` only backs up when a deploy runs. `deploy\backup.ps1` is meant to be run by Windows Task Scheduler so there is a recent backup on every working day. It does not stop the service and never changes the live database:

1. Takes a SQLite online backup of `db_prod.sqlite3` into `backend\backups\db_prod_daily_YYYYMMDD_HHMMSS.sqlite3` with the project's python and checks the copy with `PRAGMA integrity_check`. A copy that fails the check is renamed to `*.failed`, never deleted.
2. Copies the backup to `\\hostserver\Technical Dep\Jad\BIM Nexus` and verifies it by hash. A copy that does not match is renamed to `*.failed` on the share.
3. Copies `backend\media` to the share's `media` folder with `robocopy /E` (adds and updates, never deletes from the share; exit codes 0-7 are success, 8 or more is a failure; skipped if `backend\media` does not exist).
4. Keeps the newest 14 daily backups, locally and on the share. It only deletes files named `db_prod_daily_*.sqlite3`. Deploy backups, `db_prod_prerollback_*` copies and `*.failed` files are never touched, and `deploy.ps1`'s own pruning (`db_prod_20*.sqlite3`) never matches daily backups.

Every run appends one line to `backend\backups\backup.log`: `OK` with a summary, or `FAILED` with the reason. Any failure exits non-zero, so Task Scheduler shows a non-zero "Last Run Result". If the share is unreachable the local backup is still kept. With two runs a day, the default of 14 backups covers about one week; the scheduled tasks pass `-KeepDaily 28` for about two weeks.

#### Backup status on the Command Center

Administrators (superusers and the Administrator group) see a Backups card with "Last backup: <time>, OK", read from the last line of `backend\backups\backup.log` (only the end of the file is read). A red Needs Attention row appears when that line says `FAILED`, when the last `OK` is more than 15 hours old, when the log is missing, or when the last line cannot be read as a log line. Times are the server's local time, so the server clock should be on Beirut time. The longest normal gap between runs (23:00 to 13:00) is exactly 14 hours, and the threshold is 15 so a slow run does not raise the row. A development checkout normally has no log, so an administrator sees "backup log is missing" there. Deploy backups do not write to the log. The service account needs read access to `backend\backups`.

The parameters `-DbFile`, `-BackupDir`, `-ShareDir`, `-MediaDir`, `-PythonExe` and `-KeepDaily` default to the production values. Pass others to test against a throwaway copy of `db.sqlite3` and temp folders; do not test against `db_prod.sqlite3`.

#### Scheduling it

One-time setup on the production server: right-click `deploy\schedule-backup.bat` and choose "Run as administrator". It:

1. Checks it is running as Administrator and that `C:\Projects\BIM-Release\deploy\backup.ps1` exists.
2. Asks for the Windows account name the tasks should run as. Use the account that can write to the share; it also needs the "Log on as a batch job" right, read access to `db_prod.sqlite3` and write access to `backend\backups`.
3. Creates two tasks, "BIM Nexus Backup 1300" and "BIM Nexus Backup 2300" (a task takes one daily start time, so there are two). Windows asks for the account's password once per task (`/RP *`) and stores it, so the tasks run when nobody is logged in and can still reach the network share. The batch file never sees the password.
4. Runs the 13:00 task once and prints the last line of `backend\backups\backup.log`. A log line is `date time LEVEL message`; the test passed when the level is `OK`.
5. Only if that line says `OK`, disables the older scheduled task "BIMNexus Nightly DB Backup" and prints that it was disabled. The task is disabled, not deleted (`schtasks /Change /TN "BIMNexus Nightly DB Backup" /ENABLE` turns it back on), and its script `backend\backup_db.ps1` is left in place. If the line is not `OK` (or no line is written within 2 minutes), the old task is left enabled and the batch file says so, so the server is never without a nightly backup. If the old task does not exist, it says there was nothing to disable.

The old task has to go because its script (untracked, production server only) copies the database to `db_prod_<timestamp>.sqlite3` at 01:00 and then keeps only the newest 30 files matching `db_prod_*.sqlite3`. That pattern also matches `db_prod_daily_*` and `db_prod_prerollback_*`, so in time it would delete the daily backups and the pre-rollback safety copies. Its own files also match `deploy.ps1`'s pruning pattern (`db_prod_20*.sqlite3`), so each deploy cuts them down to one. None of the scripts look inside subfolders of `backend\backups\` (they list that folder only, without recursion), so a subfolder such as `backend\backups\nightly-archive-20261114\` is a safe place for copies that must not be pruned.

The tasks run `backup.ps1 -KeepDaily 28`, so with two runs a day they keep about two weeks of daily backups. It is safe to run the batch file again (for example after a password change): existing tasks are replaced. The commands it runs are:

```bat
schtasks /Create /F /TN "BIM Nexus Backup 1300" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Projects\BIM-Release\deploy\backup.ps1 -KeepDaily 28" /SC DAILY /ST 13:00 /RU "DOMAIN\user" /RP *
schtasks /Create /F /TN "BIM Nexus Backup 2300" /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Projects\BIM-Release\deploy\backup.ps1 -KeepDaily 28" /SC DAILY /ST 23:00 /RU "DOMAIN\user" /RP *
schtasks /Run /TN "BIM Nexus Backup 1300"
rem only when the last line of backup.log says OK:
schtasks /Change /TN "BIMNexus Nightly DB Backup" /DISABLE
```

To remove the schedule: `schtasks /Delete /TN "BIM Nexus Backup 1300" /F` and the same for `2300`.

#### Restoring from the share

Database:

1. If the backup you want is no longer in `backend\backups\`, copy it there from the share, for example `copy "\\hostserver\Technical Dep\Jad\BIM Nexus\db_prod_daily_20261114_130000.sqlite3" C:\Projects\BIM-Release\backend\backups\`.
2. Run `rollback.bat`, leave the commit blank, and enter the backup filename. The script stops the service, saves the current database as `db_prod_prerollback_<timestamp>.sqlite3`, restores the chosen file and starts the service again.

Media (uploaded product images): answer `yes` to the media question in `rollback.bat` (asked only after a database restore), or copy the share's `media` folder back over `backend\media` by hand, which needs no service stop:

```bat
robocopy "\\hostserver\Technical Dep\Jad\BIM Nexus\media" C:\Projects\BIM-Release\backend\media /E
```

The media folder on the share is a running copy, not a dated snapshot: files deleted in the app stay on the share, and a file replaced in the app is replaced on the share at the next backup.

## Clearing test data (dev only)

`python manage.py clear_test_data` lists what it would delete; add `--apply` to delete it after copying the database to `db.backup-<time>.sqlite3` (git-ignored) next to it. It removes every stock unit, workflow record (receiving, delivery, reservation, issue, repair, client return, removal), client request, stock movement, signature and the edit history of those records. It keeps products, brands, categories, groups, suppliers, clients, employees, updaters, users, the quotation import and the history of clients, groups and updaters; `--include-upgrades` also removes client upgrade records. It refuses a database whose name contains "prod". Restore a backup by stopping the dev server and copying the file back over `db.sqlite3`.
