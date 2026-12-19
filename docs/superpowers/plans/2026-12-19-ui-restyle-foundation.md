# UI Restyle Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every existing BIM Nexus page the approved "B Modern" look (neutral black and warm off-white themes, Geist type, soft cards, pill chips, grouped sidebar, sticky top bar with Ctrl K search) without changing behaviour.

**Architecture:** The app already routes colour through CSS variables in `frontend/src/styles.css` and Tailwind tokens (`nexus-*`, `rounded-control`, `rounded-panel`), so the look changes mostly in tokens and in six shared pieces (`Card` via `.bim-surface`, `Button`, `Input`, `Badge`, `Shell`, `GlobalSearch`). Pages inherit it; only panel wrappers with a hard-coded `rounded-lg` and the Command Center KPI tiles need a sweep.

**Tech Stack:** React 19, Vite 8, Tailwind v3.4 (no v4 syntax), Django test runner (source-reading tests in `backend/apps/stock/tests/`).

**Spec:** `docs/superpowers/specs/2026-12-19-ordering-and-ui-overhaul-design.md` (section "Visual design"). Out of scope here, each gets its own plan later: segmented progress bars and initial avatars (Orders board and lists), trend lines on tiles (need real data), Upgrades week view, Serial lookup page, the Needs-action dashboard list, the Ctrl K *palette* of actions (this plan only adds the Ctrl K shortcut to the existing search), share messages, quotation import, dead-code cleanup.

## Global Constraints

- Dark default, **neutral black, no warm tint**: page `#101011`, surface `#18181a`, raised `#1f1f22`, lines `#2a2a2e` / `#38383d`, text `#f5f5f6`, secondary `#b0b0b8`, muted `#80808a` (spec values, verbatim).
- Light: page `#f6f5f2`, surface `#ffffff`, raised `#faf9f7`, line `#e8e5df` / `#d9d5cc`, text `#17130d`.
- Orange `#ff9b23` is the only strong colour. Green, red, blue, purple appear only as small chips, avatars and thin bars.
- Radii: cards 16px (`--bim-radius-panel: 1rem`), controls 10px (`--bim-radius-control: 0.625rem`).
- Font: Geist (sans) and Geist Mono (serials, PO and quotation numbers), bundled locally in `frontend/src/assets/fonts/`, not loaded from a CDN.
- Tailwind v3.4 only: no `@import "tailwindcss"`, `@theme`, or CSS-first config.
- No fake data: no sparklines or deltas unless the backend already provides the number.
- Keep the existing accessible light-mode contrast values for orange text (`--bim-orange-text`, `--bim-orange-focus`); the mockup's `#f08400` light orange is NOT adopted (it fails 4.5:1 on white).
- Never hardcode theme colours on surfaces (DesignSystem.md "Theme Colours On Surfaces"): use `nexus-*` tokens and `var(--bim-*)`.
- Frontend files stay under about 60 KB; `Shell.jsx` stays the home of `Shell`, `Sidebar`, `Topbar`, `ThemeToggle`, `AccountMenu` (tests read them by name).
- Dev server port 8001 only; never touch port 8000 or `C:\Projects\BIM-Release`. Never edit `backend/static/frontend/` or `backend/staticfiles/`.
- After `npm run build`, run `python manage.py collectstatic --noinput` from `backend/` before tests.

## Review Focus

- A dark-only utility left on a surface (`bg-black`, `bg-zinc-9xx`) shows as a black box in light theme: grep for it after the sweep.
- Focus rings must stay visible on the new `bg-nexus-page` inputs in both themes (3:1 minimum).
- Mobile: sidebar still slides in under `lg`, the sticky top bar must not cover page content or the Orders board drawers (z-index).
- Tables and wide panels still scroll sideways inside their card on phones after the radius change (`overflow-hidden` wrapper kept).
- Printed notes and the signature pad stay white/black regardless of theme (no token leakage into `.print-*`).

---

### Task 1: Bundle Geist fonts

