from collections import defaultdict
from datetime import date, timedelta
from urllib.parse import urlencode

from django.db.models import Case, Count, IntegerField, Max, Q, Value, When
from django.urls import reverse
from django.utils import timezone

from . import constants as stock_constants
from .services import (
    _active_client_return_item_for_unit,
    _latest_completed_delivery_item_for_unit,
    client_request_line_progress,
)
from .models import (
    ClientRequest,
    ClientRequestLine,
    ReceivingItem,
    Client,
    InternalParty,
    ClientReturnItem,
    ClientReturnRecord,
    ClientUpgradeRecord,
    DeliveryItem,
    DeliveryRecord,
    IssueItem,
    IssueRecord,
    Product,
    ProductGroup,
    ProductUnit,
    ReceivingRecord,
    RemovalItem,
    RemovalRecord,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ReservationRecord,
    StockMovement,
    Supplier,
    Updater,
    is_low_stock_level,
)


def user_can_view_stock(user):
    return user.has_perm(stock_constants.VIEW_PRODUCT) or user.has_perm(
        stock_constants.VIEW_PRODUCT_UNIT
    )


def user_can_use_stock_operations(user):
    return user.has_perm(stock_constants.ADD_PRODUCT_UNIT) or user.has_perm(
        stock_constants.CHANGE_PRODUCT_UNIT
    )


def active_product_count():
    return Product.objects.filter(isactive=True).count()


def product_group_count():
    return ProductGroup.objects.filter(isactive=True).count()


def available_unit_count():
    return ProductUnit.objects.filter(
        status=ProductUnit.STATUS_AVAILABLE,
        isactive=True,
    ).count()


def reserved_unit_count():
    return ProductUnit.objects.filter(
        status=ProductUnit.STATUS_RESERVED,
        isactive=True,
    ).count()


def delivery_record_count():
    # Warranty returns are zero-value hand-backs of repaired units, not sales.
    return DeliveryRecord.objects.filter(isactive=True, is_warranty_return=False).count()


def pending_reservation_count():
    return ReservationRecord.objects.filter(status=ReservationRecord.STATUS_ACTIVE).count()


def pending_issue_count():
    """Assignments that are pending work: active with an expected return date. An
    assignment with no date is permanent and waits for nothing."""
    return IssueRecord.objects.filter(
        status=IssueRecord.STATUS_ACTIVE,
        expected_return_date__isnull=False,
    ).count()


def overdue_issue_count():
    return IssueRecord.objects.filter(
        status=IssueRecord.STATUS_ACTIVE,
        expected_return_date__lt=timezone.localdate(),
    ).count()


def repairs_without_vendor_count():
    return RepairRecord.objects.filter(
        status=RepairRecord.STATUS_ACTIVE,
        vendor__isnull=True,
    ).count()


def pending_repair_count():
    return RepairRecord.objects.filter(status=RepairRecord.STATUS_ACTIVE).count()


# How long an open repair or an active reservation can sit before the Command
# Center lists it under Needs Attention.
STALE_RECORD_DAYS = 30


def long_open_repair_count(days=STALE_RECORD_DAYS):
    return RepairRecord.objects.filter(
        status=RepairRecord.STATUS_ACTIVE,
        repair_date__lt=timezone.localdate() - timedelta(days=days),
    ).count()


def long_held_reservation_count(days=STALE_RECORD_DAYS):
    return ReservationRecord.objects.filter(
        status=ReservationRecord.STATUS_ACTIVE,
        reserved_at__lt=timezone.now() - timedelta(days=days),
    ).count()


# When an open client request needs attention: waiting for its PO for more than
# this many days, or received this many days ago and still not delivered.
CLIENT_REQUEST_PO_WAIT_DAYS = 3
CLIENT_REQUEST_UNDELIVERED_DAYS = 7

# name -> (statuses, date field, days): late once the date is more than that
# many days ago. The Command Center counts and the list rows both use this.
# "undelivered" counts from the received date through the accounting stages.
CLIENT_REQUEST_ATTENTION = {
    "waiting_po": ((ClientRequest.STATUS_WAITING_PO,), "po_sent_date", CLIENT_REQUEST_PO_WAIT_DAYS),
    "overdue_order": ((ClientRequest.STATUS_ORDERED,), "expected_date", 0),
    "undelivered": (ClientRequest.READY_STATUSES, "received_date", CLIENT_REQUEST_UNDELIVERED_DAYS),
}


def client_request_attention(client_request, today=None):
    """The CLIENT_REQUEST_ATTENTION names that apply to this request."""
    today = today or timezone.localdate()
    names = []
    for name, (statuses, field, days) in CLIENT_REQUEST_ATTENTION.items():
        value = getattr(client_request, field)
        if client_request.status in statuses and value and value < today - timedelta(days=days):
            names.append(name)
    return names


def client_request_attention_count(name):
    statuses, field, days = CLIENT_REQUEST_ATTENTION[name]
    cutoff = timezone.localdate() - timedelta(days=days)
    return ClientRequest.objects.filter(status__in=statuses, **{f"{field}__lt": cutoff}).count()


# The Orders board: (key, label, statuses) in board order. The column says what
# the request waits for; delivered and cancelled requests are not on the board.
CLIENT_REQUEST_BOARD_COLUMNS = (
    ("waiting_po", "Waiting for PO", (ClientRequest.STATUS_REQUESTED, ClientRequest.STATUS_WAITING_PO)),
    ("to_order", "To order", (ClientRequest.STATUS_PO_APPROVED,)),
    ("waiting_supplier", "Waiting for supplier", (ClientRequest.STATUS_ORDERED,)),
    ("to_accounting", "To send to accounting", (ClientRequest.STATUS_RECEIVED,)),
    ("waiting_invoice", "Waiting for invoice", (ClientRequest.STATUS_SENT_TO_ACCOUNTING,)),
    ("to_deliver", "To deliver", (ClientRequest.STATUS_INVOICED,)),
)

# The date each stage was reached on.
CLIENT_REQUEST_STAGE_SINCE = {
    ClientRequest.STATUS_REQUESTED: "request_date",
    ClientRequest.STATUS_WAITING_PO: "po_sent_date",
    ClientRequest.STATUS_PO_APPROVED: "po_approved_date",
    ClientRequest.STATUS_ORDERED: "order_date",
    ClientRequest.STATUS_RECEIVED: "received_date",
    ClientRequest.STATUS_SENT_TO_ACCOUNTING: "accounting_sent_date",
    ClientRequest.STATUS_INVOICED: "invoice_date",
}


def client_request_board_column(status):
    for key, _label, statuses in CLIENT_REQUEST_BOARD_COLUMNS:
        if status in statuses:
            return key
    return None


def client_request_days_in_stage(client_request, today=None):
    """Whole days since the request entered its current column, by the server
    date. A stage after Received counts from the later of its own date and the
    received date: a request refilled after a fall back keeps its accounting and
    invoice fields, and re-enters the column on the refill day."""
    field = CLIENT_REQUEST_STAGE_SINCE.get(client_request.status)
    since = getattr(client_request, field) if field else None
    if since is None:
        return None
    if client_request.status in ClientRequest.READY_STATUSES and client_request.received_date:
        since = max(since, client_request.received_date)
    return max(((today or timezone.localdate()) - since).days, 0)


def client_request_stage_counts():
    """{status: number of requests} for the open stages."""
    rows = (
        ClientRequest.objects.filter(status__in=ClientRequest.OPEN_STATUSES)
        .values_list("status")
        .annotate(count=Count("pk"))
        .order_by()
    )
    counts = dict(rows)
    return {status: counts.get(status, 0) for status in ClientRequest.OPEN_STATUSES}


def last_suppliers_for_products(product_ids):
    """{product id: Supplier} the product was last bought from: the newest
    request line that has a supplier, else the newest receiving with one."""
    found = {}
    product_ids = set(product_ids)
    if not product_ids:
        return found
    for line in (
        ClientRequestLine.objects.filter(product_id__in=product_ids, supplier__isnull=False)
        .select_related("supplier")
        .order_by("pk")
    ):
        found[line.product_id] = line.supplier
    missing = product_ids - set(found)
    if missing:
        for item in (
            ReceivingItem.objects.filter(
                product_id__in=missing, isactive=True, receiving__supplier__isnull=False
            )
            .select_related("receiving__supplier")
            .order_by("pk")
        ):
            found[item.product_id] = item.receiving.supplier
    return found


