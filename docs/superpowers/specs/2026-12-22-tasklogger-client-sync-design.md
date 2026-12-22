# Tasklogger client sync: design

Approved by the user on 2026-12-22 (with the amendment under "Matching").

## Intent
Keep BIM's clients in step with Tasklogger's Lebanon companies (branch 60) from one button, instead of hand-made CSV exports. The user clicks "Update from Tasklogger" on the Clients page; BIM signs in to Tasklogger with the user's own login, reads the companies, and updates BIM.

## Goals
- One click, no file handling.
- Fields used: company name, Client ID, status (Closed, Blacklisted, Silverlight = business name starts with `***`).
- Follow Tasklogger when a company's Client ID or name changes there.
- Create companies BIM does not have yet.

## Non-goals
- Phones, emails, contacts, licences, maintenance, logs: never fetched or stored.
- No Group changes: Group is assigned by hand (it identifies the clients). New clients get none.
- No deleting or deactivating clients that vanished from Tasklogger (they are listed in the result).
- No scheduling: the button is the only trigger.

## Anti-goals
- The first run must not rename the ~2,648 hand-reviewed clients ("Brand - Branch" names) to Tasklogger's raw names.
- No password in git, in logs, in the result, or in the database.

## Approaches considered
- **A. Stored login (chosen by the user).** Username and password in a server-side setting outside git. One click.
- B. Password typed each click; C. bookmarklet plus upload page (the older plan). Not chosen: the user wants a single click and accepted the storage trade-off.

## Matching (amended)
The Client ID can change in Tasklogger, so it cannot be the key. The key is Tasklogger's own company `id`.
- New field `Client.tasklogger_id` (nullable integer, unique when set).
- New field `Client.tasklogger_name` (the business name last seen in Tasklogger, raw, for detecting a change).
- A company is matched by `tasklogger_id`; when no client has it yet, by Client ID (case-insensitive), and the match stores `tasklogger_id` (this links all existing imported clients on the first run).
- Neither field is user-editable; they are sync bookkeeping, outside the record-history fields.

## Rules per company
- **Existing client, first time seen** (no `tasklogger_name` yet): store `tasklogger_id` and `tasklogger_name`; set the three status flags from Tasklogger; fix the Client ID if it differs. Do NOT rename.
- **Existing client, later runs:** flags follow Tasklogger both ways. Client ID follows when it changed. Name follows only when Tasklogger's business name changed since `tasklogger_name`; the new name is the business name without the leading `***`, trimmed. A user's hand-edited name is otherwise left alone.
- **Conflicts** (new Client ID already owned by another client, or new name already taken): the name gets the Client ID appended when it is a name clash; a Client ID clash is not applied and is listed in the result. Nothing is half-applied for that company.
- **New company** (no client by `tasklogger_id` or Client ID): create with the cleaned name, Client ID, flags, `tasklogger_id`, `tasklogger_name`, empty Group; listed in the result as "needs review".
- **In BIM with a Tasklogger id but gone from Tasklogger:** untouched, listed.
- Every change to an existing client goes through `update_client(...)` so it is logged in record history with the clicking user as `changed_by`.

## Result shown after the click
Counts (updated, created, unchanged, problems) plus lists: created, renamed, Client ID changed, conflicts, missing from Tasklogger.

## Constraints
- New permission `sync_clients` in `constants.py`, then `roles.py` for Administrator and IT Support; checked with `_require_perm()`.
- Tasklogger login: `POST api.tasklogger.io/api/v1/users/authenticate` (Branch ID `bim`), then `GET /api/v1/companies?status=open|closed&selectedBranchIds=60&page=&pageSize=&paged=1` until `hasMore` is false. Settings read from environment, never logged.
- The Tasklogger API is not official (no API key): a failed login or an unexpected response stops the sync before any change and shows a clear error.
- The sync runs in one transaction, so a failure leaves BIM unchanged.
- Docs: Backend.md, Database.md, Frontend.md, CodeMap.md, Development.md.

## Left to the builder
Module and file names, the API route name, the exact layout of the result panel, test fixtures (fake Tasklogger responses, no network).

## Calls made (not discussed with the user)
- A changed name is applied as the business name minus `***`, not re-run through the old "Brand - Branch" naming rules.
- Flags are synced both ways (a reopened company loses Closed).