**Files:**
- Create: `frontend/src/assets/fonts/geist/` (woff2 files + `LICENSE.txt`)
- Modify: `frontend/src/styles.css:5-35` (font-face block), `:38` (`--bim-font-family`)
- Modify: `frontend/tailwind.config.js` (`fontFamily.sans`, add `fontFamily.mono`)

**Interfaces:**
- Produces: CSS families `"Geist"` (400, 500, 600, 700) and `"Geist Mono"` (400, 500); Tailwind `font-sans` = Geist stack, `font-mono` = Geist Mono stack. Later tasks just use `font-sans` / `font-mono`.

- [ ] **Step 1: Fetch the font files.** In a scratch folder outside the repo run `npm pack @fontsource/geist @fontsource/geist-mono`, extract both tarballs, copy only the `latin-{400,500,600,700}-normal.woff2` (Geist) and `latin-{400,500}-normal.woff2` (Geist Mono) files into `frontend/src/assets/fonts/geist/` renamed `Geist-Regular/Medium/SemiBold/Bold.woff2` and `GeistMono-Regular/Medium.woff2`, plus the package `LICENSE` as `LICENSE.txt` (SIL OFL 1.1). Do not add either package to `package.json`.
- [ ] **Step 2: Replace the Inter `@font-face` rules** in `styles.css` with six `@font-face` rules for the files above (`font-display: swap`, `font-style: normal`). Set `--bim-font-family: "Geist", "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;`. Leave the Inter files in place for now (the dead-code plan removes them).
- [ ] **Step 3: In `tailwind.config.js`** make `fontFamily.sans` start with `"Geist"` (keep the old fallbacks after it) and add `mono: ["Geist Mono", "ui-monospace", "Consolas", "monospace"]`.
- [ ] **Step 4: Verify.** From `frontend/`: `npm run build`. Expected: build succeeds and the output lists `Geist-*.woff2` assets. Run `Select-String -Path src/styles.css -Pattern "Inter-"` expecting no matches.
- [ ] **Step 5: Commit** `git add frontend/src/assets/fonts/geist frontend/src/styles.css frontend/tailwind.config.js` with message "UI: bundle Geist and Geist Mono".

---

### Task 2: New colour, radius and shadow tokens

**Files:**
- Modify: `frontend/src/styles.css` (`:root` block lines 37-109, `:root[data-theme="light"]` block 111-175, `.bim-page-title` 207-209, `.bim-surface` 231-236)
- Test: `backend/apps/stock/tests/test_frontend_source.py`

**Interfaces:**
- Produces: dark `--bim-page:#101011`, `--bim-panel:#18181a`, `--bim-panel-2:#1f1f22`, `--bim-border:#2a2a2e`, `--bim-border-soft:#222226`, `--bim-text:#f5f5f6`, `--bim-disabled-surface:#1f1f22`; light `--bim-page:#f6f5f2`, `--bim-panel:#ffffff`, `--bim-panel-2:#faf9f7`, `--bim-border:#e8e5df`, `--bim-border-soft:#efece6`, `--bim-text:#17130d`, `--bim-hover-surface:#faf9f7`, `--bim-table-header:#faf9f7`, `--bim-sidebar:#f6f5f2`; both: `--bim-radius-control:0.625rem`, `--bim-radius-panel:1rem`; new `--bim-line-strong` (dark `#38383d`, light `#d9d5cc`) and `--bim-orange-soft` (dark `rgb(255 155 35 / 13%)`, light `rgb(255 155 35 / 14%)`).
- `.bim-surface` becomes `border-radius: var(--bim-radius-panel); background: linear-gradient(180deg, var(--bim-panel-2), var(--bim-panel) 60px);` keeping `border-color` and `box-shadow: var(--bim-card-shadow)`.