def client_request_stock(client_requests):
    """Everything the stock side says about these requests, in a fixed number of
    queries: active lines, their progress, available units per product and the
    linked reservations, receivings and deliveries."""
    ids = [record.pk for record in client_requests]
    lines = list(
        ClientRequestLine.objects.filter(request_id__in=ids, isactive=True)
        .select_related("product", "supplier")
        .order_by("pk")
    )
    lines_by_request = defaultdict(list)
    for line in lines:
        lines_by_request[line.request_id].append(line)
    for record in client_requests:
        # Old rows were ordered from one supplier at request level: no line has
        # its own, so each reads as the request's supplier.
        own = any(line.supplier_id for line in lines_by_request[record.pk])
        for line in lines_by_request[record.pk]:
            line.effective_supplier = line.supplier or (None if own else record.supplier)
    available = dict(
        ProductUnit.objects.filter(
            product_id__in={line.product_id for line in lines},
            isactive=True,
            status=ProductUnit.STATUS_AVAILABLE,
        )
        .values_list("product_id")
        .annotate(count=Count("pk"))
        .order_by()
    )

    # {request id: {record id: [record, {unit ids}]}}
    reservations = defaultdict(dict)
    reservation_units = {}
    # {request id: [unit row]}: units still held for the request's client.
    held_units = defaultdict(list)
    for item in (
        ReservationItem.objects.filter(request_line__request_id__in=ids)
        .select_related("reservation", "request_line__request", "product_unit__product")
        .order_by("reservation_id", "pk")
    ):
        request_id = item.request_line.request_id
        entry = reservations[request_id].setdefault(item.reservation_id, [item.reservation, set()])
        entry[1].add(item.product_unit_id)
        reservation_units[(item.reservation_id, item.product_unit_id)] = request_id
        reservation = item.reservation
        if (
            item.isactive
            and reservation.status == ReservationRecord.STATUS_ACTIVE
            and reservation.reserved_for_client_id == item.request_line.request.client_id
        ):
            unit = item.product_unit
            held_units[request_id].append(
                {
                    "id": unit.pk,
                    "product": unit.product_id,
                    "product_name": str(unit.product),
                    "serial_number": unit.serial_number,
                    "serial_is_generated": unit.serial_is_generated,
                    "reservation": reservation.pk,
                    "reservation_number": reservation.reservation_number,
                }
            )

    receivings = defaultdict(dict)
    for item in (
        ReceivingItem.objects.filter(request_line__request_id__in=ids)
        .select_related("receiving", "request_line")
        .order_by("receiving_id", "pk")
    ):
        entry = receivings[item.request_line.request_id].setdefault(
            item.receiving_id, [item.receiving, set()]
        )
        entry[1].add(item.product_unit_id)

    deliveries = defaultdict(dict)
    for item in (
        DeliveryItem.objects.filter(
            delivery__from_reservation_id__in={key[0] for key in reservation_units}
        )
        .select_related("delivery")
        .order_by("delivery_id", "pk")
    ):
        request_id = reservation_units.get((item.delivery.from_reservation_id, item.product_unit_id))
        if request_id is None:
            continue
        entry = deliveries[request_id].setdefault(item.delivery_id, [item.delivery, set()])
        entry[1].add(item.product_unit_id)

    return {
        "requests": set(ids),
        "lines": lines_by_request,
        "suggested_suppliers": last_suppliers_for_products({line.product_id for line in lines}),
        "progress": client_request_line_progress(lines),
        "available": available,
        "reservations": reservations,
        "held_units": held_units,
        "receivings": receivings,
        "deliveries": deliveries,
    }


def receivable_client_request_ids():
    """Requests Receive Stock can fill: PO approved or ordered, with something
    still outstanding."""
    lines = list(
        ClientRequestLine.objects.filter(
            isactive=True, request__status__in=ClientRequest.RECEIVABLE_STATUSES
        )
    )
    progress = client_request_line_progress(lines)
    return {line.request_id for line in lines if progress[line.pk]["filled"] < line.quantity}


def client_upgrade_needed_count():
    return ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE
    ).count()


def overdue_client_upgrade_count():
    """Same rule as the Client Upgrades page's Overdue chip: still needs an
    upgrade and its planned date has passed."""
    return ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
        upgrade_date__lt=timezone.localdate(),
    ).count()


def upgrade_week_end(today):
    """Sunday of today's Monday-to-Sunday week."""
    return today + timedelta(days=6 - today.weekday())


def _open_client_upgrades():
    return ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE
    )


def client_upgrades_due_today_count():
    return _open_client_upgrades().filter(upgrade_date=timezone.localdate()).count()


def client_upgrades_due_this_week_count():
    """After today, up to Sunday -- the same rows as the list's This week group."""
    today = timezone.localdate()
    return _open_client_upgrades().filter(
        upgrade_date__gt=today, upgrade_date__lte=upgrade_week_end(today)
    ).count()


def my_open_client_upgrade_count(user):
    return _open_client_upgrades().filter(assigned_to=user).count()


def updater_count():
    return Updater.objects.filter(isactive=True).count()


def upgrade_due_group(status, upgrade_date, today=None):
    """Where an upgrade record belongs, by the server's date: "overdue",
    "today", "week" (after today, up to Sunday), "later" (also undated),
    "upgraded" or "cancelled". The one rule behind the list, the updater page
    and the Command Center."""
    if status != ClientUpgradeRecord.STATUS_NEEDS_UPGRADE:
        return status
    today = today or timezone.localdate()
    if upgrade_date is None or upgrade_date > upgrade_week_end(today):
        return "later"
    if upgrade_date < today:
        return "overdue"
    return "today" if upgrade_date == today else "week"


def updaters_with_counts(today=None):
    """Updaters with their open (overdue / planned) and upgraded record counts."""
    today = today or timezone.localdate()
    open_records = Q(upgrade_records__status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE)
    not_yet_due = Q(upgrade_records__upgrade_date__gte=today) | Q(
        upgrade_records__upgrade_date__isnull=True
    )
    return Updater.objects.annotate(
        overdue_count=Count(
            "upgrade_records",
            filter=open_records & Q(upgrade_records__upgrade_date__lt=today),
        ),
        planned_count=Count("upgrade_records", filter=open_records & not_yet_due),
        upgraded_count=Count(
            "upgrade_records",
            filter=Q(upgrade_records__status=ClientUpgradeRecord.STATUS_UPGRADED),
        ),
    ).select_related("created_by")


def current_versions(client_ids=None):
    """{client id: that client's latest Upgraded record} -- latest upgrade date,
    then the newest record. Its updater is the client's current version."""
    records = ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_UPGRADED, client__isnull=False
    ).select_related("created_by", "cancelled_by", "updater", "assigned_to")
    if client_ids is not None:
        records = records.filter(client_id__in=client_ids)
    latest = {}
    for record in sorted(records, key=lambda row: (row.upgrade_date or date.min, row.pk)):
        latest[record.client_id] = record
    return latest


def upgrade_week(day, today=None):
    """The Monday-to-Sunday week holding `day`, for the "This week" board:
    (week start, week end, overdue, upgrades). Overdue is every open upgrade
    past its date (whatever week is shown); upgrades are the week's open ones
    not yet overdue plus the week's done ones. Cancelled ones never show."""
    today = today or timezone.localdate()
    start = day - timedelta(days=day.weekday())
    end = start + timedelta(days=6)
    records = ClientUpgradeRecord.objects.select_related(
        "created_by", "cancelled_by", "updater", "assigned_to"
    ).order_by("upgrade_date", "upgrade_time", "client_name", "pk")
    overdue = records.filter(
        status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, upgrade_date__lt=today
    )
    week = records.filter(upgrade_date__range=(start, end)).filter(
        Q(status=ClientUpgradeRecord.STATUS_UPGRADED)
        | Q(status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE, upgrade_date__gte=today)
    )
    return start, end, list(overdue), list(week)


def upgraded_report(date_from, date_to):
    """Upgraded records done between the two dates (inclusive), oldest first,
    each with `from_version`: the updater number of the same client's previous
    Upgraded record (same order as current_versions), or "" for none."""
    rows = list(
        ClientUpgradeRecord.objects.filter(
            status=ClientUpgradeRecord.STATUS_UPGRADED,
            upgrade_date__range=(date_from, date_to),
        )
        .select_related("updater", "assigned_to")
        .order_by("upgrade_date", "pk")
    )
    history = defaultdict(list)
    for record in ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_UPGRADED,
        client_id__in={row.client_id for row in rows if row.client_id},
    ).select_related("updater"):
        history[record.client_id].append(record)
    previous = {}
    for records in history.values():
        records.sort(key=lambda row: (row.upgrade_date or date.min, row.pk))
        for before, after in zip(records, records[1:]):
            previous[after.pk] = before.updater.number if before.updater else ""
    for row in rows:
        row.from_version = previous.get(row.pk, "")
    return rows


