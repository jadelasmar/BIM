# Tasklogger Client Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An "Update from Tasklogger" button on the Clients page that signs in to Tasklogger with the user's own login, reads the Lebanon companies, and updates BIM clients (name, Client ID, status flags) and creates new ones.

**Architecture:** A small stdlib HTTP client (`tasklogger_client.py`) logs in and fetches all companies. A pure planning step (`tasklogger_sync.py`) decides what each company does; an atomic apply step writes through `update_client` / `Client.objects.create`. One POST endpoint runs fetch, plan, apply and returns a summary; the React Clients page shows the button and the result.

**Tech Stack:** Django 6 + DRF, Python stdlib `urllib` and `http.cookiejar` (no new library; Handover says free tools only), React 19 + Tailwind v3.4.

**Spec:** [2026-12-22-tasklogger-client-sync-design.md](../specs/2026-12-22-tasklogger-client-sync-design.md)

## Global Constraints

- Only these Tasklogger fields are read or stored: company `id`, `client_id`, `business_name`, `is_closed`, `is_black_listed`. Never phones, emails, contacts.
- Silverlight = `business_name` starts with `***`. The leading `***` is removed from names.
- Match by `Client.tasklogger_id`; when no client has it, by Client ID (case-insensitive, `client_code`) among **active** clients; a match stores `tasklogger_id`.
- A changed name is applied only when Tasklogger's `business_name` differs from the stored `tasklogger_name`; the first sync of a client stores `tasklogger_name` and **does not rename**.
- Group is never read or changed. New clients get an empty Group.
- Status flags (`is_silverlight`, `is_closed`, `is_blacklisted`) follow Tasklogger in both directions.
- Every change to an existing client goes through `update_client(client, changed_by=user, ...)` (Convention 8). Never touch `ProductUnit.status`.
- New permission `sync_clients` in `constants.py`, checked with `_require_perm()`. `roles.py` already grants every non-delete stock permission to Administrator and IT Support, so no `roles.py` edit is needed; a test proves it.
- Credentials come from the environment (`TASKLOGGER_EMAIL`, `TASKLOGGER_PASSWORD`; defaults `TASKLOGGER_BRANCH_ID=bimpos.lb`, `TASKLOGGER_API_URL=https://api.tasklogger.io/api/v1`) read in `bim/settings.py` like the existing `os.environ.get` settings. The password is never logged, returned, or put in an error message.
- Never edit `BIM-Release`, never use port 8000. Dev server is 8001.
- No file over about 60 KB; frontend code goes in `pages/master-data/` and `utils/`.
- After the migration, run `migrate` on the dev database.

## Review Focus

- Login fails (wrong password, 2-step login, network down, timeout): the sync stops before any change, and the message never contains the password.
- A page of companies fails halfway: nothing is applied (fetch everything first, apply in one transaction).
- Two Tasklogger companies share one Client ID, or Client ID is blank: the first is used; a blank one creates a client without a Client ID; a repeat is listed, not created.
- A new Client ID or name already belongs to another client, or is longer than the field (Client ID 30, name 150): name clash gets the Client ID appended; a Client ID clash or too-long value is not applied and is listed.
- Business name is only `***` or empty: the company is skipped and listed.
- A merged-away (inactive) client still holds a `tasklogger_id`: the sync must update the kept client, not the inactive one.
- Running the sync twice in a row changes nothing the second time.

---

### Task 1: Model fields, permission, migration, merge hand-over

**Files:**
- Modify: `backend/apps/stock/models.py` (`Client`, ~line 231)
- Modify: `backend/apps/stock/constants.py` (near line 70)
- Modify: `backend/apps/stock/services.py` (`merge_clients`, ~line 3835)
- Create: `backend/apps/stock/migrations/0057_client_tasklogger_sync.py` (generated; check the next free number)
- Test: `backend/apps/stock/tests/test_tasklogger_sync.py` (new; later tasks add to it)

**Interfaces:**
- Produces: `Client.tasklogger_id` (`PositiveIntegerField`, null/blank, unique when set), `Client.tasklogger_name` (`CharField(max_length=200, blank=True, default="")`), `constants.SYNC_CLIENTS = f"{APP_LABEL}.sync_clients"`, Meta permission `("sync_clients", "Can update clients from Tasklogger")`.

