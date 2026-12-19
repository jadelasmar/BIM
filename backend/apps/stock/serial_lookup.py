"""Serial lookup: find units by any part of their serial and read one unit's
whole life. Read-only; nothing here changes a record or a unit.

Every unit is findable whatever its state (sold long ago, removed, deactivated).
Payloads never carry a cost or a price.
"""

from django.urls import reverse

from . import constants as stock_constants
from .models import ClientRequest, ProductUnit
from .selectors import _user_display_name, serial_matches, unit_journey, unit_locations

SERIAL_LOOKUP_MIN_QUERY_LENGTH = 2
SERIAL_LOOKUP_RESULT_LIMIT = 25


def lookup_unit_rows(units):
    """One row per unit: serial, status, product and where it is now. Locations
    are looked up in bulk, never one query per unit."""
    locations = unit_locations(
        [(unit.pk, unit.status, unit.owner_client.name if unit.owner_client_id else None) for unit in units]
    )
    return [
        {
            "id": unit.pk,
            "serial_number": unit.serial_number,
            "serial_is_generated": unit.serial_is_generated,
            "status": unit.status,
            "status_label": unit.status_label,
            "isactive": unit.isactive,
            "product": {
                "id": unit.product_id,
                "name": unit.product.descript,
                "sku": unit.product.sku,
                "href": reverse("inventory_product_detail", kwargs={"pk": unit.product_id}),
            },
            "location": locations[unit.pk],
        }
        for unit in units
    ]


def serial_lookup(query, limit=SERIAL_LOOKUP_RESULT_LIMIT):
    query = (query or "").strip()
    if len(query) < SERIAL_LOOKUP_MIN_QUERY_LENGTH:
        return {"count": 0, "results": []}
    matches = (
        serial_matches(query, ProductUnit.objects.all())
        .select_related("product", "owner_client")
        .prefetch_related("issue_items__issue")
    )
    units = list(matches[:limit])
    count = len(units) if len(units) < limit else matches.count()
    return {"count": count, "results": lookup_unit_rows(units)}


def _request_steps(unit):
    """The client request(s) a unit was ordered or held for: when it was asked
    for, ordered and its serials reported to accounting."""
    requests = (
        ClientRequest.objects.filter(lines__receiving_items__product_unit=unit)
        | ClientRequest.objects.filter(lines__reservation_items__product_unit=unit)
    )
    steps = []
    for request in requests.distinct().select_related("client", "supplier", "created_by"):
        href = reverse("operations_client_request_detail", kwargs={"pk": request.pk})
        number = request.request_number

        def step(day, label, kind, by=""):
            return {
                "date": day,
                "label": label,
                "reference": number,
                "href": href,
                "movement_type": "",
                "kind": kind,
                "by": by,
            }

        created_by = _user_display_name(request.created_by) if request.created_by_id else ""
        steps.append(step(request.request_date, f"Requested by {request.client.name} ({number})", "requested", created_by))
        if request.order_date:
            parts = [f"Ordered from {request.supplier.name}" if request.supplier_id else "Ordered"]
            if request.po_number:
                parts.append(f"PO {request.po_number}")
            steps.append(step(request.order_date, f"{', '.join(parts)} ({number})", "ordered"))
        if request.accounting_sent_date:
            steps.append(step(request.accounting_sent_date, f"Serial sent to accounting ({number})", "reported"))
    return steps


def serial_history(user, unit):
    """The unit and every step of its life, oldest first. Request steps need the
    client request view permission; on the same day they come before the stock
    movements."""
    steps = _request_steps(unit) if user.has_perm(stock_constants.VIEW_CLIENT_REQUEST) else []
    steps = sorted(steps + unit_journey(unit), key=lambda entry: entry["date"])
    return {"unit": lookup_unit_rows([unit])[0], "steps": steps}