def rollout_candidates(updater):
    """Every active client, with its current version and the open or completed
    upgrade it already has for this updater (None when it can be planned)."""
    versions = current_versions()
    existing = {}
    for record in ClientUpgradeRecord.objects.filter(
        updater=updater,
        client__isnull=False,
        status__in=(
            ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
            ClientUpgradeRecord.STATUS_UPGRADED,
        ),
    ).order_by("pk"):
        existing.setdefault(record.client_id, record)

    rows = []
    for client in Client.objects.filter(isactive=True):
        version = versions.get(client.pk)
        record = existing.get(client.pk)
        rows.append(
            {
                "id": client.pk,
                "name": client.name,
                "client_code": client.client_code,
                "group": client.group,
                "current_version": version.updater.number if version and version.updater else None,
                "existing": {
                    "id": record.pk,
                    "upgrade_number": record.upgrade_number,
                    "status": record.status,
                }
                if record
                else None,
            }
        )
    return sorted(rows, key=lambda row: row["name"].casefold())


def recent_receiving_count():
    recent_window = timezone.now() - timedelta(days=30)
    return ReceivingRecord.objects.filter(
        crdate__gte=recent_window,
        isactive=True,
    ).count()


def supplier_count():
    return Supplier.objects.filter(isactive=True).count()


def client_count():
    """Open clients: what the Clients page shows first."""
    return Client.objects.filter(isactive=True, is_closed=False).count()


def client_markers():
    """{client id: letters} for every client carrying a marker (s Silverlight,
    c Closed, b Blacklisted), so any page can badge a client it only has the id
    of."""
    markers = {}
    for pk, silverlight, closed, blacklisted in Client.objects.filter(
        Q(is_silverlight=True) | Q(is_closed=True) | Q(is_blacklisted=True)
    ).values_list("pk", "is_silverlight", "is_closed", "is_blacklisted"):
        markers[str(pk)] = ("s" if silverlight else "") + ("c" if closed else "") + ("b" if blacklisted else "")
    return markers


def group_stock_totals():
    """Merged unit counts of every active group, summed across its active member
    products: {group_id: {total, available, reserved, issued, repair, sold,
    removed, member_count}}. One query for all groups. Sold excludes a client's
    own items, the same rule as Product.active_unit_count()."""
    totals = {}
    rows = (
        ProductUnit.objects.filter(
            isactive=True,
            product__isactive=True,
            product__group__isactive=True,
        )
        .values("product__group_id", "status")
        .annotate(count=Count("id"), own=Count("id", filter=Q(owner_client__isnull=True)))
    )
    for row in rows:
        entry = totals.setdefault(row["product__group_id"], _empty_group_totals())
        status = row["status"]
        count = row["own"] if status == ProductUnit.STATUS_SOLD else row["count"]
        if status in ProductUnit.IN_STOCK_STATUSES:
            entry["total"] += count
        if status in entry:
            entry[status] += count

    member_counts = (
        Product.objects.filter(isactive=True, group__isactive=True)
        .values("group_id")
        .annotate(count=Count("id"))
    )
    for row in member_counts:
        totals.setdefault(row["group_id"], _empty_group_totals())["member_count"] = row["count"]
    return totals


def _empty_group_totals():
    return {
        "total": 0,
        "available": 0,
        "reserved": 0,
        "issued": 0,
        "repair": 0,
        "sold": 0,
        "removed": 0,
        "member_count": 0,
    }


def group_members(group_ids):
    """The active member products of the given groups with their own unit counts:
    {group_id: [{id, display_name, sku, total_units, available_units,
    reserved_units, issued_units, repair_units, sold_units, removed_units}]},
    each list sorted by name. Two queries however many groups there are."""
    products = list(
        Product.objects.filter(isactive=True, group_id__in=group_ids).order_by("descript", "sku")
    )
    counts = defaultdict(_empty_group_totals)
    rows = (
        ProductUnit.objects.filter(isactive=True, product__in=products)
        .values("product_id", "status")
        .annotate(count=Count("id"), own=Count("id", filter=Q(owner_client__isnull=True)))
    )
    for row in rows:
        entry = counts[row["product_id"]]
        status = row["status"]
        count = row["own"] if status == ProductUnit.STATUS_SOLD else row["count"]
        if status in ProductUnit.IN_STOCK_STATUSES:
            entry["total"] += count
        if status in entry:
            entry[status] += count

    members = defaultdict(list)
    for product in products:
        entry = counts[product.pk]
        members[product.group_id].append(
            {
                "id": product.pk,
                "display_name": str(product),
                "sku": product.sku,
                "total_units": entry["total"],
                "available_units": entry["available"],
                "reserved_units": entry["reserved"],
                "issued_units": entry["issued"],
                "repair_units": entry["repair"],
                "sold_units": entry["sold"],
                "removed_units": entry["removed"],
            }
        )
    return members


def stock_alert_entries():
    """The things Low Stock / Out of Stock are judged on: one entry per active
    group (merged available count of its active members, judged against the
    group's own Low Stock Alert) and one per ungrouped active product (judged
    against its own). A member of a group is never an entry on its own, so a
    group that has stock never reports a member as out of stock.

    Every place that counts or lists low/out-of-stock stock -- Inventory
    filters, KPI cards, Command Center, the summary API -- goes through this."""
    available = dict(
        ProductUnit.objects.filter(
            isactive=True,
            product__isactive=True,
            status=ProductUnit.STATUS_AVAILABLE,
        )
        .values_list("product_id")
        .annotate(count=Count("id"))
    )
    last_movement = dict(
        StockMovement.objects.values_list("product_id").annotate(last=Max("movement_date"))
    )

    entries = []
    by_group = {}
    products = (
        Product.objects.filter(isactive=True)
        .select_related("category", "group")
        .order_by("descript", "sku")
    )
    for product in products:
        count = available.get(product.pk, 0)
        moved = last_movement.get(product.pk) or date.min
        group = product.group if product.group_id and product.group.isactive else None
        if group is None:
            entries.append(
                {
                    "name": str(product),
                    "category": product.category.name if product.category_id else "",
                    "product": product,
                    "group": None,
                    "available": count,
                    "threshold": product.reorder_stock_level,
                    "last_movement": moved,
                }
            )
            continue
        entry = by_group.get(group.pk)
        if entry is None:
            entry = by_group[group.pk] = {
                "name": group.name,
                "category": product.category.name if product.category_id else "",
                # Alerts link to the first member; its page shows the whole group.
                "product": product,
                "group": group,
                "available": 0,
                "threshold": group.low_stock_alert,
                "last_movement": date.min,
            }
            entries.append(entry)
        entry["available"] += count
        entry["last_movement"] = max(entry["last_movement"], moved)

    for entry in entries:
        entry["is_out"] = entry["available"] == 0
        entry["is_low"] = is_low_stock_level(entry["available"], entry["threshold"])
    return entries


def low_stock_counts():
    entries = stock_alert_entries()
    low_count = sum(1 for entry in entries if entry["is_low"])
    out_of_stock_count = sum(1 for entry in entries if entry["is_out"])
    return low_count, out_of_stock_count


def stock_status_breakdown():
    """Reserved/Issued/Repair counts for the Command Center stock status
    bar chart, plus Available and Total (available + the three bars) as
    separate context figures -- Available is always the dominant status by
    a wide margin, so it's shown as a stat rather than a bar that would
    flatten the other three. "Sold" and "Removed" are deliberately excluded
    entirely: Sold has permanently left inventory (Product Detail's Stock
    Summary panel still shows that count), and Removed is a terminal/
    historical state, not an active stock status alongside Reserved/Issued/
    Repair. This is the only place stock_status_breakdown()'s data is used
    (the chart), so both are dropped from the query itself rather than
    just filtered out of the chart's rendering. "inactive"-status units are
    decommissioned/deactivated stock, not a lifecycle state -- excluded
    here same as everywhere else total_units is computed."""
    counts = {
        row["status"]: row["count"]
        for row in ProductUnit.objects.filter(isactive=True)
        .values("status")
        .annotate(count=Count("id"))
    }
    labels = dict(ProductUnit.STATUS_CHOICES)
    bar_order = (
        ProductUnit.STATUS_RESERVED,
        ProductUnit.STATUS_ISSUED,
        ProductUnit.STATUS_REPAIR,
    )
    bars = [
        {
            "status": status,
            "label": labels[status],
            "count": counts.get(status, 0),
            # Same filtered-inventory link the old per-status KPI cards used
            # (e.g. Reserved Stock) -- each bar/row is now that card's
            # replacement, so it needs the identical href.
            "href": f"{reverse('inventory')}?status={status}",
        }
        for status in bar_order
    ]
    available = counts.get(ProductUnit.STATUS_AVAILABLE, 0)
    total = available + sum(bar["count"] for bar in bars)
    return {"available": available, "total": total, "bars": bars}


