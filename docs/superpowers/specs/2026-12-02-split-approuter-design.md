# Split AppRouter.jsx

## Intent

`frontend/src/routes/AppRouter.jsx` (about 700 KB, 16,777 lines, 269 top-level declarations) holds every page. Split it into small files so a change reads and touches only the code it concerns. This replaces CLAUDE.md convention 4 on purpose.

## Goals

- `AppRouter.jsx` keeps only the route table and the page lookup.
- Pages in `frontend/src/pages/<area>/`, one page or a few closely related pages per file.
- Anything used by more than one area in `components/`, `utils/` or `hooks/`.
- No file over about 60 KB.

## Non-goals and anti-goals

- No behaviour, JSX, logic, class name or text change. No renames.
- No `React.lazy` or code splitting (follow-up in the Backlog).
- No new dependencies, no tidying while moving.
- A test that passes only because it now reads less, or more, than it meant to is a failure.

## Constraints

- A Vite build does not fail on a missing import (it becomes a runtime `ReferenceError`), so the move needs its own binding check.
- Backend tests slice the router source between function names, which assumes one file and one order.
- `.gitignore` has a bare `lib/` rule: a `frontend/src/lib/` folder would not be committed.
- `uiRegistry.js`, `statusStyles.js` and `ui_config.py` do not move.

## Approaches

**Moving the code**
1. *Script that generates every file from the original by top-level declaration (chosen).* Uses `@babel/parser` and `traverse`, already installed for the Vite React plugin, so imports come from real binding analysis and each declaration can be compared byte for byte.
2. Edit by hand. Rejected: 700 KB, and import mistakes only show at runtime.

**Keeping the tests' meaning**
1. A helper that rebuilds a virtual single file from a recorded declaration order. Tests barely change, but the order list is a permanent fiction new code has to fit.
2. *A helper that returns named top-level declarations from wherever they live (chosen).* Each slice becomes the list of declarations it covered. Survives later moves.
3. Point each test at one file and keep its slicing. Rejected: slices that cross areas change meaning silently.

## Design

- `components/`: `common/` (display pieces, forms, links and rows, searchable select, record history), `layout/` (shell), `search/`, `dashboard/`, `stock/` (unit pickers, generic units), `party/`, `product/`, `print/`, `signature/`, `upgrades/`, `client-requests/`.
- `utils/`: record status labels, client request constants, API errors, navigation, upgrade helpers. `hooks/useUpgradeResource.js`.
- `pages/`: `command-center/`, `inventory/`, `stock-entry/` (Receive Stock and Add Unit share one page), `operations/` (hub, pending, one folder per workflow, upgrades, updaters, client-requests), `master-data/` (suppliers and clients are one generic page pair), `admin/`, `system/`, `auth/` (unchanged).
- Dependency direction: `pages` may import `components`, `utils`, `hooks`; those never import `pages`. No import cycles.

**Tests** (`backend/apps/stock/tests/helpers.py`)
- `react_app_source()`: every `.js`/`.jsx` under `frontend/src`, for whole-app assertions.
- `react_declarations(*names)`: the named top-level declarations, for what used to be a slice.
- Assertions about the route table keep reading `AppRouter.jsx`.
- Assertion lines and their strings stay as they are; the count matches before and after. A slice keeps the exact declarations it covered. Where a slice ran across many unrelated areas and only `assertIn` reads it, it narrows to the page the test is about, which is stricter.

## Verification

- Script checks: every declaration present exactly once with identical text; no unresolved identifier that the original did not have; no cycles; no `components`/`utils`/`hooks` import from `pages`.
- `npm run build` after each area; built CSS identical to the baseline.
- Affected tests per commit, full suite before merge, `git diff --check`.
- Playwright: every route in dark theme; Command Center, a list, a detail, a create form and global search in light theme; no console errors.