- [ ] **Step 1: Write the failing test** in `test_frontend_source.py`, class of the existing token tests: `test_theme_tokens_use_neutral_black_dark_and_warm_light` reads `frontend/src/styles.css` and asserts it contains `--bim-page: #101011;`, `--bim-panel: #18181a;`, `--bim-panel-2: #1f1f22;`, `--bim-page: #f6f5f2;`, `--bim-radius-panel: 1rem;`, and that `#1b1a18` (the rejected warm charcoal) does not appear.
- [ ] **Step 2: Run** `python manage.py test apps.stock.tests.test_frontend_source.<Class>.test_theme_tokens_use_neutral_black_dark_and_warm_light` from `backend/`. Expected: FAIL.
- [ ] **Step 3: Update the token values** listed above in `styles.css`; set the dark `--bim-card-shadow` to `0 1px 0 rgba(255,255,255,.04) inset, 0 10px 30px -14px rgba(0,0,0,.8)`; leave every orange-text, tone and error token untouched. Change `.bim-page-title` to `text-[1.625rem] font-semibold leading-8 tracking-tight text-white`. Update the light remap `[data-theme="light"] .bg-nexus-panel2` etc. only if a value they point at changed name (none should).
- [ ] **Step 4: Run the test again**, expected PASS. Then `npm run build` from `frontend/`, `python manage.py collectstatic --noinput` and `python manage.py test apps.stock.tests.test_frontend_source` from `backend/`, expected all PASS.
- [ ] **Step 5: Commit** "UI: neutral black and warm off-white tokens, 16px panels".

**User check:** open http://127.0.0.1:8001/ in dark and light; page, cards and borders look softer, nothing unreadable.

---

### Task 3: Shared controls (Button, Input, Badge, search field)

**Files:**
- Modify: `frontend/src/components/ui/Button.jsx`, `Input.jsx`, `Badge.jsx`, `frontend/src/components/search/GlobalSearch.jsx`
- Test: `backend/apps/stock/tests/test_frontend_source.py`

**Interfaces:**
- `Button` `primary` variant becomes `bg-gradient-to-b from-[#ffb04a] to-[#ff8f0a] px-4 font-semibold text-black shadow-[0_1px_0_rgba(255,255,255,.4)_inset,0_8px_20px_-8px_rgba(255,155,35,.55)] hover:brightness-105`; `outline` and `secondary` keep their classes but use the new `rounded-control` (10px) automatically. Signature unchanged.
- `Input` `standard` variant uses `bg-nexus-page` instead of `bg-black`.
- `Badge` shape becomes `rounded-full px-2.5 py-0.5 text-xs font-medium` (keeps `status`, `tone`, `icon`, `className` props).
- `GlobalSearch`: the field's `<label>` uses `bg-nexus-panel` instead of `bg-black`; a `<kbd>` hint "Ctrl K" shows at its right on `sm` and up; a `useEffect` registers a `keydown` listener on `document`: Ctrl+K or Cmd+K calls `preventDefault()` and focuses the input via a `useRef`.

- [ ] **Step 1: Write the failing test** `test_global_search_focuses_on_ctrl_or_cmd_k` using `react_declarations("GlobalSearch")`: assert the source contains `ctrlKey`, `metaKey`, `"k"` and `inputRef`, and that it does not contain `bg-black`. Add `test_standard_input_and_search_field_avoid_bg_black` reading `components/ui/Input.jsx` source and asserting `bg-black` absent.
- [ ] **Step 2: Run both tests**, expected FAIL.
- [ ] **Step 3: Make the edits** described in Interfaces. Keep the existing focus-ring classes on Button and Input.
- [ ] **Step 4: Build, collectstatic, run** `python manage.py test apps.stock.tests.test_frontend_source`, expected PASS.
- [ ] **Step 5: Commit** "UI: gradient primary button, pill badges, themed inputs, Ctrl K focuses search".

**User check:** press Ctrl K on any page (cursor lands in search); buttons, badges and inputs look right in both themes; focus ring still visible on inputs.

---

### Task 4: Shell: sidebar and sticky top bar

**Files:**
- Modify: `frontend/src/components/layout/Shell.jsx`
- Test: `backend/apps/stock/tests/test_frontend_source.py` (existing `test_topbar_has_theme_toggle_and_account_menu_without_refresh_or_quick_add` must keep passing)