def returnable_units(query="", delivery_id=None, limit=30):
    """Sold units a Client Return can pick from, each with the client derived
    from its latest completed delivery. A unit that cannot be returned carries
    a blocked_reason instead of being hidden, so the picker can explain why."""
    units = (
        ProductUnit.objects.filter(status=ProductUnit.STATUS_SOLD, isactive=True)
        .select_related("product", "product__category", "product__model__brand")
        .order_by("serial_number")
    )
    query = (query or "").strip()
    if query:
        units = units.filter(
            Q(serial_number__icontains=query)
            | Q(product__descript__icontains=query)
            | Q(product__sku__icontains=query)
            | Q(product__group__name__icontains=query)
        )
        # Generic (no-serial) units are offered by quantity through
        # returnable_generic_groups, so they would only crowd out real units
        # here; one is listed only when its serial is typed/scanned in full.
        units = units.filter(Q(serial_is_generated=False) | Q(serial_number__iexact=query))
    else:
        units = units.filter(serial_is_generated=False)

    rows = []
    for unit in units[: limit * 4]:
        item = _latest_completed_delivery_item_for_unit(unit)
        latest_return = _active_client_return_item_for_unit(unit)
        if item is not None and delivery_id and item.delivery_id != int(delivery_id):
            continue
        blocked = ""
        client = None
        if item is None:
            blocked = "This unit has no completed delivery."
        elif latest_return is not None and latest_return.delivery_item_id == item.pk:
            blocked = "This unit was already returned under its latest delivery."
        elif item.delivery.client_id is None:
            blocked = "This delivery has no client. Fix the delivery's client first."
        else:
            client = {"id": item.delivery.client_id, "name": item.delivery.client.name}
        rows.append(
            {
                "id": unit.pk,
                "serial_number": unit.serial_number,
                "serial_is_generated": unit.serial_is_generated,
                "product": unit.product_id,
                "product_name": str(unit.product),
                "product_sku": unit.product.sku,
                "status": unit.status,
                "delivery_id": item.delivery_id if item else None,
                "delivery_number": item.delivery.delivery_number if item else "",
                "client": client,
                "blocked_reason": blocked,
            }
        )
        if len(rows) >= limit:
            break
    return rows


def returnable_generic_groups(query="", delivery_id=None, limit=50):
    """Generic (no-serial) sold units a Client Return can pick by quantity: one
    group per (product, client), each with the unit ids ordered oldest delivery
    first. Only units the return service would accept are included; the checks
    mirror create_client_return_record (active, sold, a completed delivery line,
    not already returned under that line, the delivery has a client, and the
    chosen delivery when one is given)."""
    units = list(
        ProductUnit.objects.filter(
            status=ProductUnit.STATUS_SOLD, isactive=True, serial_is_generated=True
        ).select_related("product", "product__category", "product__model__brand")
    )
    query = (query or "").strip().lower()
    if query:
        # The serial of a generic unit is not something a person searches for.
        units = [
            unit
            for unit in units
            if query in str(unit.product).lower()
            or query in (unit.product.sku or "").lower()
            or query in unit.product.descript.lower()
        ]
    if not units:
        return []
    unit_ids = [unit.pk for unit in units]

    latest_item = {}
    for item in (
        DeliveryItem.objects.filter(
            product_unit_id__in=unit_ids,
            isactive=True,
            delivery__isactive=True,
            delivery__status=DeliveryRecord.STATUS_COMPLETED,
        )
        .select_related("delivery", "delivery__client")
        .order_by("pk")
    ):
        latest_item[item.product_unit_id] = item  # the newest line wins
    latest_return_item_id = {}
    for return_item in ClientReturnItem.objects.filter(
        product_unit_id__in=unit_ids, isactive=True
    ).order_by("pk"):
        latest_return_item_id[return_item.product_unit_id] = return_item.delivery_item_id

    groups = {}
    for unit in units:
        item = latest_item.get(unit.pk)
        if item is None or latest_return_item_id.get(unit.pk) == item.pk:
            continue
        if item.delivery.client_id is None:
            continue
        if delivery_id and item.delivery_id != int(delivery_id):
            continue
        key = (unit.product_id, item.delivery.client_id)
        group = groups.setdefault(
            key,
            {
                "product": unit.product_id,
                "product_name": str(unit.product),
                "product_sku": unit.product.sku,
                "client": {"id": item.delivery.client_id, "name": item.delivery.client.name},
                "units": [],
            },
        )
        group["units"].append((item.delivery.delivery_date, item.pk, unit.pk))

    rows = []
    for group in groups.values():
        ordered = sorted(group.pop("units"))
        group["unit_ids"] = [unit_pk for _date, _item_pk, unit_pk in ordered]
        group["count"] = len(group["unit_ids"])
        rows.append(group)
    rows.sort(key=lambda row: (row["product_name"], row["client"]["name"]))
    return rows[:limit]


# What a step of a unit's life is, for the timeline's marker: one word per
# movement type, so the serial lookup page needs no movement type list.
MOVEMENT_STEP_KINDS = {
    StockMovement.TYPE_RECEIVED: "received",
    StockMovement.TYPE_MANUAL_ADD: "received",
    StockMovement.TYPE_CLIENT_ITEM_RECEIVED: "received",
    StockMovement.TYPE_RESERVED: "reserved",
    StockMovement.TYPE_RESERVATION_RELEASED: "released",
    StockMovement.TYPE_DELIVERED: "delivered",
    StockMovement.TYPE_REPAIR_RETURNED_TO_CLIENT: "delivered",
    StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE: "returned",
    StockMovement.TYPE_CLIENT_RETURNED_REPAIR: "returned",
    StockMovement.TYPE_ISSUE_RETURNED: "returned",
    StockMovement.TYPE_ISSUED: "assigned",
    StockMovement.TYPE_SENT_TO_REPAIR: "repair",
    StockMovement.TYPE_REPAIR_RESOLVED: "repair",
    StockMovement.TYPE_REPAIR_DEACTIVATED: "repair",
    StockMovement.TYPE_REMOVED: "removed",
    StockMovement.TYPE_RECEIVING_CANCELLED: "cancelled",
    StockMovement.TYPE_DELIVERY_CANCELLED: "cancelled",
    StockMovement.TYPE_CLIENT_RETURN_CANCELLED: "cancelled",
    StockMovement.TYPE_MANUAL_UPDATE: "updated",
}


