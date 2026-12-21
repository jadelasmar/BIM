"""Turns a quotation read from email into a client request, or keeps it for
review. A request is created only through stock's create_client_request(), so
it starts at Requested and touches no unit."""

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.stock.models import ClientRequest, Product
from apps.stock.services import create_client_request, log_record_changes

from .matching import alias_text, match_client, match_product
from .models import IncomingQuotation, QuotationAlias
from .parser import parse_quotation_text

IMPORT_NOTE = "Imported from email"

OUTCOME_CREATED = "created"
OUTCOME_PENDING = "pending"
OUTCOME_DUPLICATE_MESSAGE = "duplicate_message"
OUTCOME_DUPLICATE_QUOTE = "duplicate_quote"


def message_already_imported(message_id):
    return IncomingQuotation.objects.filter(message_id=message_id).exists()


def quote_number_taken(quote_number):
    """Already read from another email, or already typed on a request."""
    if not quote_number:
        return False
    return (
        IncomingQuotation.objects.filter(quote_number__iexact=quote_number)
        .exclude(status=IncomingQuotation.STATUS_DISMISSED, dismiss_reason__startswith="Already imported")
        .exists()
        or ClientRequest.objects.filter(quotation_number__iexact=quote_number).exists()
    )


def _request_date(received_at):
    today = timezone.localdate()
    if not received_at:
        return today
    return min(timezone.localdate(received_at), today)


def _matched_lines(lines):
    """[{"product", "quantity"}] for lines with a product, one per product."""
    totals = {}
    for line in lines:
        if line.get("product"):
            totals[line["product"]] = totals.get(line["product"], 0) + int(line["quantity"])
    products = Product.objects.in_bulk(totals)
    return [
        {"product": products[product_id], "quantity": quantity}
        for product_id, quantity in totals.items()
        if product_id in products
    ]


def _import_notes(lines):
    unmatched = [line for line in lines if not line.get("product")]
    if not unmatched:
        return IMPORT_NOTE + "."
    listed = "; ".join(f"{line['description']} x {line['quantity']}" for line in unmatched)
    return f"{IMPORT_NOTE}. Not matched to a product, add by hand: {listed}"[:2000]


def _log_import(client_request, quotation, changed_by):
    log_record_changes(
        "client_request",
        client_request,
        client_request.request_number,
        {},
        {"Source": f"{IMPORT_NOTE} ({quotation.attachment_name})"[:250]},
        changed_by,
    )


def _problem(client, lines):
    if not lines:
        return "No hardware lines were found in the quotation."
    if client is None:
        return "The client was not matched to one existing client."
    return "No hardware line was matched to a product."


@transaction.atomic
def import_quotation(
    *, message_id, attachment_name, sender="", subject="", received_at=None, text=None, problem=""
):
    """Read one quotation PDF's text. Returns (outcome, IncomingQuotation or None).

    `text` None means the PDF could not be read; `problem` says why and the
    quotation waits for review. Prices in the text are never stored."""
    base = {
        "message_id": message_id,
        "attachment_name": attachment_name[:255],
        "sender": sender[:254],
        "subject": subject[:300],
        "received_at": received_at,
    }
    if IncomingQuotation.objects.filter(message_id=message_id, attachment_name=base["attachment_name"]).exists():
        return OUTCOME_DUPLICATE_MESSAGE, None
    if text is None:
        quotation = IncomingQuotation.objects.create(**base, problem=problem[:300])
        return OUTCOME_PENDING, quotation

    parsed = parse_quotation_text(text)
    quote_number = parsed["quote_number"][:100]
    fields = {
        **base,
        "quote_number": quote_number,
        "client_name": parsed["client_name"][:150],
        "client_phone": parsed["client_phone"][:60],
        "client_email": parsed["client_email"][:254],
        "skipped_lines": parsed["skipped_lines"],
    }
    if quote_number_taken(quote_number):
        # Kept (dismissed) so the email is not read again on the next run.
        IncomingQuotation.objects.create(
            **fields,
            status=IncomingQuotation.STATUS_DISMISSED,
            dismiss_reason=f"Already imported: quotation {quote_number}.",
            reviewed_at=timezone.now(),
        )
        return OUTCOME_DUPLICATE_QUOTE, None

    client = match_client(parsed["client_name"], parsed["client_phone"], parsed["client_email"], subject)
    products = list(Product.objects.filter(isactive=True).select_related("model__brand"))
    lines = []
    for line in parsed["lines"]:
        product = match_product(line["description"], line.get("code", ""), products)
        lines.append({**line, "product": product.pk if product else None})

    quotation = IncomingQuotation.objects.create(**fields, client=client, lines=lines)
    wanted = _matched_lines(lines)
    if client is None or not wanted:
        quotation.problem = _problem(client, lines)
        quotation.save(update_fields=("problem",))
        return OUTCOME_PENDING, quotation

    try:
        with transaction.atomic():
            client_request = create_client_request(
                lines=wanted,
                client=client,
                request_date=_request_date(received_at),
                reference=subject[:200],
                quotation_number=quote_number,
                notes=_import_notes(lines),
                created_by=None,
            )
            _log_import(client_request, quotation, None)
    except ValidationError as exc:
        quotation.problem = ("The request could not be created: " + " ".join(exc.messages))[:300]
        quotation.save(update_fields=("problem",))
        return OUTCOME_PENDING, quotation

    quotation.status = IncomingQuotation.STATUS_APPROVED
    quotation.client_request = client_request
    quotation.reviewed_at = timezone.now()
    quotation.save(update_fields=("status", "client_request", "reviewed_at"))
    return OUTCOME_CREATED, quotation


