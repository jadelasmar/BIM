"""Read-only office reports. No cost or price is ever returned.

Three reports, each a list of rows the page shows, copies, prints or downloads:
stock on hand (now), movements (a date range, counted by type) and deliveries
by client (a date range).
"""

from django.db.models import Count, Q

from .models import DeliveryItem, DeliveryRecord, Product, ProductUnit, StockMovement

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