def unit_journey(unit):
    """Ordered steps of one unit's life, built from its stock movements and the
    records they link to, e.g. Sold to Acme (DLV-..) -> Returned (RET-..) ->
    Repair (RPR-.., vendor) -> Returned to Acme (DLV-..)."""
    movements = (
        unit.movements.select_related(
            "receiving_record",
            "delivery_record",
            "delivery_record__client",
            "client_return_record",
            "client_return_record__client",
            "repair_record",
            "repair_record__vendor",
            "repair_record__source_client",
            "reservation_record",
            "reservation_record__reserved_for_client",
            "reservation_record__reserved_for_supplier",
            "reservation_record__reserved_for_internal",
            "issue_record",
            "issue_record__assigned_to",
            "receiving_record__supplier",
            "removal_record",
            "performed_by",
        )
        .order_by("movement_date", "crdate", "pk")
    )
    # How a plain step reads before the name: "Assigned to Rami".
    party_words = {
        StockMovement.TYPE_RECEIVED: "from",
        StockMovement.TYPE_RESERVED: "for",
        StockMovement.TYPE_ISSUED: "to",
        StockMovement.TYPE_ISSUE_RETURNED: "by",
    }

    def step(movement, label, reference="", href="", kind=None):
        return {
            "date": movement.movement_date,
            "label": label,
            "reference": reference,
            "href": href,
            "movement_type": movement.movement_type,
            "kind": kind or MOVEMENT_STEP_KINDS.get(movement.movement_type, "other"),
            "by": _user_display_name(movement.performed_by) if movement.performed_by_id else "",
        }

    def delivery_href(delivery):
        return reverse("operations_delivery_detail", kwargs={"pk": delivery.pk})

    def return_href(client_return):
        return reverse("operations_client_return_detail", kwargs={"pk": client_return.pk})

    def repair_label(repair):
        vendor = repair.vendor.name if repair.vendor_id else "no vendor"
        return f"Repair ({repair.repair_number}, {vendor})"

    # The other steps link to whichever record the movement belongs to.
    record_pages = (
        ("delivery_record_id", "operations_delivery_detail"),
        ("client_return_record_id", "operations_client_return_detail"),
        ("receiving_record_id", "operations_receiving_detail"),
        ("reservation_record_id", "operations_reservation_detail"),
        ("issue_record_id", "operations_issue_detail"),
        ("repair_record_id", "operations_repair_detail"),
        ("removal_record_id", "operations_removal_detail"),
    )

    def record_href(movement):
        for field, url_name in record_pages:
            record_id = getattr(movement, field)
            if record_id:
                return reverse(url_name, kwargs={"pk": record_id})
        return ""

    steps = []
    for m in movements:
        kind = m.movement_type
        delivery = m.delivery_record
        client_return = m.client_return_record
        repair = m.repair_record
        if kind == m.TYPE_DELIVERED and delivery:
            client_name = delivery.client.name if delivery.client_id else delivery.customer_name
            steps.append(step(m, f"Sold to {client_name} ({delivery.delivery_number})", delivery.delivery_number, delivery_href(delivery)))
        elif kind in (m.TYPE_CLIENT_RETURNED_AVAILABLE, m.TYPE_CLIENT_RETURNED_REPAIR) and client_return:
            suffix = " - back in stock" if kind == m.TYPE_CLIENT_RETURNED_AVAILABLE else ""
            returned_by = client_return.client.name if client_return.client_id else client_return.customer_name
            by_text = f" by {returned_by}" if returned_by else ""
            steps.append(step(m, f"Returned{by_text} ({client_return.return_number}){suffix}", client_return.return_number, return_href(client_return)))
            if kind == m.TYPE_CLIENT_RETURNED_REPAIR and repair:
                steps.append(step(m, repair_label(repair), repair.repair_number, reverse("operations_repair_detail", kwargs={"pk": repair.pk}), "repair"))
        elif kind == m.TYPE_SENT_TO_REPAIR and repair:
            steps.append(step(m, repair_label(repair), repair.repair_number, reverse("operations_repair_detail", kwargs={"pk": repair.pk})))
        elif kind == m.TYPE_REPAIR_RETURNED_TO_CLIENT and delivery:
            client_name = delivery.client.name if delivery.client_id else delivery.customer_name
            steps.append(step(m, f"Returned to {client_name} ({delivery.delivery_number})", delivery.delivery_number, delivery_href(delivery)))
        elif kind == m.TYPE_REPAIR_RESOLVED and repair:
            steps.append(step(m, f"Repair completed - back in stock ({repair.repair_number})", repair.repair_number, reverse("operations_repair_detail", kwargs={"pk": repair.pk})))
        else:
            label = m.type_label
            party = movement_party(m)
            if party and party[2]:
                word = party_words.get(kind)
                label = f"{label} {word} {party[2]}" if word else f"{label} - {party[2]}"
            steps.append(step(m, f"{label} ({m.reference})" if m.reference else label, m.reference, record_href(m)))
    return steps


RECENT_ACTIVITY_LIMIT = 8


def _items_summary(record, fallback_label):
    # Unlike delivery/receiving items, Reservation/Issue/Repair items get
    # isactive=False once released/returned/resolved -- that only means the
    # unit has moved on to a new claim, not that the record's history should
    # be blanked out. Show every item ever linked to the record so concluded
    # records still display real product info instead of the fallback.
    items = list(record.items.all())
    if not items:
        return fallback_label
    if len(items) == 1:
        return f"1 {items[0].product}"
    return f"{len(items)} stock units"


def recent_stock_activity(user, limit=RECENT_ACTIVITY_LIMIT, offset=0):
    """Merge the most recent record of every stock-movement workflow type
    the given user can view, newest first. When a new record type/model is
    added to the app, add its group here too -- see the standing rule in
    CLAUDE.md (the same one that applies to global_search()).

    `offset`/`limit` support the Command Center "Recent Activity" infinite
    scroll: fetching the top `offset + limit` rows from every type (instead
    of a fixed cap) before merging and slicing is what guarantees the
    global page [offset:offset+limit] is correct regardless of how the
    activity is distributed across types -- see recent_activity_page()."""
    activity = []
    per_type_limit = offset + limit

    if user.has_perm(stock_constants.VIEW_DELIVERY_RECORD):
        deliveries = (
            DeliveryRecord.objects.filter(isactive=True)
            .select_related("created_by", "client")
            .prefetch_related("items__product")
            .order_by("-crdate")[:per_type_limit]
        )
        for delivery in deliveries:
            activity.append(
                {
                    "type": "Delivery",
                    "reference": delivery.delivery_number,
                    "related": delivery_record_summary(delivery),
                    "party": delivery.client.name if delivery.client_id else delivery.customer_name,
                    "client_id": delivery.client_id,
                    "user": _user_display_name(delivery.created_by)
                    if delivery.created_by
                    else "",
                    "date": delivery.delivery_date,
                    "status": "Warranty return" if delivery.is_warranty_return else "Delivered",
                    "status_class": "delivered",
                    "href": reverse("operations_delivery_detail", kwargs={"pk": delivery.pk}),
                }
            )

    if user.has_perm(stock_constants.VIEW_RECEIVING_RECORD):
        receiving_records = (
            ReceivingRecord.objects.filter(isactive=True)
            .select_related("supplier", "created_by")
            .prefetch_related("items__product")
            .order_by("-crdate")[:per_type_limit]
        )
        for receiving in receiving_records:
            activity.append(
                {
                    "type": "Receiving",
                    "reference": receiving.receiving_number,
                    "related": receiving_record_summary(receiving),
                    "party": receiving.supplier.name if receiving.supplier_id else "",
                    "user": _user_display_name(receiving.created_by)
                    if receiving.created_by
                    else "",
                    "date": receiving.received_date,
                    "status": "Received",
                    "status_class": "received",
                    "href": reverse("operations_receiving_detail", kwargs={"pk": receiving.pk}),
                }
            )

    if user.has_perm(stock_constants.VIEW_RESERVATION_RECORD):
        reservations = (
            ReservationRecord.objects.filter(isactive=True)
            .select_related("reserved_by")
            .prefetch_related("items__product")
            .order_by("-reserved_at")[:per_type_limit]
        )
        for reservation in reservations:
            activity.append(
                {
                    "type": "Reservation",
                    "reference": reservation.reservation_number,
                    "related": _items_summary(reservation, "Reservation record"),
                    "party": reservation.reserved_for,
                    "client_id": reservation.reserved_for_client_id,
                    "user": _user_display_name(reservation.reserved_by)
                    if reservation.reserved_by
                    else "",
                    "date": timezone.localdate(reservation.reserved_at) if reservation.reserved_at else None,
                    "status": "Reserved",
                    "status_class": "reserved",
                    "href": reverse("operations_reservation_detail", kwargs={"pk": reservation.pk}),
                }
            )

    if user.has_perm(stock_constants.VIEW_ISSUE_RECORD):
        issues = (
            IssueRecord.objects.filter(isactive=True)
            .select_related("issued_by")
            .prefetch_related("items__product")
            .order_by("-issue_date")[:per_type_limit]
        )
        for issue in issues:
            activity.append(
                {
                    "type": "Assignment",
                    "reference": issue.issue_number,
                    "related": _items_summary(issue, "Assignment record"),
                    "party": issue.issued_to,
                    "user": _user_display_name(issue.issued_by) if issue.issued_by else "",
                    "date": issue.issue_date,
                    "status": "Temporary" if issue.expected_return_date else "Assigned",
                    "status_class": "issued",
                    "href": reverse("operations_issue_detail", kwargs={"pk": issue.pk}),
                }
            )

    if user.has_perm(stock_constants.VIEW_REPAIR_RECORD):
        repairs = (
            RepairRecord.objects.filter(isactive=True)
            .select_related("sent_by")
            .prefetch_related("items__product")
            .order_by("-repair_date")[:per_type_limit]
        )
        for repair in repairs:
            activity.append(
                {
                    "type": "Repair",
                    "reference": repair.repair_number,
                    "related": _items_summary(repair, "Repair record"),
                    "party": "",
                    "user": _user_display_name(repair.sent_by) if repair.sent_by else "",
                    "date": repair.repair_date,
                    "status": "In Repair",
                    "status_class": "repair",
                    "href": reverse("operations_repair_detail", kwargs={"pk": repair.pk}),
                }
            )

    if user.has_perm(stock_constants.VIEW_CLIENT_RETURN_RECORD):
        client_returns = (
            ClientReturnRecord.objects.filter(isactive=True)
            .select_related("received_by", "client")
            .prefetch_related("items__product")
            .order_by("-return_date")[:per_type_limit]
        )
        for client_return in client_returns:
            activity.append(
                {
                    "type": "Client Return",
                    "reference": client_return.return_number,
                    "related": _items_summary(client_return, "Client return record"),
                    "party": client_return.client.name
                    if client_return.client_id
                    else client_return.customer_name,
                    "client_id": client_return.client_id,
                    "user": _user_display_name(client_return.received_by)
                    if client_return.received_by
                    else "",
                    "date": client_return.return_date,
                    "status": "Returned",
                    "status_class": "released",
                    "href": reverse(
                        "operations_client_return_detail", kwargs={"pk": client_return.pk}
                    ),
                }
            )

    if user.has_perm(stock_constants.VIEW_REMOVAL_RECORD):
        removals = (
            RemovalRecord.objects.filter(isactive=True)
            .select_related("removed_by")
            .prefetch_related("items__product")
            .order_by("-removal_date")[:per_type_limit]
        )
        for removal in removals:
            activity.append(
                {
                    "type": "Removal",
                    "reference": removal.removal_number,
                    "related": _items_summary(removal, "Removal record"),
                    "party": "",
                    "user": _user_display_name(removal.removed_by)
                    if removal.removed_by
                    else "",
                    "date": removal.removal_date,
                    "status": "Removed",
                    "status_class": "removed",
                    "href": reverse("operations_removal_detail", kwargs={"pk": removal.pk}),
                }
            )

    activity.sort(key=lambda item: str(item["date"] or ""), reverse=True)
    return activity[offset:offset + limit]


