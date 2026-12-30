"""Turns a quotation read from email into a client request, or keeps it for
review. A request is created only through stock's create_client_request(), so
it starts at Requested and touches no unit."""

import re
from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.stock.models import ClientRequest, Product
from apps.stock.services import create_client_request, log_record_changes

from .matching import alias_text, match_client, match_product
from .models import IncomingQuotation, QuotationAlias
from .parser import parse_quotation_text, short_number

IMPORT_NOTE = "Imported from email"
# How far back a delivered order still counts as possibly the same job.
RECENT_DAYS = 60
OPEN_ORDER = "Open order"
# A file named like this is never ignored, even when its text is not recognised.
DOCUMENT_NAME = re.compile(r"quot|invoice|(?<![a-z0-9])[a-z]{1,4}-q-\d|(?<![a-z])qt ?\d", re.IGNORECASE)

OUTCOME_CREATED = "created"
OUTCOME_PENDING = "pending"
OUTCOME_DUPLICATE_MESSAGE = "duplicate_message"
OUTCOME_NOTHING = "no_hardware"
OUTCOME_IGNORED = "ignored"


def message_already_imported(message_id):
    return IncomingQuotation.objects.filter(message_id=message_id).exists()


def number_already_imported(number):
    """None if this Number is new, else where it already is: the request's
    number, or "" when it was read before but made no request."""
    if not number:
        return None
    wanted = number.lower()
    # One typed by hand may hold the full form, or only "7629" of "26-7629".
    year_form = re.fullmatch(r"\d{2}-(\d{3,})", wanted)
    forms = {wanted, year_form.group(1)} if year_form else {wanted}
    search = year_form.group(1) if year_form else wanted
    live = ClientRequest.objects.exclude(status=ClientRequest.STATUS_CANCELLED)
    for request in live.filter(quotation_number__icontains=search).order_by("pk"):
        if short_number(request.quotation_number).lower() in forms:
            return request.request_number
    seen = IncomingQuotation.objects.filter(quote_number__icontains=search).exclude(
        status=IncomingQuotation.STATUS_DISMISSED, dismiss_reason__startswith="Already imported"
    ).exclude(client_request__status=ClientRequest.STATUS_CANCELLED)
    return "" if any(short_number(row.quote_number).lower() == wanted for row in seen) else None


