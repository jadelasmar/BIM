# Split AppRouter.jsx Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split `frontend/src/routes/AppRouter.jsx` into page, component and helper files with no behaviour change.

**Architecture:** A throwaway Node script (kept in the session scratchpad, not committed) regenerates files from the original router by top-level declaration, computing imports with `@babel/traverse`. Tests are repointed first, against the unsplit file, so they prove the same thing before and after.

**Tech Stack:** React 19, Vite 8, Django test runner.

**Spec:** `docs/superpowers/specs/2026-12-02-split-approuter-design.md`

## Global Constraints

- Pure move: identical JSX, logic, class names and text. Only imports and exports are added. No renames unless names collide.
- No file over about 60 KB. No `React.lazy`. No new dependencies.
- No `frontend/src/lib/` (git ignores it).
- Source-assertion count is the same before and after; none removed or weakened.
- CRLF in the working tree, as the existing sources.
- Branch `refactor/split-approuter`; one commit per area; fast-forward into `main` and push when green. Never deploy.

## Review Focus

- A missing import: the build passes and the page throws `ReferenceError` when rendered.
- A branch only some data reaches (modal, edit panel, empty state, print preview) uses an unimported name: the binding check must cover it, because a smoke test will not.
- A top-level constant built from an imported value inside an import cycle: blank app on load.
- A test slice that silently stops covering a declaration it used to cover.
- A new folder swallowed by `.gitignore`.

---

### Task 1: Tests read declarations, not slices

**Files:** Modify `backend/apps/stock/tests/helpers.py`, `test_frontend_source.py`, `test_dashboard.py`, `test_generic_serials.py`, `test_issues.py`, `test_products.py`, `test_upgrades.py`

**Interfaces:** Produces `react_app_source() -> str` and `react_declarations(*names: str) -> str` (raises on an unknown or duplicated name).

- [ ] Count source assertions with an AST script and record the number.
- [ ] Run the six modules on the unchanged router: all pass.
- [ ] Add the two helpers; replace each slice with the declarations it covered.
- [ ] Run the six modules: all pass. Recount: same number.
- [ ] Commit `Tests: read React source by declaration, ready for the AppRouter split`

### Task 2: Move script and shared helpers

**Files:** Create `frontend/src/utils/{recordStatus,clientRequests,apiErrors,navigation,upgrades}.js`, `frontend/src/hooks/useUpgradeResource.js`

**Interfaces:** Produces `split.cjs <areas...>` in the scratchpad: module map keyed by path, regenerates from the saved original, verifies declarations, bindings, cycles and layering.

- [ ] Record baseline build output (file names and sizes).
- [ ] Write `split.cjs`; run for `helpers`; checks pass; `npm run build` passes.
- [ ] Run affected tests; commit.

### Tasks 3 to 8: one area each

Each: run `split.cjs` with the areas so far, `npm run build`, `collectstatic`, the six test modules, commit.

- [ ] 3 shared components (`components/**`)
- [ ] 4 command-center, admin, system, master-data
- [ ] 5 inventory and stock-entry
- [ ] 6 operations hub, pending, receiving, deliveries, reservations
- [ ] 7 issues, repairs, removals, client-returns
- [ ] 8 upgrades, updaters, client-requests; `AppRouter.jsx` is now routes and lookup only

### Task 9: Docs

**Files:** Modify `CLAUDE.md` (convention 4), `docs/{Frontend,CodeMap,README,Architecture,Backend,DesignSystem,Backlog,BacklogDone}.md`, the comment in `backend/apps/stock/models.py`

- [ ] Replace every statement that code lives in `AppRouter.jsx`; add the Backlog items; commit.

### Task 10: Verify, merge, push

- [ ] Full suite `python manage.py test --parallel`; `git diff --check main`.
- [ ] Restart the dev server on 8001; Playwright smoke test per the spec; fix anything found.
- [ ] `git checkout main && git merge --ff-only refactor/split-approuter && git push`