def recent_activity_page(user, limit=RECENT_ACTIVITY_LIMIT, offset=0):
    """One page of recent_stock_activity() plus whether another page exists,
    for the Command Center "Recent Activity" infinite scroll."""
    page = recent_stock_activity(user, limit=limit + 1, offset=offset)
    has_more = len(page) > limit
    return page[:limit], has_more


def low_stock_alerts(limit=4):
    candidates = [entry for entry in stock_alert_entries() if entry["is_low"]]
    # Closest to zero first -- the most urgent restocks lead the preview,
    # not whichever products happen to sort first alphabetically.
    candidates.sort(key=lambda entry: (entry["available"], entry["name"]))

    return [
        {
            "productName": entry["name"],
            "category": entry["category"],
            "availableQuantity": entry["available"],
            "reorderThreshold": entry["threshold"],
            "isGroup": entry["group"] is not None,
            "href": reverse("inventory_product_detail", kwargs={"pk": entry["product"].pk}),
            "status": "Low Stock",
            "status_class": "low_stock",
        }
        for entry in candidates[:limit]
    ]


def out_of_stock_products(limit=4):
    candidates = [entry for entry in stock_alert_entries() if entry["is_out"]]
    # Most-recently-gone-out-of-stock first. There's no dedicated "went out
    # of stock at" timestamp and no sales/demand history to rank by instead,
    # so the latest StockMovement touching the product (received, sold,
    # removed, etc.) -- for a group, any of its members -- is the best
    # available proxy for "when did this actually run out". Entries with no
    # movement history at all sort last.
    candidates.sort(key=lambda entry: entry["last_movement"], reverse=True)

    return [
        {
            "productName": entry["name"],
            "category": entry["category"],
            "isGroup": entry["group"] is not None,
            "href": reverse("inventory_product_detail", kwargs={"pk": entry["product"].pk}),
            "status": "Out of Stock",
            "status_class": "out_of_stock",
        }
        for entry in candidates[:limit]
    ]


def delivery_record_summary(delivery):
    items = [item for item in delivery.items.all() if item.isactive]
    if not items:
        return "Delivery record"
    if len(items) == 1:
        return f"1 {items[0].product}"
    return f"{len(items)} stock units"


def receiving_record_summary(receiving):
    items = [item for item in receiving.items.all() if item.isactive]
    total_quantity = sum(item.quantity for item in items)
    if not items:
        return "Receiving record"
    if total_quantity == 1:
        return f"1 {items[0].product}"
    return f"{total_quantity} stock units"


def _user_display_name(user):
    full_name = user.get_full_name().strip()
    return full_name or user.get_username()


GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2
GLOBAL_SEARCH_RESULT_LIMIT = 5


def _search_group(key, label, queryset, mapper, limit):
    total = queryset.count()
    if not total:
        return None
    return {
        "key": key,
        "label": label,
        "count": total,
        "results": [mapper(obj) for obj in queryset[:limit]],
    }


def _stock_count_annotations(units_path, extra_filter=Q()):
    """Available and in-stock unit counts as queryset annotations, with the same
    definitions as Product.available_units and Product.total_units."""
    active = extra_filter & Q(**{f"{units_path}__isactive": True})
    return {
        "search_available_units": Count(
            units_path,
            filter=active & Q(**{f"{units_path}__status": ProductUnit.STATUS_AVAILABLE}),
        ),
        "search_total_units": Count(
            units_path,
            filter=active & Q(**{f"{units_path}__status__in": ProductUnit.IN_STOCK_STATUSES}),
        ),
    }


def _search_stock_fields(user, obj, filter_name):
    """The stock counts of a product or group result, plus the link to its
    available units for users who can view stock units."""
    units_href = ""
    if user.has_perm(stock_constants.VIEW_PRODUCT_UNIT):
        params = {"view": "units", filter_name: obj.pk, "status": ProductUnit.STATUS_AVAILABLE}
        units_href = reverse("inventory") + "?" + urlencode(params)
    return {
        "available_units": obj.search_available_units,
        "total_units": obj.search_total_units,
        "units_href": units_href,
    }


def serial_matches(query, units):
    """Units whose serial contains `query`: the exact serial first, then serials
    starting with it, then the rest. Global search and the serial lookup page
    share this order."""
    rank = Case(
        When(serial_number__iexact=query, then=Value(0)),
        When(serial_number__istartswith=query, then=Value(1)),
        default=Value(2),
        output_field=IntegerField(),
    )
    return (
        units.filter(serial_number__icontains=query)
        .annotate(serial_rank=rank)
        .order_by("serial_rank", "serial_number")
    )


def _unit_search_results(units):
    """Search rows for these units, "Product - Status" plus who has the unit when
    someone does. Where each unit is comes from one bulk lookup, not one per
    unit. Each row opens the serial lookup page."""
    locations = unit_locations(
        [(unit.pk, unit.status, unit.owner_client.name if unit.owner_client_id else None) for unit in units]
    )
    rows = []
    for unit in units:
        parts = [unit.product.descript, unit.status_label, locations[unit.pk].get("holder")]
        rows.append(
            {
                "id": unit.pk,
                # A made-up serial is not shown; the link still carries it.
                "title": "No serial" if unit.serial_is_generated else unit.serial_number,
                "subtitle": " - ".join(part for part in parts if part),
                "href": reverse("serial_lookup") + "?" + urlencode({"q": unit.serial_number, "unit": unit.pk}),
            }
        )
    return rows


def _updater_search_subtitle(updater):
    released = (
        f"Released {updater.release_date:%d %b %Y}" if updater.release_date else "No release date"
    )
    return released if updater.isactive else f"{released} - Inactive"