**Interfaces:**
- `Shell`, `Sidebar`, `Topbar`, `ThemeToggle`, `AccountMenu` keep their names and props. `Topbar` still renders `<GlobalSearch>`, `<ThemeToggle`, `<AccountMenu`.
- Sidebar visuals: background `bg-nexus-page` (not `bg-black/95`), `border-r border-nexus-line`; a small uppercase group label "Workspace" above the primary items and "System" above the secondary items (`text-[10.5px] font-semibold uppercase tracking-[0.09em] text-zinc-500`); item: `rounded-[9px] px-2.5 min-h-10 text-sm font-medium`; active item `bg-[var(--bim-orange-soft)] text-[var(--bim-orange-text)] shadow-[inset_0_0_0_1px_rgb(var(--bim-orange-focus-rgb)/40%)]`; hover `hover:bg-nexus-panel2 hover:text-zinc-100`. Disabled items keep `text-zinc-600`.
- Top bar: wrapper `sticky top-0 z-30 -mx-4 mb-5 flex flex-wrap items-center gap-3 border-b border-nexus-line bg-nexus-page/85 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-7 lg:px-7`. The sidebar overlay (`z-40`) and drawer (`z-50`) stay above it.

- [ ] **Step 1: Run the existing topbar test first** to record the passing baseline: `python manage.py test apps.stock.tests.test_frontend_source -k topbar`. Expected PASS.
- [ ] **Step 2: Apply the Sidebar and Topbar class changes** and group labels. Navigation data and behaviour (`onClose`, `sidebarOpen`) stay untouched.
- [ ] **Step 3: Build, collectstatic, run** `python manage.py test apps.stock.tests.test_frontend_source apps.stock.tests.test_pages apps.stock.tests.test_orders_board`, expected PASS.
- [ ] **Step 4: Commit** "UI: grouped sidebar with orange active item, sticky blurred top bar".

**User check:** desktop sidebar and top bar; scroll a long page (top bar stays); resize to phone width and open the menu (drawer slides over, closes on tap outside); Orders board drawer still opens above the top bar.

---

### Task 5: Panel and table sweep

**Files:**
- Modify: every file under `frontend/src` containing the class string `rounded-lg border border-nexus-line bg-nexus-panel` (about 80 occurrences; list with `Select-String -Path frontend/src -Pattern "rounded-lg border border-nexus-line bg-nexus-panel" -Recurse`)
- Modify: `docs/DesignSystem.md` table section is handled in Task 7

**Interfaces:**
- Replace that exact string with `rounded-panel border border-nexus-line bg-nexus-panel` everywhere (the wrapper keeps `overflow-hidden` where it had it). Do not touch `.print-*` CSS or any element without `bg-nexus-panel`.
- Table header cells keep `bg-zinc-800/80 text-zinc-400`; on dark this renders over the new panel colour and is acceptable. Row hover `hover:bg-zinc-900/70` is replaced by `hover:bg-nexus-panel2` in the same files via the same search-and-replace (the light-theme remap for `.hover\:bg-nexus-panel2:hover` already exists).

- [ ] **Step 1: Search-and-replace** the two strings above across `frontend/src` (a single scripted replace, then review `git diff --stat`).
- [ ] **Step 2: Grep for leftovers** that would show as black boxes in light theme: `Select-String -Path frontend/src -Pattern "bg-black|bg-zinc-9|bg-zinc-950" -Recurse` excluding `bg-black/70` and `bg-black/80` scrims and `components/signature`, `components/print`. Replace each remaining surface with `bg-nexus-panel` or `bg-nexus-panel2`, or leave a one-line note in the commit message if it is an allowed fixed colour.
- [ ] **Step 3: Build, collectstatic, run the full frontend-reading tests** `python manage.py test apps.stock.tests.test_frontend_source apps.stock.tests.test_pages`, expected PASS.
- [ ] **Step 4: Commit** "UI: 16px panels and raised row hover across pages".

**User check:** open Inventory, a delivery detail, Clients, the Orders board and Settings in dark and light; panels are rounded alike, no black rectangles in light theme, tables still scroll sideways on a phone.

