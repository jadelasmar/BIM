# Backlog: Done

Finished items moved out of `Backlog.md`, newest first, with their text unchanged.

Format: `area | item | type (bug / small fix / feature / UI) | status`

## Items

- Clients | Merge duplicate clients: El Moda / ElModa Sportswear, LU / Lebanese University Cafeteria, LU Cafeteria (3), Molly Churros / Churross, The White / Whitee, The Jungle | small fix | done: Clients list > Find duplicates (`/clients/merge/`) lists candidate pairs, merges one into the other (records move, the other stays inactive with a note) or dismisses the pair
- Orders | Board columns are a fixed 240px and never stretch; an empty column collapses to a 48px strip with its header on its side, so all six show at 1366px while three or more are empty; a fuller board scrolls sideways. Phone tabs unchanged | UI | done
- Orders | Every step panel lists the lines it applies to ("1 × HPE ProLiant, to order"; "1 × Xprinter, already reserved"): Ask for PO, Record PO, Order, Send to accounting, Record invoice (Receive and Deliver already listed theirs) | UI | done
- Client requests | After a fall back below Received, the kept accounting and invoice fields no longer show in Edit Details or the stage track until the request is received again (`readyStageValue`) | bug | done
- Orders | "Days here" for a request refilled into Sent to accounting or Invoiced counts from the refill (the later of the stage date and the received date), not the old stage date | bug | done
- Command Center | Recent Activity dated a reservation by its UTC day, so one made just after local midnight showed the day before (and the dashboard ordering test failed between 00:00 and 02:00); it now uses the local day | bug | done
- Clients | Groups: 1,380 of 1,632 are single-client (dev, 2026-12-16); the import takes Group from Tasklogger's `company` column (cleaned of SAL/SARL/MOF), which is often the legal owner, not the brand (e.g. Group "Names Matter" for Forty Licks Tavern). Decide whether to re-group by hand or from business_name | feature | done: the import leaves a one-client Group blank (decision 2026-12-16); `--groups-report` lists the Groups with 2+ clients for hand review; the import also puts the Tasklogger company in new clients' notes
- Clients | Clients page Group filter is searchable (`SearchableCreatableSelect`, all groups listed, "All groups" entry) | small fix | done
- Clients | Updater rollout tick-list searches name, Client ID and Group with the picker's shared `filterClients` | small fix | done
- Clients | Client picker shows Create unless the text is an existing client's exact name (open or closed) or looks like a Client ID | small fix | done
- Clients | Security review of the Tasklogger import and the picker search (input handling, import-tasklogger.ps1, backup before -Apply, no phones/emails/contacts stored) | review | done: no clear bugs; notes: import reads only 6 named columns, imports/ and backend/backups/ are gitignored, -Apply makes an integrity-checked online backup first, review CSVs opened in Excel could run a leading =/+/-/@ cell as a formula (not fixed), a closed row's Group from closed-names.csv is not length-checked (longest on dev is 107 of 150)
- Clients | Import Lebanon companies from Tasklogger with Client ID, Silverlight, Closed and Blacklisted markers | feature | done
- Frontend | Split AppRouter.jsx into page and shared component files | refactor | done
- Deployment | rollback.ps1 asks the media restore question only after a database restore | small fix | done (not yet run on the server)
- Deployment | Backup status row on the Command Center goes red after 15 hours without an OK instead of 14 | small fix | done
- Operations | A reservation, receiving or delivery linked to a client request shows a link back to the request on its detail page | small fix | done
- Operations | A reservation linked to a client request cannot change its client or party (refused, naming the request); the party-change resync was removed | small fix | done
- Operations | Client Requests: the expected date at the Ordered stage is optional; overdue only applies when it is set (a saved date cannot be cleared except by Step Back) | small fix | done
- Inventory | Product page Movements tab and history stop at the newest 50 movements, so the count reads 50 for busy products (found 2026-12-01) | small fix | done (movements API takes `limit`/`offset`; tab shows the true total and Load more)
- UI | Inventory > Products: the search bar is squashed to about 98px between 1280px and 1440px wide, and the product count spills out of the toolbar (found 2026-12-01) | small fix | done (checked at 1280, 1440, 1920 and 390)
- Deployment | Launcher checks accept DJANGO_DEBUG=y or ok (Django reads both as true), and a missing DJANGO_DEBUG line lets backend\.env supply it (found 2026-12-01) | small fix | done (only true/false/1/0, required in .env.production, launcher sets BIM_SKIP_DOTENV; run_production.py also never prints env values; not yet run on the server)
- Tooling | Token housekeeping: tests split by area, slimmer CLAUDE.md, docs routing table, backlog archive, deny reads of generated files | small fix | done
- Operations | Client Requests: track a client request from email to PO, order, receiving and delivery | feature | done
- Operations | Assigned To lists accounts still waiting for password setup (pending-... usernames); decide whether to hide them | small fix | done
- Operations | Upgraded card on Client Upgrades says "clients already upgraded" but counts upgrade records | small fix | done
- Operations | The single Add Client Upgrade form allows a second record for the same client and updater (only the rollout skips them) | small fix | done
- UI | Search bars on other list pages (for example Clients) are squashed to about 22px at phone width | small fix | done
- Operations | Client upgrades: updaters catalogue, rollout planning, schedule, calendar reminders, grouped UI | feature | done
- UI | Receive Stock product line: the serial box overflows its card around 1600px width (fine at 1920px) | small fix | done
- Operations | Permanently assigned items stay in Pending Actions and the open-assignment counts forever; decide whether only dated assignments are pending | small fix | done
- Inventory | Product page Receiving and Deliveries tabs show 0 and "Coming later" even when the product has records | feature | done
- Inventory | Movement History and the Unit Journey picker still show the made-up serial of a generic unit | small fix | done
- Inventory | Show the client or employee in unit lists and movements; every status as a filter chip on Stock Units and the product page | small fix | done
- Operations | Receive stock directly assigned to an office employee; assign from internal reservation | feature | done
- Inventory | Search shows available count; Stock Units defaults to Available with status chips and serial copy | small fix | done
- Operations | Client return and repair header edits have no rollback test (covered only by the atomic guard) | small fix | done
- Deployment | rollback.ps1 restores only the database; media restore from the share is a manual robocopy | small fix | done (copy tested on temp folders; rollback.ps1 itself not run)
- Deployment | Nobody is told when the scheduled backup fails; show last backup status to admins or alert on failure | feature | done (Command Center, administrators only; no email; not yet seen with the production log)
- Deployment | deploy.ps1 should run the launcher's config checks before pulling or restarting, so a bad .env.production stops the deploy instead of taking the site down | small fix | done (not yet run on the server; applies from the second deploy after 2026-12-01)
- Operations | Delivery search matches delivery/invoice number but not client name | small fix | done
- UI | Light theme: hardcoded dark colours made text unreadable (global search dropdown and others) | bug | done
- Operations | Digital signature and printable Receiving / Delivery / Issue / Client Return notes | feature | done (Viewer UI check waived: tests prove the API refuses Viewers)
- Operations | Generic (auto-serial) units picked by quantity, oldest first; real serials still picked one by one | feature | done
- UI | Records and references not clickable everywhere (Receiving list had no link at all) | bug | done
