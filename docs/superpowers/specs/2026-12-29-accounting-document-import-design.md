# Read quotations and invoices from accounting's emails (design)

Status: waiting for approval.

## Why

The user orders hardware from what accounting sends: quotations (with and without tax) and sales invoices (`posinvoice...`). Software and services are handled by others.

## Goals

- Any email dropped on the page works, whatever its PDFs are called. A PDF is recognised by its content; one that is neither a quotation nor an invoice is ignored.
- Every document gets a short **Number**:

  | On the PDF | Number |
  |---|---|
  | `QT26-7629.1-H` | `26-7629` |
  | Sales invoice `26 - 1093` | `26-1093` |
  | `LB-Q-3985 Rev 2` | `3985` |

- Hardware and accessory lines become an order (client request) carrying that Number.

## Non-goals

- Tracking software or services. No orders without stock items.
- Reading or keeping prices, or keeping the PDF.

## Behaviour

| Document | Result |
|---|---|
| Client and every hardware line recognised | Order created |
| Client or a hardware line not recognised | Waits for review, so no item is missed |
| No hardware lines (for example `26-1093`, `26-7630`) | Listed as "Nothing to order", no order |
| Number already imported (a resend or new revision) | Waits for review |
| Client has an open order, or one from the last 60 days, sharing any item (quotation or invoice) | Waits for review: link to the open order or create a new one |
| No Number found, or a priced row that was not understood | Waits for review |
| Neither a quotation nor an invoice | Ignored, unless the file name says it is one |

The order's "Quotation #" field is relabelled **Number** everywhere it shows (forms, summaries, detail, lists, search). The "Incoming Quotations" page and menu entry become **Incoming Documents**. The Invoiced step and its invoice number stay as they are.

## Reader fixes found in the samples

- Sales invoices are not read at all.
- The receipt rolls line in `QT26-7629.1-H` is missed.
- The client is the business (`Caspresso Jal el Dib`), not the contact person (`Joseph Mallah`).
- `finance@bimpos.com` (our own address) must never be taken as the client's email.
- Phone numbers are not read.

## Approaches

1. **Extend the current quotation import** (chosen): one page, one review flow, one order type. Needs invoice reading and a few new rules.
2. A separate invoice import: repeats the upload, review and matching.
3. Software and services as orders marked done by hand: dropped, the user does not work on them.

## Constraints

- Nobody is granted delete on imported documents; a seen email is never imported twice.
- The sample PDFs stay in `imports/` (ignored by git). Tests use made-up text in the same layouts.

## Left to the builder

Field and model names, the exact layout rules of the parser, and wording of the reasons shown in the list.