- [ ] **Step 1: Write failing tests** in `test_tasklogger_sync.py`: `test_fields_default_empty` (new client has `tasklogger_id is None`, `tasklogger_name == ""`); `test_merge_hands_tasklogger_id_to_kept_client` (source has `tasklogger_id=9278`, target has none; after `merge_clients(source, target)` target has 9278 and source has `None`); `test_merge_keeps_target_tasklogger_id` (both have one: target keeps its own, source set to `None`); `test_admin_and_it_support_get_sync_clients` (after `prepare_bimpos_groups()`, both groups contain `sync_clients`, Viewer does not).
- [ ] **Step 2:** Run `python manage.py test apps.stock.tests.test_tasklogger_sync` from `backend/`. Expected: FAIL (fields missing).
- [ ] **Step 3:** Add the two fields, the Meta permission and `SYNC_CLIENTS`. In `merge_clients`, after the Client ID hand-over, move `tasklogger_id` (and `tasklogger_name`) the same way: set the source's to `None` / `""` first and save, then give them to the target only if the target has none.
- [ ] **Step 4:** `python manage.py makemigrations stock -n client_tasklogger_sync`, then `python manage.py migrate` (dev database). Run the test module: PASS.
- [ ] **Step 5: Commit** `git add` the five files; message `Clients: Tasklogger id/name fields and sync_clients permission`.

### Task 2: Tasklogger HTTP client

**Files:**
- Create: `backend/apps/stock/tasklogger_client.py`
- Modify: `backend/bim/settings.py` (the five `TASKLOGGER_*` settings)
- Test: `backend/apps/stock/tests/test_tasklogger_sync.py`

**Interfaces:**
- Produces: `class TaskloggerError(Exception)` (message safe to show the user); `fetch_companies() -> list[dict]` where each dict is `{"id": int, "client_id": str, "business_name": str, "is_closed": bool, "is_black_listed": bool}` for every open and closed company of the configured branches. Everything else in the response is dropped here.
- Internal: `_login(opener) -> None`, `_get_json(opener, path, params) -> dict`; a module-level `opener_factory` that tests replace.

- [ ] **Step 1: Spike (no commit of credentials):** open `https://tasklogger.io/auth/login` in Playwright (do not type credentials; the user logs in themselves) and read the login form's field names, then the response headers/cookies of `POST /users/authenticate` after the user logs in, to learn the body field names and whether the session is a cookie or a token. Do NOT read or copy the request body, token or password into any file or message. Write the finding into the module docstring.
- [ ] **Step 2: Write failing tests** with a fake opener (no network): `test_fetch_walks_all_pages_open_and_closed` (fake serves `page=1 hasMore=true`, `page=2 hasMore=false` for each status; result has every row, only the five fields); `test_missing_credentials_raises_before_any_request`; `test_bad_login_raises_tasklogger_error_without_password` (the fake returns 401; assert the password string is not in `str(error)`); `test_unexpected_response_shape_raises`; `test_timeout_raises_tasklogger_error`.
- [ ] **Step 3:** Run the tests: FAIL. Implement `fetch_companies` with `urllib.request` + `http.cookiejar`, a 20-second timeout per request, `pageSize=200`, the query `status=<open|closed>&selectedBranchIds=<ids>&paged=1&page=<n>`, looping while `hasMore`. Convert every `urllib`/JSON failure into `TaskloggerError` with a generic message (never include the request body or headers).
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5: Commit** `Tasklogger client: login and fetch all companies (no credentials in code)`.

### Task 3: Sync logic

**Files:**
- Create: `backend/apps/stock/tasklogger_sync.py`
- Test: `backend/apps/stock/tests/test_tasklogger_sync.py`

**Interfaces:**
- Consumes: `fetch_companies()` row shape from Task 2; `update_client(client, changed_by=None, **changes)`; `Client` fields from Task 1.
- Produces: `clean_name(business_name: str) -> str` (strip leading `***`, collapse spaces); `plan_sync(companies: list[dict]) -> dict` (reads the database, writes nothing) returning `{"update": [(client, changes)], "create": [values], "unchanged": int, "conflicts": [str], "skipped": [str], "missing": [str]}`; `apply_sync(plan, changed_by) -> None` (`@transaction.atomic`); `run_sync(changed_by) -> dict` (fetch, plan, apply, return the summary dict the API sends: counts plus the lists `created`, `renamed` as `(old, new)`, `client_id_changed` as `(name, old, new)`, `conflicts`, `skipped`, `missing`).