def remember_alias(kind, text, target, user=None):
    """Remember that this wording means `target` (a Client or a Product); an
    existing alias for the same wording is pointed at the new choice."""
    text = alias_text(text)
    if not text or target is None:
        return
    field = "client" if kind == QuotationAlias.KIND_CLIENT else "product"
    QuotationAlias.objects.update_or_create(
        kind=kind,
        text=text,
        defaults={"client": None, "product": None, field: target, "created_by": user},
    )


def _remember_choices(quotation, client_request, lines, user):
    """Store what the reviewer chose, so the next email with the same wording
    matches on its own. `lines` may carry the quotation line's "description";
    without it, lines pair by position only when both lists are the same length."""
    client = client_request.client
    if client is not None:
        remember_alias(QuotationAlias.KIND_CLIENT, quotation.client_name, client, user)
        if quotation.client_id != client.pk:
            remember_alias(QuotationAlias.KIND_CLIENT, quotation.subject, client, user)
    same_length = len(lines) == len(quotation.lines)
    for index, line in enumerate(lines):
        description = line.get("description") or (quotation.lines[index].get("description") if same_length else "")
        remember_alias(QuotationAlias.KIND_PRODUCT, description, line["product"], user)


def _lock_pending(quotation):
    quotation = IncomingQuotation.objects.select_for_update().get(pk=quotation.pk)
    if quotation.status != IncomingQuotation.STATUS_PENDING:
        raise ValidationError("This quotation was already handled.")
    return quotation


@transaction.atomic
def create_request_from_quotation(
    quotation,
    *,
    lines,
    reviewed_by,
    client=None,
    client_name_input="",
    request_date=None,
    quotation_number=None,
    reference=None,
    notes=None,
):
    """The reviewer's choice of client and products becomes a request at
    Requested, through the same create_client_request() as a typed one."""
    quotation = _lock_pending(quotation)
    request_lines = [{"product": line["product"], "quantity": line["quantity"]} for line in lines]
    client_request = create_client_request(
        lines=request_lines,
        client=client,
        client_name_input=client_name_input,
        request_date=request_date or _request_date(quotation.received_at),
        reference=quotation.subject[:200] if reference is None else reference,
        quotation_number=quotation.quote_number if quotation_number is None else quotation_number,
        notes=IMPORT_NOTE + "." if notes is None else notes,
        created_by=reviewed_by,
    )
    _log_import(client_request, quotation, reviewed_by)
    quotation.status = IncomingQuotation.STATUS_APPROVED
    quotation.client_request = client_request
    quotation.reviewed_by = reviewed_by
    quotation.reviewed_at = timezone.now()
    quotation.save(update_fields=("status", "client_request", "reviewed_by", "reviewed_at"))
    _remember_choices(quotation, client_request, lines, reviewed_by)
    return client_request


@transaction.atomic
def dismiss_quotation(quotation, *, dismissed_by, reason=""):
    quotation = _lock_pending(quotation)
    quotation.status = IncomingQuotation.STATUS_DISMISSED
    quotation.dismiss_reason = (reason or "").strip()[:300]
    quotation.reviewed_by = dismissed_by
    quotation.reviewed_at = timezone.now()
    quotation.save(update_fields=("status", "dismiss_reason", "reviewed_by", "reviewed_at"))
    return quotation