def order_sharing_items(client, lines):
    """The client's newest open or recent request asking for any of these."""
    wanted = [line["product"].pk for line in _matched_lines(lines)]
    if client is None or not wanted:
        return None
    since = timezone.localdate() - timedelta(days=RECENT_DAYS)
    return (
        ClientRequest.objects.filter(client=client, lines__isactive=True, lines__product__in=wanted)
        .exclude(status=ClientRequest.STATUS_CANCELLED)
        .filter(Q(status__in=ClientRequest.OPEN_STATUSES) | Q(request_date__gte=since))
        .order_by("-pk")
        .first()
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


def _log_import(client_request, quotation, changed_by):
    log_record_changes(
        "client_request",
        client_request,
        client_request.request_number,
        {},
        {"Source": f"{IMPORT_NOTE} ({quotation.quote_number} {quotation.attachment_name})"[:250]},
        changed_by,
    )


def _problem(quotation, client, lines, unread):
    """Why a person has to look before anything is ordered, or "" if nothing."""
    number = quotation.quote_number
    where = number_already_imported(number)
    if where is not None:
        return f"Number {number} was already imported" + (f" ({where})." if where else ".")
    if unread:
        count = f"{len(unread)} table {'row' if len(unread) == 1 else 'rows'} could not be read"
        shown = "; ".join(f"\u201c{row}\u201d" for row in unread if row)
        return f"{count}: {shown}" if shown else f"{count}; check the PDF."
    if not lines:
        return "No lines were read from the PDF."
    if not number:
        return "No Number was found, so a resend could not be recognised."
    if client is None:
        return "The client was not matched to one existing client."
    unmatched = [line["description"] for line in lines if not line.get("product")]
    if unmatched:
        return "Not matched to a product: " + "; ".join(unmatched)
    order = order_sharing_items(client, lines)
    if order:
        if order.status in ClientRequest.OPEN_STATUSES:
            return f"{OPEN_ORDER} {order.request_number} already has some of these items: link to it, or create a new one."
        return f"Order {order.request_number} had some of these items recently: check before ordering again."
    return ""


@transaction.atomic
def import_quotation(
    *, message_id, attachment_name, sender="", subject="", received_at=None, text=None, problem=""
):
    """Read one PDF's text. Returns (outcome, IncomingQuotation or None).

    `text` None means the PDF could not be read; `problem` says why and it waits
    for review. Prices in the text are never stored."""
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
    if not parsed["kind"]:
        if not DOCUMENT_NAME.search(attachment_name):
            return OUTCOME_IGNORED, None
        quotation = IncomingQuotation.objects.create(**base, problem="Not recognised as a quotation or invoice; check the PDF.")
        return OUTCOME_PENDING, quotation
    number = parsed["quote_number"][:100]
    client = match_client(parsed["client_name"], parsed["client_phone"], parsed["client_email"], subject)
    products = list(Product.objects.filter(isactive=True).select_related("model__brand"))
    lines = []
    for line in parsed["lines"]:
        product = match_product(line["description"], line.get("code", ""), products)
        lines.append({**line, "product": product.pk if product else None})
    fields = {
        **base,
        "kind": parsed["kind"],
        "quote_number": number,
        "client_name": parsed["client_name"][:150],
        "client_phone": parsed["client_phone"][:60],
        "client_email": parsed["client_email"][:254],
        "client": client,
        "lines": lines,
        "skipped_lines": parsed["skipped_lines"],
    }

    # Only when every row was read and none is something to order.
    if not lines and parsed["skipped_lines"] and not parsed["unread_lines"]:
        quotation = IncomingQuotation.objects.create(**fields, status=IncomingQuotation.STATUS_NO_HARDWARE)
        return OUTCOME_NOTHING, quotation

    quotation = IncomingQuotation(**fields)
    quotation.problem = _problem(quotation, client, lines, parsed["unread_rows"])[:300]
    quotation.save()
    if quotation.problem:
        return OUTCOME_PENDING, quotation

    try:
        with transaction.atomic():
            client_request = create_client_request(
                lines=_matched_lines(lines),
                client=client,
                request_date=_request_date(received_at),
                reference=subject[:200],
                quotation_number=number,
                notes=IMPORT_NOTE + ".",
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
    if quotation.status not in IncomingQuotation.OPEN_STATUSES:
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
def link_quotation_to_request(quotation, *, client_request, reviewed_by):
    """The document belongs to an order that already exists: no new request."""
    quotation = _lock_pending(quotation)
    if quotation.client_id != client_request.client_id:
        raise ValidationError("That order belongs to another client.")
    if client_request.status not in ClientRequest.OPEN_STATUSES:
        raise ValidationError("That order is no longer open.")
    _log_import(client_request, quotation, reviewed_by)
    quotation.status = IncomingQuotation.STATUS_APPROVED
    quotation.client_request = client_request
    quotation.reviewed_by = reviewed_by
    quotation.reviewed_at = timezone.now()
    quotation.save(update_fields=("status", "client_request", "reviewed_by", "reviewed_at"))
    return quotation


@transaction.atomic
def dismiss_quotation(quotation, *, dismissed_by, reason=""):
    quotation = _lock_pending(quotation)
    quotation.status = IncomingQuotation.STATUS_DISMISSED
    quotation.dismiss_reason = (reason or "").strip()[:300]
    quotation.reviewed_by = dismissed_by
    quotation.reviewed_at = timezone.now()
    quotation.save(update_fields=("status", "dismiss_reason", "reviewed_by", "reviewed_at"))
    return quotation
