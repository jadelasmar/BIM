# Design System

BIM Nexus uses a compact enterprise dashboard style ("B Modern"): dark-first, restrained, operational, built on neutral black or warm off-white surfaces with orange as the only strong colour.

## Brand

- Product name: BIM Nexus
- Built for: BIMPOS
- Subtitle: Internal IT Operations Platform

Editable logos:

- `frontend/src/assets/brand/logo-primary.svg`
- `frontend/src/assets/brand/logo-white.svg`

Rules:

- Use white logo on dark backgrounds.
- Use primary logo on light backgrounds.
- Use alt text `BIM Nexus`.
- Use `Built for BIMPOS` consistently.

## Colors

Tailwind color tokens are backed by CSS variables in `frontend/src/styles.css`.

Core tokens:

- `bg-nexus-page`
- `bg-nexus-panel`
- `bg-nexus-panel2`
- `border-nexus-line`
- `text-nexus-orange`
- `text-nexus-green`
- `text-nexus-red`
- `text-nexus-blue`
- `text-nexus-purple`

Theme values (`frontend/src/styles.css`):

- Dark (default, neutral black with no warm tint): page `#101011`, panel `#18181a`, panel 2 `#1f1f22`, border `#2a2a2e`, strong line `#38383d`, text `#f5f5f6`.
- Light (warm off-white): page `#f6f5f2`, panel `#ffffff`, panel 2 `#faf9f7`, border `#e8e5df`, strong line `#d9d5cc`, text `#17130d`. Orange text and focus keep the audited contrast values (`--bim-orange-text`, `--bim-orange-focus`).
- `--bim-orange-soft` is the tinted fill behind an active item.

Use orange for primary actions and active states. Use red for danger/error. Use green for success/available. Orange is the only strong colour: green, red, blue and purple appear only in small chips, icon chips, avatars and thin bars. Never use glass or blur on cards, tables or forms (the sticky top bar is the one blurred surface).

KPI and System Overview cards are neutral (`border-nexus-line`, white number) with a small tinted icon chip; only severity cards (Low Stock, Out of Stock, Needs Upgrade, Overdue) get an orange or red border and number, and only while their count is above zero. For dashboard KPIs and System Overview cards, use orange only for active, hover/focus, or warning states such as Low Stock. Normal operational counts, including Reserved Stock, should use neutral card styling by default unless they are actively selected as a filter. Warning/problem counts such as Low Stock, Out of Stock, and Repair use muted/neutral icon styling when the count is zero and warning color only when the count is greater than zero.

## Icons

Source:

- `frontend/src/constants/icons.js`
- `frontend/src/components/common/Icon.jsx`

Rules:

- Use `lucide-react` only through `constants/icons.js`.
- Do not import `lucide-react` directly in pages.
- Password visibility controls use `Eye` while hidden and `EyeOff` while visible, with matching accessible labels and titles.
- Default icon size: `h-4 w-4`.
- Card/action icon size: `h-5 w-5`.
- Status icon size: `h-3.5 w-3.5`.

## Typography

Primary typeface:

- Geist (and Geist Mono for technical values), bundled locally from the [Geist project](https://github.com/vercel/geist-font) under the SIL Open Font License 1.1, Latin subset only: other scripts fall back to the system font.
- Source files and license: `frontend/src/assets/fonts/geist/`.
- Bundled weights: Geist 400, 500, 600, 700; Geist Mono 400, 500, 600, 700.
- Global fallback stack: `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- Use `font-mono` only for technical values: record references, SKUs, serial numbers, IDs, and codes. Do not use it for labels, body copy, amounts, placeholders, or disabled form text.

Shared typography classes:

- Page title: `bim-page-title`
- Page description: `bim-page-description`
- Section title: `bim-section-title`
- Form label: `bim-label`
- Body text: `text-sm`
- Muted helper: `bim-helper-text`
- Error text: `text-xs font-medium leading-5 text-red-300`
- Identifiers: `font-mono text-xs text-nexus-orange`

Use mixed-case headings with normal tracking. Avoid decorative uppercase and wide letter-spacing except for a true compact technical label. Avoid one-off font sizes unless a current pattern requires it.

## Spacing And Layout

Shell:

- Main page padding: `px-4 py-5 sm:px-6 lg:px-7`
- Sidebar width: `248px`
- Page header spacing: `mb-5`
- Section spacing: `mt-4` or `mt-5`

Cards:

- Default: `bim-surface border` (16px radius, faint top gradient, soft shadow). A hand-written panel wrapper uses `rounded-panel border border-nexus-line bg-nexus-panel`, never `rounded-lg`.
- Dense padding: `p-3` or `p-4`
- Form/detail padding: `p-5`

## Product Lines In Form Cards

A line with inputs inside a form card (Receive Stock, Add Unit, Create Delivery, Create Repair client items) wraps with flex (`flex-wrap` with a `flex-[1_1_<basis>]` per part, `min-w-0`, the remove button outside the wrapping group). Do not give it a fixed column grid behind a screen breakpoint: the card is only part of the screen's width, so the columns overflow it.

## Buttons

Reusable component:

- `frontend/src/components/ui/Button.jsx`

Primary (orange gradient with a soft glow, 10px radius):

```text
inline-flex h-9 items-center gap-2 rounded-control bg-gradient-to-b from-[#ffb04a] to-[#ff8f0a] px-4 font-semibold text-black
```

Secondary:

```text
inline-flex h-9 items-center gap-2 rounded-control px-3 font-medium text-zinc-200 hover:bg-nexus-panel2
```

Outline:

```text
inline-flex h-9 items-center gap-2 rounded-control border border-nexus-line px-3 font-medium text-zinc-200 hover:bg-nexus-panel2
```

Icon-only buttons need an `aria-label`.

## Forms

Reusable component:

- `frontend/src/components/ui/Input.jsx`
- `frontend/src/components/ui/SearchBar.jsx`

Standard input:

```text
h-10 w-full rounded-control border border-nexus-line bg-nexus-page px-3 text-sm text-zinc-200 outline-none placeholder:text-zinc-600
```

Auth input:

```text
min-h-10 w-full rounded-control border border-nexus-line bg-nexus-panel2 px-3 text-sm text-white outline-none placeholder:text-zinc-500
```

Use `text-nexus-orange` for required markers.

Invalid inputs reuse the shared `Input` error state, including a red border/focus ring, adjacent error text, `aria-invalid`, and `aria-describedby`. Authentication alerts preserve the dark-mode treatment and use the `auth-error-alert` light-theme override for a pale red surface, visible red border, and dark red text.

Authentication forms use controlled inputs when values must survive client-side validation. Backend responses may restore non-sensitive identity fields, but password inputs always render empty after server validation.

### Workflow field order

On the six "Information" panels (Receive Stock/Add Unit, Create Delivery, Create Reservation, Create Issue, Create Repair, Create Client Return) and their matching Summary panels, fields follow one fixed sequence:

1. The record's date field (Receiving/Entry Date, Delivery Date, Expected Release Date, Issue Date, Repair Date, Return Date).
2. The external-party field(s) (Supplier, Client, Reserved For, Issued To, Received From).
3. Our own internal-reference fields (PO Number, Supplier Invoice Number, Department, Branch/Site, Repair Location, Technician, Resolution, and similar).
4. Notes, always last.

Apply this to any new workflow page. Keep the form and its Summary panel in the same order: when reordering fields on a form, update any summary or preview panel showing the same fields as part of the same task, unless told otherwise.

## Tables

- Wrapper: `overflow-hidden rounded-panel border border-nexus-line bg-nexus-panel`
- Inner: `overflow-x-auto`
- Table: `min-w-full text-left text-sm`
- Header: `bg-zinc-800/80 text-zinc-400`
- Header cells: `px-4 py-3 font-medium`
- Body cells: `px-4 py-4`
- Row hover: `hover:bg-nexus-panel2`

## Status Badges

Source:

- `frontend/src/constants/statusStyles.js`
- `frontend/src/components/ui/Badge.jsx`

Badge shape (a soft tinted pill):

```text
inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium
```

Do not invent per-page status colors.

Current ProductUnit status badges:

- `available`
- `reserved`
- `issued`
- `sold`
- `repair`
- `removed`
- `inactive`

Do not expose `returned` or `damaged` as active stock-unit badge statuses.

Client request stage badges (`statusStyles.js`): `requested`, `waiting_po`, `po_approved`, `ordered`, `sent_to_accounting`, `invoiced`, plus the existing `received`, `delivered` and `cancelled`. Late requests add an `overdue` badge ("PO overdue", "Order overdue", "Delivery overdue").

## Stage Track

A record that moves through fixed stages shows them as one horizontal bar of segments (`ClientRequestStageTrack`), stacked vertically on narrow screens: green with a check for done, orange for current (`aria-current="step"`), muted for not reached, each with what that stage recorded under it. It is the only progress display on the page; do not repeat its facts in a detail card.

## Board (Orders)

The Orders board is a pipeline rail: the column headers line up as one track (a bar, what the column waits for, the count and the oldest card's age), doubling as the KPI strip and, below `md`, as the tab list. Columns are a fixed 240px and never stretch; an empty column collapses to a 48px strip with its header turned on its side, and the row scrolls sideways only when it does not fit. Cards and panels are solid (`bg-nexus-panel`, no glass). A card's left edge warns at 3 days in its column (amber) and turns red at 7, always with the words ("5 days here"), never colour alone. The card's next-step button is `outline`; solid orange is kept for the panel's Save. Side panels are a right drawer (480px, full width on a phone) over a dark scrim; Escape, the scrim and Close dismiss them. Every step panel opens with the lines it applies to, each with its count and whether it is to order, reserved or delivered.

## Week Board (Upgrades)

The upgrades This week view is a row of columns: an Overdue lane first (red-tinted border and fill, red heading with an icon), then Monday to Sunday, each headed by a small weekday and a big date number (`text-3xl`, tabular). Today's column has the orange focus border, `--bim-orange-soft` fill and orange number, and says "Today". Cards are solid links (`bg-nexus-panel`, `rounded-control`) with a 4px coloured left edge (red overdue, green done, orange planned), the state also in words, and a technician initials avatar (soft tone chip, the same name always the same tint). On wider screens the eight columns scroll sideways below 1120px; on a phone they stack. No glass.

## Timeline (Serial Lookup)

A unit's history is a vertical timeline, oldest first: a 32px round tinted icon chip per step (`timelineKindMeta` in `uiRegistry.js`, one per kind: requested, ordered, reported, received, reserved, released, assigned, delivered, returned, repair, removed, cancelled, updated), joined by a 1px `bg-nexus-line` rule; the step text, then its record number as a `RecordNumberLink`, then a muted line with the kind, the date and who. Colour sits only in the small chip; the words always say what happened.

## Search Palette

Ctrl K / Cmd K opens a centred 640px dialog (`bg-nexus-panel`, 16px radius, the full-screen `bg-black/70` scrim allowed for modals), a 56px search row, results in labelled groups with an icon chip per row and the active row outlined in orange, and a hint footer (arrows, Enter, Esc). Section headings are the one compact uppercase label style (`text-[11px] uppercase tracking-[0.08em]`).

## Needs Action Rows

On the Command Center, each record waiting on the team is one row: tinted icon chip, record number (mono, orange link), client, what it waits for and how long (red words when overdue), and one `outline` small button on the right. Solid orange stays for a page's main action. The count rows ("3 requests waiting for a PO...") follow under them in the same panel.

## Client Markers

Silverlight, Closed (grey) and Blacklisted (red) badges come from `components/common/ClientMarkers.jsx` and show wherever a client appears, including on old records. A blacklist warning is advisory and never blocks saving.

## Stock Counts, Filter Chips And Copy Buttons

- A product's stock beside its name in a pick list uses `AvailableCount`: green "N available" (plus "· M in stock" when different), muted `text-zinc-400` at zero, never hidden. Where it would squeeze the name (narrow dropdowns, phone width) it goes on the line below.
- Filter chips: bordered `rounded-control` buttons with `aria-pressed` and a count; the active chip has the orange focus border and orange text. Stock unit lists use `StockStatusChips`, one chip per status, not a dropdown.
- A list of units says who has each one ("Where"), and a list of movements says who was involved ("Who").
- A serial in a unit list uses `UnitSerial`: an icon-only copy button with `aria-label` "Copy serial <serial>" and the toast "Serial copied". A generic unit reads "No serial" and has no copy button.

## Cards And Empty States

Reusable components:

- `frontend/src/components/ui/Card.jsx`
- `frontend/src/components/ui/EmptyState.jsx`

Use `Card` for repeated panel surfaces. Use `EmptyState` for repeated empty panels. Do not create new UI primitives until the pattern is repeated and needed by current work.

## Themes

Theme helpers live in:

- `frontend/src/hooks/useTheme.js`

Storage key:

- `bim-nexus-theme`

Light theme is implemented with CSS variable overrides in `frontend/src/styles.css`.

## Theme Colours On Surfaces

Never hardcode theme colours on a surface or on text that sits on it: no `bg-black`, `bg-zinc-800/900/950`, `bg-white`, `text-white`, `text-green-200` or `text-red-300` on dropdowns, popovers, menus, modals, toasts, tooltips, picker lists, banners or avatars. Use the nexus tokens (`bg-nexus-panel`, `bg-nexus-panel2`, `border-nexus-line`, `text-nexus-*`, `text-[var(--tone-*-text)]`, `text-[var(--bim-error-text)]`) so both themes work. The light theme only remaps a fixed list of utilities in `styles.css`; a dark utility that is not on that list (for example `bg-zinc-950`) stays dark in light theme while its `text-white` titles turn dark, which made the global search results invisible. Allowed fixed colours: the white signature canvas, the white printed note, the orange primary button with black text, and full-screen scrims (`bg-black/70-80`) behind modals. Muted text on a dark surface should be `text-zinc-400`, not `zinc-500` (zinc-500 is about 3.7:1 on the dark panel).

## Accessibility

- Icon-only buttons need `aria-label`.
- Decorative icons use `aria-hidden="true"`.
- Images need useful `alt` text.
- Keyboard navigation must work for clickable table rows.

## Clickable Rows And References

- A list row that opens a detail page uses `ClickableRow` (`components/common/links.jsx`), never a hand-written `<tr onClick>`. The record number inside is a real link (`RecordNumberLink`) so middle-click and open-in-new-tab work; the row also opens on click, Enter (when the row itself is focused) and middle-click, shows `cursor-pointer` and a focus outline, and ignores clicks on a link, button or field inside the row and clicks that end a text selection.
- Applies to every record list (receiving, deliveries, reservations, assignments, repairs, removals, client upgrades, client returns, client requests), the records linked on a client request, the Updaters list, the upgrade tables on updater and client pages, rollout results, the Supplier and Client lists, Stock Units (including the narrow-screen unit cards, which use `ClickableRow as="li"`) and Recent Activity. A new list must use it.
- Anything that names a product, serial, supplier, client or record links to its page when one exists (`EntityLink` / `RecordNumberLink` / `PartyLink`), with the existing orange link and hover tokens. With no id it stays plain text.
- No page exists for users, employees (internal parties) or Edit History values, so those are plain text.
- Use text and icons, not color alone, for status.
- A list split into due groups keeps one table with a full-width heading row per group, with its count (`UpgradeTable`).
- `SearchBar` keeps its 40px height itself (`min-h-10`), so it stays full size and full width in a row that stacks on narrow screens. Do not set its height from a page.

## Signature Pad And Printed Notes

- The signature pad is always a white canvas with dark ink (`#111827`), in both themes, so a saved signature looks the same everywhere. It fills its container width and works with finger, stylus or mouse.
- A printed note is a white A4 sheet with black text regardless of theme, one layout component (`RecordNote.jsx`), brand logo `logo-primary.svg`, footer "Built for BIMPOS". It is an operational note: never show prices, costs or invoice figures.
- The surrounding on-screen controls (Collect signature, Print, overlay buttons) use the normal solid Button/Card styles.

## Future Page Rules

- Follow existing shell, header, card, button, form, table, and status patterns.
- Use reusable components from `frontend/src/components/ui/` when one already matches the needed pattern.
- Keep pages compact and operational.
- Use real backend data where available.
- Do not add fake/demo data as production UI data.
- Add reusable components only when they remove real duplication.

## Record lists on phones

On screens under 768 px a list table with the class `bim-stack` (in `styles.css`) turns into cards: the header row is hidden, each row is a card, and each cell shows its column heading from its `data-label` attribute, with the first cell (the record number) as the card title. To use it on a new list: add `bim-stack` to the `<table>` and `data-label="<heading>"` to every body `<td>`. Used by the Delivery, Receiving, Reservation, Issue, Repair, Client Return and Removal lists, the Clients and Suppliers list, and the Client Requests list. Other tables keep scrolling sideways inside their panel.