---

### Task 6: Command Center tiles in one accent

**Files:**
- Modify: `frontend/src/components/dashboard/KpiGrid.jsx` (`KPI_CARD_TONES`, `KPI_TONE_ACCENTS`), `frontend/src/pages/command-center/CommandCenter.jsx` (header at line 48)
- Test: `backend/apps/stock/tests/test_dashboard.py`, `test_frontend_source.py`

**Interfaces:**
- Cards no longer carry a different border colour each: in `KPI_TONE_ACCENTS` every tone except `neutral`, `warning` and `danger` gets `border: "border-nexus-line"` and `value: "text-white"` (card icon colour from `uiRegistry.js` `toneClasses` stays, as a small coloured icon chip). Severity cards keep warning (orange) and danger (red) borders only when their count is above zero (existing `KPI_SEVERITY_TONES` logic unchanged). The comment above `KPI_CARD_TONES` is rewritten to say so.
- Page header: `h1.bim-page-title` plus one-line `bim-page-description` stay; no greeting copy or fake trend lines (no real data).

- [ ] **Step 1: Write the failing test** `test_kpi_cards_use_one_accent_colour_except_severity` reading `KpiGrid.jsx`: assert `violet-500/70`, `cyan-500/70`, `teal-500/70`, `pink-500/70`, `indigo-500/70`, `sky-500/70` and `yellow-500/70` are absent, and `KPI_SEVERITY_TONES` still contains `"Needs Upgrade"` and `"Overdue"`.
- [ ] **Step 2: Run it**, expected FAIL.
- [ ] **Step 3: Make the `KpiGrid.jsx` edits** per Interfaces.
- [ ] **Step 4: Build, collectstatic, run** `python manage.py test apps.stock.tests.test_frontend_source apps.stock.tests.test_dashboard`, expected PASS.
- [ ] **Step 5: Commit** "UI: neutral Command Center tiles, colour only for severity".

**User check:** Command Center, Inventory and the Upgrades list: tiles are neutral with a small coloured icon; Low Stock / Overdue turn orange or red only when above zero.

---

### Task 7: Docs, spec note, `.gitignore`, final check

**Files:**
- Modify: `docs/DesignSystem.md` (intro line 3, Colors, Typography "Primary typeface", Spacing "Cards", Tables, Themes), `docs/Frontend.md` (shell/topbar description, Ctrl K), `docs/CodeMap.md` (only if file locations changed: fonts folder), `docs/Roadmap.md` (mark restyle done, list follow-up plans), `docs/superpowers/specs/2026-12-19-ordering-and-ui-overhaul-design.md` (light orange note), `.gitignore` (add `.superpowers/`)

- [ ] **Step 1: Update `DesignSystem.md`:** neutral black and warm off-white themes with the exact token values from Global Constraints; Geist and Geist Mono (bundled, OFL) replacing Inter; card radius 16 / control radius 10; pill badges; gradient primary button; tables use `rounded-panel` wrappers and `hover:bg-nexus-panel2`; Orders board "no glass" stays; orange is the only strong colour and KPI tiles are neutral except severity.
- [ ] **Step 2: Update `Frontend.md`** (Ctrl K focuses search, grouped sidebar, sticky top bar), `Roadmap.md`, and the spec's Visual design bullet: "light theme keeps the audited orange text values (`--bim-orange-text`); `#f08400` was dropped for contrast".
- [ ] **Step 3: Add `.superpowers/` to `.gitignore`** if not present.
- [ ] **Step 4: Full verification** from `backend/`: `python manage.py test --parallel` (run in the background, about 4 minutes). Expected: all pass. From `frontend/`: `npm run build` succeeds.
- [ ] **Step 5: Commit** "Docs: new look, Geist, tokens, Ctrl K" and tell the user the final test pass before any push.

**User check (whole look):** dark and light on Command Center, Orders board, Inventory, a record detail and a create form; phone width; search with Ctrl K; theme toggle.
