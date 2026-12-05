# Repository Guidelines

Every rule in [CLAUDE.md](CLAUDE.md) applies to all agents, whichever tool you are: read it first, then the docs that the routing table in `docs/README.md` names for the task. Inspect the implementation before editing. This file holds only what `CLAUDE.md` does not.

## Project Identity

BIM Nexus is an internal IT operations platform, not an accounting ERP. It manages stock, products, assets, records, movement history, suppliers, clients, documents, and tracking.

## Inventory Domain Rules

Products define item information. Product units represent physical stock. Stock changes through receiving, delivery, temporary issue, damage, return, reservation, or internal movement. Records are operational, not financial invoices. Use `RCV-YYYY-####` and `DLV-YYYY-####`.

## Build, Test, And Development

Backend commands from `backend/`:

```powershell
python manage.py migrate
python manage.py runserver 8001  # dev; 8000 is production
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test --parallel
```

Frontend commands from `frontend/`:

```powershell
npm install
npm run dev
npm run build
```

Run `git diff --check` before finishing.

## Coding Style

Preserve architecture. Avoid unnecessary migrations, duplicate code, and renames unless required. Prefer readable code.

Django: keep `backend/bim/` configuration-only; soft delete uses `isactive`; SKU is auto-generated; app labels stay `bim_stock` and `bim_accounts`; admin must stay readable; keep SQL Anywhere compatibility in mind.

React: keep `App.jsx` lightweight, support dark/light modes, use `constants/icons.js`, `statusStyles.js`, and `utils/formatters.js`.

## VS Code / Tooling

Recommended VS Code extensions are listed in `.vscode/extensions.json`.

When adding or changing tooling, linters, formatters, frontend framework settings, backend development tools, or database tools:

- Update `.vscode/extensions.json` if an extension becomes required.
- Update `docs/Development.md`.
- Do not assume a tool is installed unless it is documented.

## Pull Requests

Include a description, UI screenshots, migration notes, docs updated, and commands run.

## Agent Behaviour

Preserve user edits. Ask before destructive operations. Do not invent structure, remove features, hardcode model/API data, add accounting behavior, or leave docs outdated.

At the end of every task, summarize files changed, docs updated, checks run, results, and recommended next step.