def global_search(user, query, limit=GLOBAL_SEARCH_RESULT_LIMIT):
    """Search across every record type the given user can view.

    Every group here corresponds to one searchable model. When a new record
    type/model is added to the app, add its group here too -- see the
    standing rule in CLAUDE.md.
    """
    query = (query or "").strip()
    groups = []
    if len(query) < GLOBAL_SEARCH_MIN_QUERY_LENGTH:
        return groups

    if user.has_perm(stock_constants.VIEW_PRODUCT):
        matches = Product.objects.filter(isactive=True).filter(
            Q(descript__icontains=query)
            | Q(sku__icontains=query)
            | Q(barcode__icontains=query)
            | Q(group__name__icontains=query)
        ).annotate(**_stock_count_annotations("units")).order_by("descript")
        group = _search_group(
            "products",
            "Products",
            matches,
            lambda product: {
                "id": product.pk,
                "title": product.descript,
                "subtitle": product.sku,
                "href": reverse("inventory_product_detail", kwargs={"pk": product.pk}),
                **_search_stock_fields(user, product, "product"),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_PRODUCT_GROUP):
        # A group's numbers merge its active member products, as group_stock_totals() does.
        matches = (
            ProductGroup.objects.filter(isactive=True, name__icontains=query)
            .annotate(**_stock_count_annotations("products__units", Q(products__isactive=True)))
            .order_by("name")
        )
        group = _search_group(
            "product_groups",
            "Product Groups",
            matches,
            lambda product_group: {
                "id": product_group.pk,
                "title": product_group.name,
                "subtitle": "Product group",
                "href": reverse("inventory_groups") + "?" + urlencode({"open": product_group.pk}),
                **_search_stock_fields(user, product_group, "group"),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_PRODUCT_UNIT) and user.has_perm(stock_constants.VIEW_PRODUCT):
        matches = (
            serial_matches(query, ProductUnit.objects.filter(isactive=True))
            .select_related("product", "owner_client")
            .prefetch_related("issue_items__issue")
        )
        shown = list(matches[:limit])
        if shown:
            groups.append(
                {
                    "key": "stock_units",
                    "label": "Stock Units",
                    "count": len(shown) if len(shown) < limit else matches.count(),
                    "results": _unit_search_results(shown),
                }
            )

    if user.has_perm(stock_constants.VIEW_SUPPLIER):
        matches = Supplier.objects.filter(isactive=True).filter(
            Q(name__icontains=query) | Q(contact_person__icontains=query)
        ).order_by("name")
        group = _search_group(
            "suppliers",
            "Suppliers",
            matches,
            lambda supplier: {
                "id": supplier.pk,
                "title": supplier.name,
                "subtitle": supplier.contact_person or supplier.phone or "",
                "href": reverse("supplier_detail", kwargs={"pk": supplier.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_INTERNAL_PARTY):
        matches = InternalParty.objects.filter(
            kind=InternalParty.KIND_EMPLOYEE, isactive=True
        ).filter(Q(name__icontains=query) | Q(department__icontains=query)).order_by("name")
        group = _search_group(
            "employees",
            "Employees",
            matches,
            lambda party: {
                "id": party.pk,
                "title": party.name,
                "subtitle": party.department,
                "href": f"{reverse('employees')}?{urlencode({'q': party.name})}",
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_CLIENT):
        # Closed clients are always findable, whatever their active flag.
        matches = Client.objects.filter(Q(isactive=True) | Q(is_closed=True)).filter(
            Q(name__icontains=query)
            | Q(client_code__icontains=query)
            | Q(group__icontains=query)
            | Q(contact_person__icontains=query)
        ).order_by("name")
        group = _search_group(
            "clients",
            "Clients",
            matches,
            lambda client: {
                "id": client.pk,
                "title": client.name,
                "subtitle": " - ".join(
                    part
                    for part in (client.client_code, client.group, client.contact_person or client.phone)
                    if part
                ),
                "client_id": client.pk,
                "href": reverse("client_detail", kwargs={"pk": client.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_CLIENT_REQUEST):
        matches = ClientRequest.objects.select_related("client").filter(
            Q(request_number__icontains=query)
            | Q(client__name__icontains=query)
            | Q(reference__icontains=query)
            | Q(quotation_number__icontains=query)
            | Q(po_number__icontains=query)
            | Q(supplier__name__icontains=query)
            | Q(lines__supplier__name__icontains=query)
        ).distinct().order_by("-request_date", "-request_number")
        group = _search_group(
            "client_requests",
            "Client Requests",
            matches,
            lambda client_request: {
                "id": client_request.pk,
                "title": client_request.request_number,
                "client_id": client_request.client_id,
                "subtitle": f"{client_request.client.name} - {client_request.get_status_display()}",
                "href": reverse("operations_client_request_detail", kwargs={"pk": client_request.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_RECEIVING_RECORD):
        matches = ReceivingRecord.objects.select_related("supplier").filter(
            Q(receiving_number__icontains=query)
            | Q(po_number__icontains=query)
            | Q(supplier_invoice_number__icontains=query)
            | Q(supplier__name__icontains=query)
        ).order_by("-received_date", "-receiving_number")
        group = _search_group(
            "receiving_records",
            "Receiving Records",
            matches,
            lambda receiving: {
                "id": receiving.pk,
                "title": receiving.receiving_number,
                "subtitle": receiving.supplier.name if receiving.supplier_id else "Manual entry",
                "href": reverse("operations_receiving_detail", kwargs={"pk": receiving.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_DELIVERY_RECORD):
        matches = DeliveryRecord.objects.select_related("client").filter(
            Q(delivery_number__icontains=query)
            | Q(invoice_number__icontains=query)
            | Q(client__name__icontains=query)
            | Q(customer_name__icontains=query)
            | Q(receiver_name__icontains=query)
        ).order_by("-delivery_date", "-delivery_number")
        group = _search_group(
            "delivery_records",
            "Delivery Records",
            matches,
            lambda delivery: {
                "id": delivery.pk,
                "title": delivery.delivery_number,
                "client_id": delivery.client_id,
                "subtitle": delivery.client.name if delivery.client_id else delivery.customer_name,
                "href": reverse("operations_delivery_detail", kwargs={"pk": delivery.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_RESERVATION_RECORD):
        matches = ReservationRecord.objects.filter(
            Q(reservation_number__icontains=query)
            | Q(reserved_for__icontains=query)
            | Q(reserved_for_client__name__icontains=query)
            | Q(reserved_for_supplier__name__icontains=query)
            | Q(reserved_for_internal__name__icontains=query)
            | Q(reason__icontains=query)
        ).order_by("-reserved_at", "-reservation_number")
        group = _search_group(
            "reservations",
            "Reservations",
            matches,
            lambda reservation: {
                "id": reservation.pk,
                "title": reservation.reservation_number,
                "client_id": reservation.reserved_for_client_id,
                "subtitle": reservation.reserved_for,
                "href": reverse("operations_reservation_detail", kwargs={"pk": reservation.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_UPDATER):
        # Inactive updaters are included: old versions still need finding.
        matches = Updater.objects.filter(
            Q(number__icontains=query) | Q(notes__icontains=query)
        ).order_by("-number")
        group = _search_group(
            "updaters",
            "Updaters",
            matches,
            lambda updater: {
                "id": updater.pk,
                "title": updater.number,
                "subtitle": _updater_search_subtitle(updater),
                "href": reverse("operations_updater_detail", kwargs={"pk": updater.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_CLIENT_UPGRADE_RECORD):
        matches = ClientUpgradeRecord.objects.filter(
            Q(upgrade_number__icontains=query)
            | Q(client_name__icontains=query)
            | Q(updater__number__icontains=query)
        ).order_by("-upgrade_date", "-upgrade_number")
        group = _search_group(
            "client_upgrades",
            "Client Upgrades",
            matches,
            lambda upgrade: {
                "id": upgrade.pk,
                "title": upgrade.upgrade_number,
                "client_id": upgrade.client_id,
                "subtitle": f"{upgrade.client_name} - {upgrade.get_status_display()}",
                "href": reverse("operations_client_upgrade_detail", kwargs={"pk": upgrade.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_ISSUE_RECORD):
        matches = IssueRecord.objects.filter(
            Q(issue_number__icontains=query)
            | Q(issued_to__icontains=query)
            | Q(assigned_to__name__icontains=query)
            | Q(reason__icontains=query)
        ).order_by("-issue_date", "-issue_number")
        group = _search_group(
            "temporary_assignments",
            "Assignments",
            matches,
            lambda issue: {
                "id": issue.pk,
                "title": issue.issue_number,
                "subtitle": issue.issued_to,
                "href": reverse("operations_issue_detail", kwargs={"pk": issue.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_REPAIR_RECORD):
        matches = RepairRecord.objects.filter(
            Q(repair_number__icontains=query)
            | Q(repair_reason__icontains=query)
            | Q(vendor__name__icontains=query)
            | Q(source_client__name__icontains=query)
            | Q(source_internal__name__icontains=query)
        ).order_by("-repair_date", "-repair_number")
        group = _search_group(
            "repairs",
            "Repairs",
            matches,
            lambda repair: {
                "id": repair.pk,
                "title": repair.repair_number,
                "subtitle": repair.repair_reason,
                "href": reverse("operations_repair_detail", kwargs={"pk": repair.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_REMOVAL_RECORD):
        matches = RemovalRecord.objects.filter(
            Q(removal_number__icontains=query)
            | Q(reason__icontains=query)
            | Q(notes__icontains=query)
        ).order_by("-removal_date", "-removal_number")
        group = _search_group(
            "removals",
            "Removals",
            matches,
            lambda removal: {
                "id": removal.pk,
                "title": removal.removal_number,
                "subtitle": removal.get_reason_display(),
                "href": reverse("operations_removal_detail", kwargs={"pk": removal.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_CLIENT_RETURN_RECORD):
        matches = ClientReturnRecord.objects.select_related("client").filter(
            Q(return_number__icontains=query)
            | Q(client__name__icontains=query)
            | Q(customer_name__icontains=query)
            | Q(received_from__icontains=query)
            | Q(reason__icontains=query)
        ).order_by("-return_date", "-return_number")
        group = _search_group(
            "client_returns",
            "Client Returns",
            matches,
            lambda client_return: {
                "id": client_return.pk,
                "title": client_return.return_number,
                "client_id": client_return.client_id,
                "subtitle": client_return.client.name if client_return.client_id else client_return.customer_name,
                "href": reverse("operations_client_return_detail", kwargs={"pk": client_return.pk}),
            },
            limit,
        )
        if group:
            groups.append(group)

    if user.has_perm(stock_constants.VIEW_INCOMING_QUOTATION):
        from apps.quotes.models import IncomingQuotation

        matches = IncomingQuotation.objects.select_related("client").filter(
            Q(quote_number__icontains=query)
            | Q(client_name__icontains=query)
            | Q(client__name__icontains=query)
            | Q(subject__icontains=query)
        )
        page = reverse("operations_incoming_quotations")
        group = _search_group(
            "incoming_quotations",
            "Incoming Quotations",
            matches,
            lambda quotation: {
                "id": quotation.pk,
                "title": quotation.quote_number or quotation.attachment_name,
                "subtitle": " - ".join(
                    part
                    for part in (
                        quotation.client.name if quotation.client_id else quotation.client_name,
                        quotation.get_status_display(),
                    )
                    if part
                ),
                "href": f"{page}?"
                + urlencode({"status": quotation.status, "q": quotation.quote_number or quotation.attachment_name}),
            },
            limit,
        )
        if group:
            groups.append(group)

    return groups


def unit_locations(units):
    """Where each unit is right now, for the Inventory Stock Units view:
    {unit_id: {"text", "href"}}, the href pointing at the record that holds it.
    "holder" names who has the unit (client, employee or supplier) when someone
    does, and "for" whose item a repair is.

    `units` is a list of (id, status, owner_client_name). One bulk query per
    status, never one per unit, so a long unit list stays fast."""
    ids_by_status = defaultdict(list)
    for unit_id, status, _owner in units:
        ids_by_status[status].append(unit_id)
    locations = {}

    for item in ReservationItem.objects.filter(
        product_unit_id__in=ids_by_status[ProductUnit.STATUS_RESERVED],
        reservation__status=ReservationRecord.STATUS_ACTIVE,
    ).select_related("reservation"):
        locations[item.product_unit_id] = {
            "text": f"Reserved for {item.reservation.reserved_for}",
            "holder": item.reservation.reserved_for,
            "client_id": item.reservation.reserved_for_client_id,
            "href": reverse("operations_reservation_detail", kwargs={"pk": item.reservation_id}),
        }

    for item in IssueItem.objects.filter(
        product_unit_id__in=ids_by_status[ProductUnit.STATUS_ISSUED],
        issue__status=IssueRecord.STATUS_ACTIVE,
    ).select_related("issue"):
        locations[item.product_unit_id] = {
            "text": f"With {item.issue.issued_to}",
            "holder": item.issue.issued_to,
            "href": reverse("operations_issue_detail", kwargs={"pk": item.issue_id}),
        }

    for item in RepairItem.objects.filter(
        product_unit_id__in=ids_by_status[ProductUnit.STATUS_REPAIR],
        repair__status=RepairRecord.STATUS_ACTIVE,
    ).select_related("repair", "repair__vendor", "repair__source_client", "repair__source_internal"):
        repair = item.repair
        location = {
            "text": f"At {repair.vendor.name}" if repair.vendor_id else "In repair, no supplier",
            "href": reverse("operations_repair_detail", kwargs={"pk": item.repair_id}),
        }
        if repair.vendor_id:
            location["holder"] = repair.vendor.name
        owner = repair.source_client or repair.source_internal
        if owner is not None:
            location["text"] += f", for {owner.name}"
            location["for"] = owner.name
            location["client_id"] = repair.source_client_id
        locations[item.product_unit_id] = location

    # Oldest first, so the latest completed delivery of a unit wins.
    for item in (
        DeliveryItem.objects.filter(
            product_unit_id__in=ids_by_status[ProductUnit.STATUS_SOLD],
            isactive=True,
            delivery__isactive=True,
            delivery__status=DeliveryRecord.STATUS_COMPLETED,
        )
        .select_related("delivery", "delivery__client")
        .order_by("pk")
    ):
        delivery = item.delivery
        client_name = delivery.client.name if delivery.client_id else delivery.customer_name
        locations[item.product_unit_id] = {
            "text": f"Delivered to {client_name}",
            "holder": client_name,
            "client_id": delivery.client_id,
            "href": reverse("operations_delivery_detail", kwargs={"pk": item.delivery_id}),
        }

    for item in RemovalItem.objects.filter(
        product_unit_id__in=ids_by_status[ProductUnit.STATUS_REMOVED],
    ).select_related("removal"):
        locations[item.product_unit_id] = {
            "text": f"Removed ({item.removal.removal_number})",
            "href": reverse("operations_removal_detail", kwargs={"pk": item.removal_id}),
        }

    labels = dict(ProductUnit.STATUS_CHOICES)
    for unit_id, status, owner in units:
        if unit_id in locations:
            continue
        location = {"href": ""}
        if owner:
            location["text"] = f"Belongs to {owner}"
            location["holder"] = owner
        elif status == ProductUnit.STATUS_AVAILABLE:
            location["text"] = "In stock"
        else:
            location["text"] = labels.get(status, status)
        locations[unit_id] = location
    return locations


def unit_ids_matching_party(units, query):
    """Ids of the units in `units` whose current holder (or repair owner) is
    named like `query`. Only who has a unit now counts, never past holders."""
    rows = list(units.values_list("id", "status", "owner_client__name"))
    needle = query.lower()
    return [
        unit_id
        for unit_id, location in unit_locations(rows).items()
        if needle in (location.get("holder") or "").lower()
        or needle in (location.get("for") or "").lower()
    ]


def movement_party(movement):
    """Who a stock movement involved, as (party type, party row or None, name),
    or None: the client of a delivery or return, the employee of an assignment,
    whoever a reservation is for, else the repair or receiving supplier."""
    record = movement.client_return_record or movement.delivery_record
    if record is not None:
        client = record.client
        return ("client", client, client.name if client else record.customer_name)
    record = movement.issue_record
    if record is not None:
        return ("internal", record.assigned_to, record.issued_to)
    record = movement.reservation_record
    if record is not None:
        party = {
            ReservationRecord.TYPE_CLIENT: record.reserved_for_client,
            ReservationRecord.TYPE_SUPPLIER: record.reserved_for_supplier,
            ReservationRecord.TYPE_INTERNAL: record.reserved_for_internal,
        }.get(record.reserved_for_type)
        return (record.reserved_for_type, party, record.reserved_for)
    record = movement.repair_record
    if record is not None:
        # A client's item arriving is about the client; the rest of a repair is
        # about where the unit went.
        if movement.movement_type == StockMovement.TYPE_CLIENT_ITEM_RECEIVED and record.source_client:
            return ("client", record.source_client, record.source_client.name)
        return ("supplier", record.vendor, record.vendor.name) if record.vendor else None
    record = movement.receiving_record
    if record is not None and record.supplier is not None:
        return ("supplier", record.supplier, record.supplier.name)
    return None
