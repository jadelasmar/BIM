# Ordering flow, reporting and UI overhaul: design

Approved by the user in conversation on 2026-12-19 ("forget the BIM link, start with the rest").

## Intent

The team receives a quotation from accounting, prepares and orders the items, receives them, and reports back to accounting. Today this is three manual jobs (receiving, delivery, retyping PO and invoice). The user's top concern is that **stock in the app stays correct**. The current UI feels old and outdated, finding an item or an old delivery's serials is unfriendly, and upgrade scheduling is only lists and chips.

## Goals

- Ordering, receiving and reporting are one connected flow with no retyping.
- Stock changes only through records, and the records know what was ordered.
- Messages to accounting, suppliers and clients are previewed, then sent by the user (email, WhatsApp click-to-chat).
- Upcoming and due upgrades are visible at a glance, and an "Upgraded" report can be shared.
- Finding items and serials is fast, including from old deliveries.
- A new look: glass on shell and overlays, solid surfaces for data.
- No dead code afterwards.

## Non-goals and anti-goals

- No BIM/POS integration. The BIM API is a restaurant POS API with no PO, supplier or invoice data, and the user chose not to connect to its database. The PO and invoice stay as reference numbers.
- No prices, invoices or approvals stored (existing rule).
- No automatic sending. Nothing leaves the app without a user click.
- Knowledge Base and Assets stay "coming later".
- No glass on dense tables or forms (readability, performance on office PCs, light theme contrast).

## Approaches considered

- Live read-only BIM lookup / scheduled copy of BIM data / no connection: dropped, because BIM has no suitable data.
- WhatsApp Business API vs click-to-chat link: **click-to-chat chosen.** No account, approval or cost, and the user presses Send.
- One big redesign vs small steps: **small steps chosen**, each tested and committed separately.

## Steps (each gets its own plan)

1. **Already built, verify only (found while planning).** The Orders board already has order lines with quantity and per-line received/held/delivered counts (`client_request_line_progress`), a Receive panel that starts from the request with lines prefilled and serial entry (`ReceiveOrderPanel`), partial receipts, refusal of over-receipt, and the Sent-to-accounting serial list (`accountingListText`, opened by `mailto:`). Nothing to rebuild; a stock-count check page (app versus the shelf) remains a candidate for later.
2. **Share messages (the real gap).** Today the accounting serial list can only open a bare `mailto:` with no recipient. Add WhatsApp click-to-chat and a copy button beside it, a PO email draft to the supplier on the Order step, and a serial message to the client on delivery. Clients already have `phone` and `email`; suppliers have neither, so add optional `phone` and `email` to `Supplier`. (Built 2026-12-19: `Supplier` already had both, so no migration was needed; requests gained read-only `client_phone` / `client_email`.) One shared helper builds the message text and the `mailto:` / `https://wa.me/<digits>?text=` links; the user always clicks Send.
2b. **Quotation import from email (automatic).** A scheduled job polls one IMAP mailbox read-only (the user's Outlook accounts are IMAP/SMTP and POP/SMTP, not Microsoft 365, so no Graph). It picks mail from accounting with a PDF named "quotation...", reads the PDF text (quote number, client, phone, email, hardware lines; prices and the PDF are discarded, never stored), and de-duplicates by Message-ID and quote number. The user chose auto-create with later editing: when the client matches and at least one hardware line matches a product, a request is created at "Requested" through `create_client_request` (it touches no units), noted "Imported from email" and logged in history; otherwise it waits in an "Incoming quotations" list for one-click review. Software and Services lines never become stock lines. Credentials come from server environment variables (`BIM_IMAP_*`), never code. The poller is off by default and runs only on production via a scheduled task; development never reads the real mailbox.
3. **Upgrade views.** A "This week" view (due, overdue, scheduled) and an "Upgraded" report for a date range, shareable as text, print or CSV.
4. **Search and serial lookup.** Item search that is quick, and a serial lookup showing a unit's whole history.
5. **New look.** Tokens in `styles.css`, then `Card`, `Button`, `Input`, shell and overlays; a work-first Command Center. Update `DesignSystem.md` (it currently says the Orders board has no glass) and keep `uiRegistry.js` and `ui_config.py` in sync.
6. **Dead-code cleanup.** Unused components, exports, CSS classes, constants and endpoints, plus a check that every route works. Done last, against the final code. Tests that read source by name are updated.

## Visual design (approved by the user, 2026-12-19)

Style **"B Modern" workbench**, chosen from five styles (Ledger, Workbench, Tactile, Console, Signal) and a glass variant, then refined. Mockup: `.superpowers/brainstorm/*/content/style-b-modern-v3.html` (not committed; the values below are the record).

- **Layout:** grouped left sidebar (Workspace: Command Center, Orders, Stock, Deliveries; Customers: Upgrades, Clients, Serial lookup) with line icons and count badges, a sticky top bar with breadcrumb, search (Ctrl K palette) and a theme toggle, then a page header (title, one-line subtitle, actions).
- **Palette:** orange `#ff9b23` is the only strong colour ("act here"). Green, red, blue and purple appear only in small tinted chips, avatars and thin bars. Dark is the default and is **neutral black, slightly lifted, with no warm or brown tint** (the near-black was too harsh, the warm charcoal looked brown): page `#101011`, surface `#18181a`, raised `#1f1f22`, lines `#2a2a2e` / `#38383d`, text `#f5f5f6` / `#b0b0b8` / `#80808a`. Light is warm off-white: page `#f6f5f2`, surface `#ffffff`; orange text and focus keep the app's audited contrast values (the mockup's `#f08400` fails 4.5:1 on white and was dropped).
- **Shapes:** cards radius 16, controls radius 10, 1px hairline borders, a faint top gradient and soft shadow. Font Geist (Geist Mono for serials, PO and quotation numbers), tight tracking, tabular numerals.
- **Parts:** count tiles with a small trend line, soft tinted status chips with a dot, segmented progress bars on order lines, a slim stage stepper, coloured initial avatars, a week board for upgrades (big date numbers, red overdue column, technician avatar per event), a serial history timeline, and a Ctrl K search palette for serials, clients, orders and actions.
- **Screens designed:** Command Center, Orders (with the receive panel), Upgrades week, Clients, Serial lookup.
- **No glass** on the app itself (the glass variant was seen and not chosen).
- Implementation: tokens in `frontend/src/styles.css`, then `Card`, `Button`, `Input`, `Badge`, shell and sidebar; the Tailwind v3.4 rules in CLAUDE.md still apply, and `uiRegistry.js` / `ui_config.py` stay in sync.

## Constraints

Follow CLAUDE.md: Tailwind v3.4 only, permission constants, record history, `global_search()` and Command Center registration for new record types, docs updated after each change. Develop only in `C:\Projects\BIM`, dev server on port 8001, never touch production.

## Left to the builder

Exact fields and migration for ordered/received counts, message wording, the report's layout, and the visual details of the new look (offered as mockups before step 5).
