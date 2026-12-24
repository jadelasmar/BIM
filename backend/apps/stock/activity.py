"""The activity log: one newest-first feed of what people did.

Two sources, each shown only to users allowed to see it: stock movements (a
unit's status changes, `VIEW_STOCK_MOVEMENT`) and record edits (`RecordChange`,
each record type behind its own view permission, the same rule as the
per-record history). Costs are never shown: an edit to a cost reads "Cost
changed" without the values.
"""

from urllib.parse import quote

from django.db.models import Q

from . import constants as stock_constants
from .models import RecordChange, StockMovement

# record_type -> (label, view permission, detail URL or None). The permission
# list matches RecordHistoryAPIView.view_permissions.
EDIT_TYPES = {
    "receiving": ("Receiving", stock_constants.VIEW_RECEIVING_RECORD, "/operations/receiving/{id}/"),
    "delivery": ("Delivery", stock_constants.VIEW_DELIVERY_RECORD, "/operations/deliveries/{id}/"),
    "reservation": ("Reservation", stock_constants.VIEW_RESERVATION_RECORD, "/operations/reservations/{id}/"),
    "issue": ("Issue", stock_constants.VIEW_ISSUE_RECORD, "/operations/issues/{id}/"),
    "repair": ("Repair", stock_constants.VIEW_REPAIR_RECORD, "/operations/repairs/{id}/"),
    "client_return": ("Client return", stock_constants.VIEW_CLIENT_RETURN_RECORD, "/operations/client-returns/{id}/"),
    "client_request": ("Client request", stock_constants.VIEW_CLIENT_REQUEST, "/operations/client-requests/{id}/"),
    "client": ("Client", stock_constants.VIEW_CLIENT, "/clients/{id}/"),
    "client_upgrade": ("Upgrade", stock_constants.VIEW_CLIENT_UPGRADE_RECORD, "/operations/upgrades/{id}/"),
    "updater": ("Updater", stock_constants.VIEW_UPDATER, "/operations/updaters/{id}/"),
    "product_unit": ("Stock unit", stock_constants.VIEW_PRODUCT_UNIT, None),
    "product_group": ("Product group", stock_constants.VIEW_PRODUCT_GROUP, "/inventory/groups/"),
}

KIND_MOVEMENT = "movement"
KIND_EDIT = "edit"


def allowed_edit_types(user):
    return [key for key, (_label, permission, _href) in EDIT_TYPES.items() if user.has_perm(permission)]


def can_view_activity(user):
    return user.has_perm(stock_constants.VIEW_STOCK_MOVEMENT) or bool(allowed_edit_types(user))


def _who(user):
    if user is None:
        return ""
    return user.get_full_name() or user.get_username()


def _is_cost(label):
    return "cost" in label.lower() or "price" in label.lower()


def _movement_rows(user, filters, limit):
    if not user.has_perm(stock_constants.VIEW_STOCK_MOVEMENT):
        return []
    queryset = StockMovement.objects.select_related("product_unit", "product", "performed_by")
    if filters["date_from"]:
        queryset = queryset.filter(movement_date__gte=filters["date_from"])
    if filters["date_to"]:
        queryset = queryset.filter(movement_date__lte=filters["date_to"])
    if filters["user_id"]:
        queryset = queryset.filter(performed_by_id=filters["user_id"])
    if filters["query"]:
        queryset = queryset.filter(
            Q(product_unit__serial_number__icontains=filters["query"])
            | Q(product__descript__icontains=filters["query"])
            | Q(reason__icontains=filters["query"])
        )
    labels = dict(StockMovement.MOVEMENT_TYPE_CHOICES)
    rows = []
    for movement in queryset.order_by("-crdate", "-pk")[:limit]:
        serial = movement.product_unit.serial_number
        change = f"{movement.from_status or '-'} to {movement.to_status or '-'}"
        rows.append(
            {
                "kind": KIND_MOVEMENT,
                "at": movement.crdate.isoformat(),
                "by": _who(movement.performed_by),
                "what": labels.get(movement.movement_type, movement.movement_type),
                "reference": serial,
                "detail": " - ".join(part for part in (movement.product.descript, change, movement.reason) if part),
                "href": f"/serial-lookup/?q={quote(serial)}&unit={movement.product_unit_id}",
                "_sort": movement.crdate,
            }
        )
    return rows


def _edit_rows(user, filters, limit):
    types = allowed_edit_types(user)
    if not types:
        return []
    queryset = RecordChange.objects.filter(record_type__in=types).select_related("changed_by")
    if filters["date_from"]:
        queryset = queryset.filter(changed_at__date__gte=filters["date_from"])
    if filters["date_to"]:
        queryset = queryset.filter(changed_at__date__lte=filters["date_to"])
    if filters["user_id"]:
        queryset = queryset.filter(changed_by_id=filters["user_id"])
    if filters["query"]:
        queryset = queryset.filter(
            Q(record_number__icontains=filters["query"]) | Q(field_label__icontains=filters["query"])
        )
    rows = []
    for change in queryset.order_by("-changed_at", "-pk")[:limit]:
        label, _permission, href = EDIT_TYPES[change.record_type]
        if _is_cost(change.field_label):
            detail = f"{change.field_label} changed"
        else:
            detail = f"{change.field_label}: {change.old_value or '-'} to {change.new_value or '-'}"
        if href:
            href = href.format(id=change.record_id)
        elif change.record_number:
            href = f"/serial-lookup/?q={quote(change.record_number)}&unit={change.record_id}"
        rows.append(
            {
                "kind": KIND_EDIT,
                "at": change.changed_at.isoformat(),
                "by": _who(change.changed_by),
                "what": f"{label} edited",
                "reference": change.record_number or f"#{change.record_id}",
                "detail": detail,
                "href": href,
                "_sort": change.changed_at,
            }
        )
    return rows


def activity_feed(user, *, kind="", date_from=None, date_to=None, user_id=None, query="", offset=0, limit=50):
    """`limit` rows starting at `offset`, newest first, and whether more follow.
    Each source is read up to offset+limit+1 rows, merged by time, then sliced."""
    filters = {"date_from": date_from, "date_to": date_to, "user_id": user_id, "query": query}
    wanted = offset + limit + 1
    rows = []
    if kind in ("", KIND_MOVEMENT):
        rows += _movement_rows(user, filters, wanted)
    if kind in ("", KIND_EDIT):
        rows += _edit_rows(user, filters, wanted)
    rows.sort(key=lambda row: row["_sort"], reverse=True)
    page = rows[offset : offset + limit]
    for row in page:
        del row["_sort"]
    return page, len(rows) > offset + limit


def activity_people():
    """Everyone who appears in either log, for the "Who" filter."""
    from django.contrib.auth import get_user_model

    ids = set(RecordChange.objects.exclude(changed_by=None).values_list("changed_by_id", flat=True).distinct())
    ids |= set(StockMovement.objects.exclude(performed_by=None).values_list("performed_by_id", flat=True).distinct())
    users = get_user_model().objects.filter(pk__in=ids)
    return sorted(({"id": user.pk, "name": _who(user)} for user in users), key=lambda person: person["name"].lower())
