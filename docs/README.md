# BIM Nexus Documentation

BIM Nexus is an internal IT operations platform built for BIMPOS. The current implemented business area is Inventory: product definitions, physical stock units, stock entry, deliveries, and operational visibility.

These docs describe the current codebase and are the source of truth for future development.

## Which docs to read

Find your task and read only the docs on that row, going to the named section where there is one. A task that spans rows reads each of them.

| Task | Read |
|---|---|
| Backend workflow: services, API, permissions, record history | [Backend](Backend.md) |
| UI page or component | [Frontend](Frontend.md), [Design System](DesignSystem.md); to find the file, [Code Map: Frontend](CodeMap.md#frontend) |
| Schema change or migration | [Database](Database.md), [Backend: Domain model](Backend.md#domain-model) |
| New module or record type | [Backend: Extending the stock app](Backend.md#extending-the-stock-app), [Code Map](CodeMap.md) |
| Global search | [Backend: Extending the stock app](Backend.md#extending-the-stock-app), [Frontend: Clickable rows](Frontend.md#clickable-rows-and-references) |
| Command Center and dashboard cards | [Backend: Extending the stock app](Backend.md#extending-the-stock-app) |
| Printing and signatures | [Backend: Record signatures](Backend.md#record-signatures), [Frontend: Signatures and printable notes](Frontend.md#signatures-and-printable-notes) |
| Client versions and upgrades | [Backend](Backend.md#client-versions-and-upgrades), [Frontend](Frontend.md#client-versions-and-upgrades) |
| Client requests | [Backend](Backend.md#client-requests), [Frontend](Frontend.md#client-requests) |
| Quotation import from email | [Backend](Backend.md#quotation-import-from-email), [Frontend](Frontend.md#incoming-quotations), [Development](Development.md#quotation-import-production-only) |
| Generic (no-serial) units | [Backend](Backend.md#generic-no-serial-units), [Frontend](Frontend.md#generic-no-serial-units-in-the-ui) |
| Tests, local setup, tooling, UI checks | [Development](Development.md) |
| Deploy and ops: release, backups, rollback | [Development: Deployment Notes](Development.md#deployment-notes) |
| Office testing pass | [Office Testing](OfficeTesting.md) |
| Finding where code lives | [Code Map](CodeMap.md) |
| App structure, routing, build pipeline | [Architecture](Architecture.md) |
| Code style | [Coding Standards](CodingStandards.md) |
| Priorities and the day-to-day list | [Backlog](Backlog.md), [Roadmap](Roadmap.md) |

[BacklogDone](BacklogDone.md) is the archive of finished backlog items; read it only to look up past work.
