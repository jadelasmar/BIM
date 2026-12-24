"""Read-only office reports. No cost or price is ever returned.

Each report is a list of rows the page shows, copies, prints or downloads:
stock on hand, low stock, what is out of the building (issued, reserved), open
repairs, movements and deliveries by client (date ranges) and one client's
delivery history.
"""

from django.db.models import Count, Q
from django.utils import timezone

from .models import (
    DeliveryItem,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductUnit,
    RepairRecord,
    ReservationRecord,
    StockMovement,
)
from .selectors import stock_alert_entries

ON_HAND_STATUSES = (
    ProductUnit.STATUS_AVAILABLE,
    ProductUnit.STATUS_RESERVED,
    ProductUnit.STATUS_ISSUED,
    ProductUnit.STATUS_REPAIR,
)


def stock_on_hand():
    """One row per product that has units we still hold, by status. `sold`,
    `removed` and `inactive` units are not on hand (as `Product.total_units`)."""
    counts = {
        status: Count("units", filter=Q(units__isactive=True, units__status=status))
        for status in ON_HAND_STATUSES
    }
    rows = []
    for product in (
        Product.objects.filter(isactive=True).select_related("model__brand", "category")
        .annotate(**{f"n_{status}": count for status, count in counts.items()})
        .order_by("descript")
    ):
        by_status = {status: getattr(product, f"n_{status}") for status in ON_HAND_STATUSES}
        total = sum(by_status.values())
        if not total:
            continue
        rows.append(
            {
                "id": product.pk,
                "product": product.descript,
                "sku": product.sku,
                "brand": product.model.brand.brandname,
                "category": product.category.name,
                **by_status,
                "total": total,
            }
        )
    return rows


def movements_by_type(date_from, date_to):
    """How many unit movements of each type happened in the range."""
    labels = dict(StockMovement.MOVEMENT_TYPE_CHOICES)
    found = (
        StockMovement.objects.filter(movement_date__range=(date_from, date_to))
        .values("movement_type")
        .annotate(movements=Count("pk"), units=Count("product_unit", distinct=True))
        .order_by("-movements", "movement_type")
    )
    return [
        {
            "type": row["movement_type"],
            "label": labels.get(row["movement_type"], row["movement_type"]),
            "movements": row["movements"],
            "units": row["units"],
        }
        for row in found
    ]


def deliveries_by_client(date_from, date_to):
    """Active deliveries in the range, grouped by the name on the record."""
    deliveries = DeliveryRecord.objects.filter(
        delivery_date__range=(date_from, date_to), status=DeliveryRecord.STATUS_COMPLETED
    )
    unit_counts = dict(
        DeliveryItem.objects.filter(delivery__in=deliveries, isactive=True)
        .values_list("delivery__customer_name")
        .annotate(n=Count("pk"))
    )
    rows = (
        deliveries.values("customer_name", "client_id")
        .annotate(deliveries=Count("pk"))
        .order_by("customer_name")
    )
    return [
        {
            "client": row["client_id"],
            "client_name": row["customer_name"],
            "deliveries": row["deliveries"],
            "units": unit_counts.get(row["customer_name"], 0),
        }
        for row in rows
    ]


def low_stock():
    """Products and groups that are out of stock or at/below their alert level,
    judged exactly like the Inventory filters (`stock_alert_entries`). An item
    with no alert level is only listed when it is out and has one."""
    rows = []
    for entry in stock_alert_entries():
        if not (entry["is_low"] or (entry["is_out"] and entry["threshold"] > 0)):
            continue
        rows.append(
            {
                "id": entry["product"].pk,
                "name": entry["name"],
                "category": entry["category"],
                "available": entry["available"],
                "alert_level": entry["threshold"],
                "state": "Out of stock" if entry["is_out"] else "Low",
            }
        )
    rows.sort(key=lambda row: (row["available"], row["name"]))
    return rows


def _days_since(value):
    if value is None:
        return 0
    if hasattr(value, "date"):
        value = timezone.localtime(value).date()
    return max((timezone.localdate() - value).days, 0)


def held_out(*, issues=True, reservations=True):
    """Units out of the building right now: active issues (with the date they
    are due back) and active reservations, longest first. The caller says which
    of the two the user may see; each is a record type with its own permission."""
    rows = []
    issue_records = (
        IssueRecord.objects.filter(status=IssueRecord.STATUS_ACTIVE).prefetch_related("items")
        if issues
        else []
    )
    reservation_records = (
        ReservationRecord.objects.filter(status=ReservationRecord.STATUS_ACTIVE).prefetch_related("items")
        if reservations
        else []
    )
    for record in issue_records:
        rows.append(
            {
                "kind": "Issue",
                "number": record.issue_number,
                "holder": record.issued_to,
                "since": record.issue_date.isoformat(),
                "days": _days_since(record.issue_date),
                "due": record.expected_return_date.isoformat() if record.expected_return_date else "",
                "units": sum(1 for item in record.items.all() if item.isactive),
                "href": f"/operations/issues/{record.pk}/",
            }
        )
    for record in reservation_records:
        rows.append(
            {
                "kind": "Reservation",
                "number": record.reservation_number,
                "holder": record.reserved_for,
                "since": timezone.localtime(record.reserved_at).date().isoformat(),
                "days": _days_since(record.reserved_at),
                "due": "",
                "units": sum(1 for item in record.items.all() if item.isactive),
                "href": f"/operations/reservations/{record.pk}/",
            }
        )
    rows.sort(key=lambda row: (-row["days"], row["number"]))
    return rows


def open_repairs():
    """Repairs not resolved yet, longest away first."""
    rows = []
    records = (
        RepairRecord.objects.filter(status=RepairRecord.STATUS_ACTIVE)
        .select_related("vendor")
        .prefetch_related("items")
    )
    for record in records:
        rows.append(
            {
                "number": record.repair_number,
                "vendor": record.vendor.name if record.vendor_id else "",
                "reason": record.repair_reason,
                "since": record.repair_date.isoformat(),
                "days": _days_since(record.repair_date),
                "units": sum(1 for item in record.items.all() if item.isactive),
                "href": f"/operations/repairs/{record.pk}/",
            }
        )
    rows.sort(key=lambda row: (-row["days"], row["number"]))
    return rows


def client_history(client):
    """Every unit delivered to one client, newest delivery first, with where
    the unit is now (`sold`, or back in stock after a return)."""
    items = (
        DeliveryItem.objects.filter(
            delivery__client=client, delivery__status=DeliveryRecord.STATUS_COMPLETED, isactive=True
        )
        .select_related("delivery", "product", "product_unit")
        .order_by("-delivery__delivery_date", "-delivery_id", "product_unit__serial_number")
    )
    status_labels = dict(ProductUnit.STATUS_CHOICES)
    return [
        {
            "date": item.delivery.delivery_date.isoformat(),
            "delivery": item.delivery.delivery_number,
            "invoice": item.delivery.invoice_number,
            "product": item.product.descript,
            "serial": item.product_unit.serial_number,
            "now": status_labels.get(item.product_unit.status, item.product_unit.status),
            "href": f"/operations/deliveries/{item.delivery_id}/",
        }
        for item in items
    ]
