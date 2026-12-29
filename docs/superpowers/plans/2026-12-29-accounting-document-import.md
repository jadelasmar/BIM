# Accounting Document Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Any quotation or sales invoice in a dropped email becomes a hardware order carrying a short Number.

**Architecture:** Extend `apps.quotes` (parser, importer, services) and the Incoming page. Internal names (`IncomingQuotation`, `quote_number`, `quotation_number`, URLs, permissions) stay; only labels change.

**Spec:** `docs/superpowers/specs/2026-12-29-accounting-document-import-design.md`

## Global Constraints

- Number: `QT26-7629.1-H` → `26-7629`; sales invoice `26 - 1093` → `26-1093`; `LB-Q-3985 Rev 2` → `3985`; any other format unchanged.
- No price is stored or returned. Sample PDFs stay in `imports/`; fixtures use made-up names.
- Accessories (and consumables, supplies) count as hardware.
- Labels: "Quotation #" → "Number", "Incoming Quotations" → "Incoming Documents".

## Review Focus

- A hardware line the reader cannot read: the document must wait for review, never "Nothing to order".
- An invoice with hardware (no real sample): rows read by quantity-first type table.
- A resend of the same email: skipped, no second order.
- An unrelated PDF in the same email: ignored, the others still import.
- Requests typed earlier with the full number: still detected as the same Number.

---

### Task 1: Reader

**Files:** `apps/quotes/parser.py`, `apps/quotes/tests/fixtures.py`, `tests/test_parser.py`

**Produces:** `short_number(text) -> str`; `parse_quotation_text(text)` also returns `kind` (`"quotation"`, `"invoice"` or `""`), and `quote_number` is the short Number.

- [ ] Tests: the three `short_number` examples; invoice with only software/services → kind `invoice`, Number `26-1093`, no lines, `skipped_lines` 2; invoice with a Hardware row → that line; category layout with an Accessories row; business name preferred over contact; `@bimpos.` address never the client email; unlabelled phone read; unrelated text → kind `""`.
- [ ] Implement, run `python manage.py test apps.quotes.tests.test_parser`, then compare the parser's output on all six PDFs in `imports/`.
- [ ] Commit.

### Task 2: Import rules

**Files:** `models.py`, `migrations/0003_*`, `services.py`, `importer.py`, `mailbox.py`, `emailfile.py`, `api_views.py`, `api_urls.py`, `serializers.py`, `matching.py` (unchanged unless a test needs it), their tests.

**Produces:** `IncomingQuotation.kind`; status `no_hardware` ("Nothing to order"); outcomes `OUTCOME_NOTHING = "no_hardware"`, `OUTCOME_IGNORED = "ignored"`; `open_order_with_same_items(client, lines) -> ClientRequest | None`; `link_quotation_to_request(quotation, *, client_request, reviewed_by)`; `POST incoming/<pk>/link-request/ {client_request}`; serializer field `matching_request: {id, request_number} | null`.

- [ ] Tests: unmatched hardware line → pending; software only → `no_hardware`; same Number from another email → pending naming the order; invoice matching an open order → pending with `matching_request`; link approves it, logs Source, creates no request; kind `""` → ignored, no row; any PDF filename is read; review and dismiss work on `no_hardware`.
- [ ] Implement; `python manage.py makemigrations bim_quotes && python manage.py migrate`; run `python manage.py test apps.quotes`.
- [ ] Commit.

### Task 3: Screens and labels

**Files:** the incoming page files, `useQuotationUpload.js`, every file listed by `grep -rn "Quotation #\|Incoming Quotations"`, `core/ui_config.py`, `stock/models.py` (+ migration), `stock/services.py`, `stock/selectors.py`, `quotes/dashboard.py`, `statusStyles.js`, docs.

- [ ] Relabel; add the "Nothing to order" chip and badge; add "Link to REQ-…" beside Create request.
- [ ] `npm run build`, `collectstatic`, full suite, check the page in the browser if the dev login is available.
- [ ] Update `Backend.md`, `Database.md`, `Frontend.md`; commit.
