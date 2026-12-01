# Backlog: Done

Finished items moved out of `Backlog.md`, newest first, with their text unchanged.

Format: `area | item | type (bug / small fix / feature / UI) | status`

## Items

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