- [ ] **Step 1: Write failing tests** (build `Client` rows and plain company dicts, no network), one per rule:
  `test_first_sync_stores_ids_and_flags_without_renaming` (client "Aal Yamin - Mini" with code AAL237; company id 9278, business_name "***Aal Yamin", client_id AAL237 → name unchanged, `tasklogger_id=9278`, `tasklogger_name="***Aal Yamin"`, `is_silverlight=True`);
  `test_client_id_change_follows_tasklogger` (client has `tasklogger_id=9278`, code AAL237; company now has `client_id="AAL999"` → code updated);
  `test_name_changes_only_when_tasklogger_name_changed` (stored `tasklogger_name` equal to the company's → hand-edited name kept; different → name becomes `clean_name(new)`);
  `test_flags_follow_both_ways` (client closed in BIM, company open → `is_closed=False`);
  `test_new_company_created_with_empty_group` (values: cleaned name, code, flags, ids; `group == ""`);
  `test_name_clash_appends_client_id`; `test_client_id_clash_is_listed_not_applied`; `test_too_long_name_or_code_is_listed`;
  `test_only_stars_name_is_skipped`; `test_blank_client_id_creates_client_without_code`; `test_repeated_client_id_second_listed`;
  `test_inactive_client_is_never_matched` (inactive client holding the same code → company creates/links the active one, inactive untouched);
  `test_missing_clients_listed_not_changed` (client with a `tasklogger_id` absent from the fetch);
  `test_second_run_changes_nothing`; `test_changes_are_logged_in_record_history` (a `RecordChange` row with `changed_by` the user exists for a changed flag); `test_failure_while_applying_changes_nothing` (force an error on the last company, assert no earlier change persisted).
- [ ] **Step 2:** Run: FAIL.
- [ ] **Step 3:** Implement the functions above in `tasklogger_sync.py`. Matching order: `tasklogger_id` → active client with the same `client_code` (case-insensitive, non-blank). Respect `Client._meta.get_field("name").max_length` and `client_code` max length. `run_sync` lets `TaskloggerError` propagate before any write.
- [ ] **Step 4:** Tests PASS; also run `apps.stock.tests.test_client_merge` and `apps.stock.tests.test_clients` (unchanged behavior).
- [ ] **Step 5: Commit** `Clients: Tasklogger sync plan and apply (match by Tasklogger id, log every change)`.

### Task 4: API endpoint and page data

**Files:**
- Modify: `backend/apps/stock/api_views.py` (new `ClientTasklogerSyncAPIView` near `ClientMergeAPIView`, ~line 2058)
- Modify: `backend/apps/stock/api_urls.py` (one `path("clients/tasklogger-sync/", ...)`, name `client-tasklogger-sync`, placed before any `clients/<int:pk>/` route)
- Modify: `backend/apps/core/views.py` (`canSyncClients` permission flag near line 286; `clientTaskloggerSync` API path near line 352)
- Test: `backend/apps/stock/tests/test_tasklogger_sync.py`

**Interfaces:**
- Consumes: `run_sync(changed_by)` and `TaskloggerError` from Tasks 2 and 3.
- Produces: `POST /api/stock/clients/tasklogger-sync/` → 200 with the `run_sync` summary; 403 without `sync_clients`; 502 `{"detail": <TaskloggerError text>}` on Tasklogger failure; GET not allowed. Page data: `permissions.canSyncClients`, `api.clientTaskloggerSync`.

- [ ] **Step 1: Write failing tests** (patch `fetch_companies` in `tasklogger_sync`): `test_sync_requires_permission` (Viewer user → 403, nothing changed); `test_sync_returns_summary_and_changes_clients`; `test_tasklogger_error_returns_502_and_changes_nothing`; `test_get_is_not_allowed`; `test_page_data_carries_flag_and_path` (Administrator's page data has `canSyncClients` true; Viewer's false).
- [ ] **Step 2:** Run: FAIL.
- [ ] **Step 3:** Implement the view (`permission_classes = (permissions.IsAuthenticated,)`, `_require_perm(request.user, stock_constants.SYNC_CLIENTS)`, map `TaskloggerError` to a 502 `Response`), the URL, and the two page-data entries.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5: Commit** `Clients: Tasklogger sync endpoint and page data`.

### Task 5: Button and result panel

**Files:**
- Modify: `frontend/src/pages/master-data/MasterDataListPage.jsx` (header buttons, ~line 81)
- Create: `frontend/src/pages/master-data/TaskloggerSyncPanel.jsx` (button, loading state, result)
- Test: existing source tests in `backend/apps/stock/tests/` that read by name; add `test_clients_page_has_tasklogger_sync` to `test_tasklogger_sync.py` using `react_declarations("TaskloggerSyncPanel")` asserting it posts to `data.api.clientTaskloggerSync` with the `X-CSRFToken` header.

**Interfaces:**
- Consumes: `data.permissions.canSyncClients`, `data.api.clientTaskloggerSync`, `data.csrfToken`; the JSON summary from Task 4.
- Produces: `TaskloggerSyncPanel({ data, onDone })` where `onDone` reloads the client list.

- [ ] **Step 1:** Write the source test; run: FAIL.
- [ ] **Step 2:** Build the panel with existing parts (`Button`, `Card`, `Badge`, `EmptyState` from `components/ui/`; follow `docs/DesignSystem.md`; use the `frontend-design` plugin only for the layout of the result): a button "Update from Tasklogger" (outline variant, with a spinner and disabled while running), then a result card with counts (Updated, Created, Unchanged) and collapsible lists: Created ("needs a Group"), Renamed, Client ID changed, Conflicts, Skipped, Missing from Tasklogger. A 502 shows the server's message in an error banner. Show it only when `canSyncClients`. Render it from the Clients branch (`isClients`) of `MasterDataListPage.jsx`, beside "Find duplicates"; call the page's reload after a successful run.
- [ ] **Step 3:** `npm run build` in `frontend/`: succeeds; source test PASS.
- [ ] **Step 4:** Verify in the browser with Playwright on `http://127.0.0.1:8001/` (the user logs in): button visible for an Administrator, hidden for a Viewer; one real run against Tasklogger once the user has put `TASKLOGGER_EMAIL` / `TASKLOGGER_PASSWORD` in `backend/.env` (the user edits that file; do not read it); the result panel lists sensible numbers; running it twice shows 0 changes.
- [ ] **Step 5: Commit** `Clients: Update from Tasklogger button and result panel`.

### Task 6: Docs and full suite

**Files:**
- Modify: `docs/Backend.md` (Clients section, line ~103), `docs/Database.md` (Client fields), `docs/Frontend.md`, `docs/CodeMap.md`, `docs/Development.md` (the `.env` settings, how the button works), `docs/Handover.md` (item 4 "Monthly Tasklogger refresh": now the button), `docs/Backlog.md` if an entry exists.

- [ ] **Step 1:** Update the docs listed above (what the sync matches on, what it never touches, the five settings, the 502 behaviour).
- [ ] **Step 2:** Run the full suite once before pushing (CLAUDE.md "Agent verification": `collectstatic` first, then the parallel run); all PASS.
- [ ] **Step 3: Commit** `Docs: Tasklogger client sync`. Do not push or deploy unless the user asks.

---

## Self-review

- Spec coverage: matching (T1, T3), rules (T3), result summary (T3, T5), permission (T1, T4), credentials via environment (T2), atomic and failure behaviour (T2, T3), docs (T6). Non-goals (no phones, no Group, no deletion, no scheduling) are enforced by the field list in T2 and the tests in T3.
- Types: `fetch_companies` row keys (T2) are the keys `plan_sync` reads (T3); `run_sync` summary keys (T3) are what the panel renders (T5); settings names are identical in the Global Constraints and T2.

## Rulings during execution

- Task 2: Tasklogger's sign-in uses an **email** (not a username) and a two-step flow: `GET branches/account/<Branch ID>` gives the numeric branch id, then `POST users/login {email, password, rememberMe, branchId}` sets a session cookie (read from the site's public JavaScript). Settings are `TASKLOGGER_EMAIL`, `TASKLOGGER_PASSWORD`, `TASKLOGGER_BRANCH_ID` (default `bimpos.lb`), `TASKLOGGER_API_URL`. `TASKLOGGER_BRANCH_IDS` is dropped: the companies are fetched for the looked-up branch id (60 for bimpos.lb). Closed companies are `status=closed` (confirmed from the site's own filter). Cost if wrong: the first live run shows a clear error and changes nothing.
- Setup: work happens on `main` (the project's convention, nothing pushed), not in a worktree.
