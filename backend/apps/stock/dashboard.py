"""Command Center cards and Needs Attention rows for the stock app's modules.

Each provider takes the user and returns {"section": {...} or None,
"attention": [...]}, already limited to what that user is allowed to see.
apps.core.dashboard runs them in order. A new module adds its own provider
there -- see the standing rule in CLAUDE.md.

Section: {key, title, icon, tone, href, linkLabel, stats: [{key, label, value,
href, tone}], and for Stock also headline + bars}. Attention row: {key, module,
count, label, href, tone ("danger" or "warning"), icon}. Stat keys and the
attention `module` are stable identifiers other pages look up (the Operations
page shows its own rows and per-workflow counts from them).

A provider may also return "actions" (one row per record waiting on the team:
{key, module, title, subtitle, label, since, days, href, actionLabel, tone,
icon}, at most NEEDS_ACTION_LIMIT per kind) and "actionCount" (how many there
are in all) for the Command Center's Needs action list, and "actionsCover"
(keys of its attention rows that count the same records as its actions, which
the Command Center then leaves out so a record counts once).
"""

from datetime import timedelta
from urllib.parse import urlencode

from django.urls import reverse
from django.utils import timezone

from . import constants as stock_constants
from .models import ClientRequest, ClientUpgradeRecord, DeliveryRecord, RecordSignature
from .selectors import (
    CLIENT_REQUEST_PO_WAIT_DAYS,
    CLIENT_REQUEST_UNDELIVERED_DAYS,
    STALE_RECORD_DAYS,
    active_product_count,
    client_count,
    client_request_attention_count,
    client_request_stage_counts,
    client_upgrade_needed_count,
    client_upgrades_due_this_week_count,
    client_upgrades_due_today_count,
    delivery_record_count,
    my_open_client_upgrade_count,
    updater_count,
    long_held_reservation_count,
    long_open_repair_count,
    low_stock_counts,
    overdue_client_upgrade_count,
    overdue_issue_count,
    pending_issue_count,
    product_group_count,
    pending_repair_count,
    pending_reservation_count,
    recent_receiving_count,
    repairs_without_vendor_count,
    stock_status_breakdown,
    supplier_count,
    user_can_use_stock_operations,
    user_can_view_stock,
)


def _attention(module, key, count, one, many, href, tone, icon):
    return {
        "key": key,
        "module": module,
        "count": count,
        "label": one if count == 1 else many,
        "href": href,
        "tone": tone,
        "icon": icon,
    }


def _stat(key, label, value, href, tone=None):
    return {"key": key, "label": label, "value": value, "href": href, "tone": tone}


# Needs action: one row per record waiting on the team, each with one button.
# A provider returns at most this many rows of a kind (oldest first) plus how
# many there are; apps.core.dashboard merges, sorts and caps them.
NEEDS_ACTION_LIMIT = 8
# A delivery made in the last this many days without a signature is listed.
UNSIGNED_DELIVERY_DAYS = 7


def _action(module, key, title, subtitle, label, since, href, action_label, tone, icon):
    days = max((timezone.localdate() - since).days, 0) if since else None
    return {
        "key": key,
        "module": module,
        "title": title,
        "subtitle": subtitle,
        "label": label,
        "since": since.isoformat() if since else None,
        "days": days,
        "href": href,
        "actionLabel": action_label,
        "tone": tone,
        "icon": icon,
    }


def _orders_href(client_request, column):
    return reverse("orders") + "?" + urlencode({"q": client_request.request_number, "col": column})


def client_request_actions(user):
    """Requests waiting on the team: received but the serials not sent to
    accounting, with units held but no PO number (filled from stock before a PO
    came), invoiced but not delivered."""
    can_change = user.has_perm(stock_constants.CHANGE_CLIENT_REQUEST)
    requests = ClientRequest.objects.select_related("client")
    after_approval = (
        ClientRequest.STATUS_PO_APPROVED,
        ClientRequest.STATUS_ORDERED,
        *ClientRequest.READY_STATUSES,
    )
    # One row per request: a missing PO number comes first, so a received or
    # invoiced request without one is listed (and counted) only for that.
    with_po = requests.exclude(po_number="")
    kinds = (
        (
            "to_accounting", with_po.filter(status=ClientRequest.STATUS_RECEIVED), "received_date",
            "Received, serials not sent to accounting", "Send to accounting", "upload",
            lambda record: _orders_href(record, "to_accounting"),
        ),
        (
            "missing_po", requests.filter(status__in=after_approval, po_number=""), "received_date",
            "No PO number recorded", "Add PO number", "clipboard",
            lambda record: reverse("operations_client_request_detail", kwargs={"pk": record.pk}),
        ),
        (
            "to_deliver", with_po.filter(status=ClientRequest.STATUS_INVOICED), "invoice_date",
            "Invoiced, ready to deliver", "Deliver", "delivery",
            lambda record: _orders_href(record, "to_deliver"),
        ),
    )
    rows = []
    total = 0
    for name, queryset, since_field, label, action_label, icon, href in kinds:
        total += queryset.count()
        for record in queryset.order_by(since_field, "request_number")[:NEEDS_ACTION_LIMIT]:
            rows.append(
                _action(
                    "client_requests", f"client_request_{name}_{record.pk}", record.request_number,
                    record.client.name, label,
                    getattr(record, since_field) or record.received_date or record.request_date,
                    href(record), action_label if can_change else "Open", "warning", icon,
                )
            )
    return rows, total


def unsigned_delivery_actions(user):
    """Completed deliveries of the last few days that nobody signed for."""
    signed = RecordSignature.objects.filter(record_type="delivery").values("record_id")
    deliveries = (
        DeliveryRecord.objects.filter(
            isactive=True,
            status=DeliveryRecord.STATUS_COMPLETED,
            delivery_date__gte=timezone.localdate() - timedelta(days=UNSIGNED_DELIVERY_DAYS),
        )
        .exclude(pk__in=signed)
        .select_related("client")
    )
    action_label = "Collect signature" if user.has_perm(stock_constants.ADD_RECORD_SIGNATURE) else "Open"
    rows = [
        _action(
            "operations", f"delivery_unsigned_{delivery.pk}", delivery.delivery_number,
            delivery.client.name if delivery.client_id else delivery.customer_name,
            "Delivered, not signed for", delivery.delivery_date,
            reverse("operations_delivery_detail", kwargs={"pk": delivery.pk}),
            action_label, "warning", "delivery",
        )
        for delivery in deliveries.order_by("delivery_date", "delivery_number")[:NEEDS_ACTION_LIMIT]
    ]
    return rows, deliveries.count()


def overdue_upgrade_actions(user):
    """Client upgrades still needed after their planned date (the same rule as
    overdue_client_upgrade_count)."""
    upgrades = ClientUpgradeRecord.objects.filter(
        status=ClientUpgradeRecord.STATUS_NEEDS_UPGRADE,
        upgrade_date__lt=timezone.localdate(),
    )
    rows = [
        _action(
            "clients", f"client_upgrade_overdue_{upgrade.pk}", upgrade.upgrade_number, upgrade.client_name,
            "Upgrade past its planned date", upgrade.upgrade_date,
            reverse("operations_client_upgrade_detail", kwargs={"pk": upgrade.pk}),
            "Open upgrade", "danger", "refresh-cw",
        )
        for upgrade in upgrades.order_by("upgrade_date", "upgrade_number")[:NEEDS_ACTION_LIMIT]
    ]
    return rows, upgrades.count()


def stock_dashboard(user):
    if not user_can_view_stock(user):
        return {"section": None, "attention": []}

    inventory = reverse("inventory")
    low, out = low_stock_counts()
    breakdown = stock_status_breakdown()

    attention = []
    if out:
        attention.append(
            _attention(
                "stock", "out_of_stock", out, "product or group is out of stock", "products or groups are out of stock",
                f"{inventory}?stock=out", "danger", "package-x",
            )
        )
    if low:
        attention.append(
            _attention(
                "stock", "low_stock", low, "product or group is low on stock", "products or groups are low on stock",
                f"{inventory}?stock=low", "warning", "triangle-alert",
            )
        )

    section = {
        "key": "stock",
        "title": "Stock",
        "icon": "boxes",
        "tone": "blue",
        "href": inventory,
        "linkLabel": "Open Inventory",
        "headline": {
            "value": breakdown["available"],
            "label": f"available of {breakdown['total']} in stock",
            "href": f"{inventory}?status=available",
        },
        "bars": breakdown["bars"],
        "stats": [
            _stat("products", "Products", active_product_count(), inventory),
            *(
                [_stat("product_groups", "Product groups", product_group_count(), reverse("inventory_groups"))]
                if user.has_perm(stock_constants.VIEW_PRODUCT_GROUP)
                else []
            ),
            _stat("low_stock", "Low stock", low, f"{inventory}?stock=low", "warning" if low else None),
            _stat("out_of_stock", "Out of stock", out, f"{inventory}?stock=out", "danger" if out else None),
        ],
    }
    return {"section": section, "attention": attention}


def operations_dashboard(user):
    stats = []
    attention = []
    pending = reverse("operations_pending")

    if user.has_perm(stock_constants.VIEW_RESERVATION_RECORD):
        reservations = reverse("operations_reservations")
        stats.append(_stat("active_reservations", "Active reservations", pending_reservation_count(), reservations))
        held = long_held_reservation_count()
        if held:
            attention.append(
                _attention(
                    "operations", "long_held_reservations", held,
                    f"reservation held more than {STALE_RECORD_DAYS} days",
                    f"reservations held more than {STALE_RECORD_DAYS} days",
                    reservations, "warning", "clock-3",
                )
            )

    if user.has_perm(stock_constants.VIEW_ISSUE_RECORD):
        # Dated assignments only, and linked to the page that lists exactly those.
        stats.append(_stat("active_assignments", "Temporary assignments", pending_issue_count(), pending))
        overdue = overdue_issue_count()
        if overdue:
            attention.append(
                _attention(
                    "operations", "overdue_assignments", overdue,
                    "temporary assignment is overdue", "temporary assignments are overdue",
                    pending, "danger", "user-check",
                )
            )

    if user.has_perm(stock_constants.VIEW_REPAIR_RECORD):
        repairs = reverse("operations_repairs")
        stats.append(_stat("open_repairs", "Open repairs", pending_repair_count(), repairs))
        no_vendor = repairs_without_vendor_count()
        if no_vendor:
            attention.append(
                _attention(
                    "operations", "repairs_without_supplier", no_vendor,
                    "repair has no supplier", "repairs have no supplier",
                    pending, "warning", "wrench",
                )
            )
        long_open = long_open_repair_count()
        if long_open:
            attention.append(
                _attention(
                    "operations", "long_open_repairs", long_open,
                    f"repair open more than {STALE_RECORD_DAYS} days",
                    f"repairs open more than {STALE_RECORD_DAYS} days",
                    repairs, "warning", "wrench",
                )
            )

    if user.has_perm(stock_constants.VIEW_RECEIVING_RECORD):
        stats.append(_stat("received_30_days", "Received, last 30 days", recent_receiving_count(), reverse("operations_receiving")))

    actions, action_count = [], 0
    if user.has_perm(stock_constants.VIEW_DELIVERY_RECORD):
        stats.append(_stat("deliveries", "Deliveries", delivery_record_count(), reverse("operations_deliveries")))
        actions, action_count = unsigned_delivery_actions(user)

    if not stats:
        return {"section": None, "attention": attention}

    section = {
        "key": "operations",
        "title": "Operations",
        "icon": "workflow",
        "tone": "green",
        "href": reverse("operations") if user_can_use_stock_operations(user) else None,
        "linkLabel": "Open Operations",
        "stats": stats,
    }
    return {"section": section, "attention": attention, "actions": actions, "actionCount": action_count}


def client_requests_dashboard(user):
    if not user.has_perm(stock_constants.VIEW_CLIENT_REQUEST):
        return {"section": None, "attention": []}

    page = reverse("operations_client_requests")
    counts = client_request_stage_counts()
    labels = dict(ClientRequest.STATUS_CHOICES)
    stats = [
        _stat(f"requests_{status}", labels[status], count, f"{page}?stage={status}")
        for status, count in counts.items()
    ]

    attention = []
    # Listed under module "operations", so the Operations page shows them too.
    for name, one, many, tone, icon in (
        (
            "waiting_po",
            f"request waiting for a PO more than {CLIENT_REQUEST_PO_WAIT_DAYS} days",
            f"requests waiting for a PO more than {CLIENT_REQUEST_PO_WAIT_DAYS} days",
            "warning", "clock-3",
        ),
        (
            "overdue_order",
            "ordered request is past its expected date",
            "ordered requests are past their expected date",
            "danger", "triangle-alert",
        ),
        (
            "undelivered",
            f"request received more than {CLIENT_REQUEST_UNDELIVERED_DAYS} days ago is not delivered",
            f"requests received more than {CLIENT_REQUEST_UNDELIVERED_DAYS} days ago are not delivered",
            "warning", "delivery",
        ),
    ):
        count = client_request_attention_count(name)
        if count:
            attention.append(
                _attention(
                    "operations", f"client_requests_{name}", count, one, many,
                    f"{page}?attention={name}", tone, icon,
                )
            )

    open_total = sum(counts.values())
    section = {
        "key": "client_requests",
        "title": "Client Requests",
        "icon": "clipboard",
        "tone": "orange",
        # Client orders are worked from the Orders board.
        "href": reverse("orders"),
        "linkLabel": "Open Orders board",
        "headline": {
            "value": open_total,
            "label": "open request" if open_total == 1 else "open requests",
            "href": page,
        },
        "stats": stats,
    }
    actions, action_count = client_request_actions(user)
    return {"section": section, "attention": attention, "actions": actions, "actionCount": action_count}


def clients_dashboard(user):
    stats = []
    attention = []

    if user.has_perm(stock_constants.VIEW_CLIENT):
        stats.append(_stat("clients", "Clients", client_count(), reverse("clients")))

    if user.has_perm(stock_constants.VIEW_SUPPLIER):
        stats.append(_stat("suppliers", "Suppliers", supplier_count(), reverse("suppliers")))

    if user.has_perm(stock_constants.VIEW_UPDATER):
        stats.append(_stat("updaters", "Updaters", updater_count(), reverse("operations_updaters")))

    actions, action_count = [], 0
    if user.has_perm(stock_constants.VIEW_CLIENT_UPGRADE_RECORD):
        actions, action_count = overdue_upgrade_actions(user)
        upgrades = reverse("operations_client_upgrades")
        needed = client_upgrade_needed_count()
        stats.append(
            _stat("upgrades_needed", "Open upgrades", needed, f"{upgrades}?filter=needs_upgrade", "warning" if needed else None)
        )
        stats.append(
            _stat(
                "my_upgrades", "My upgrades", my_open_client_upgrade_count(user),
                f"{upgrades}?mine=1&filter=needs_upgrade",
            )
        )
        reminders = (
            (
                "overdue_client_upgrades", overdue_client_upgrade_count(), "overdue",
                "client upgrade is past its planned date",
                "client upgrades are past their planned date",
                "danger", "refresh-cw",
            ),
            (
                "client_upgrades_due_today", client_upgrades_due_today_count(), "today",
                "client upgrade is due today",
                "client upgrades are due today",
                "warning", "clock-3",
            ),
            (
                "client_upgrades_due_this_week", client_upgrades_due_this_week_count(), "week",
                "client upgrade is due later this week",
                "client upgrades are due later this week",
                "warning", "clock-3",
            ),
        )
        for key, count, group, one, many, tone, icon in reminders:
            if count:
                attention.append(
                    _attention("clients", key, count, one, many, f"{upgrades}?filter={group}", tone, icon)
                )

    # The overdue upgrades' action rows are the same records as that attention row.
    cover = ["overdue_client_upgrades"] if action_count else []
    if not stats:
        return {
            "section": None, "attention": attention, "actions": actions, "actionCount": action_count,
            "actionsCover": cover,
        }

    section = {
        "key": "clients",
        "title": "Clients & Suppliers",
        "icon": "clients",
        "tone": "cyan",
        "href": reverse("clients") if user.has_perm(stock_constants.VIEW_CLIENT) else None,
        "linkLabel": "Open Clients",
        "stats": stats,
    }
    return {
        "section": section, "attention": attention, "actions": actions, "actionCount": action_count,
        "actionsCover": cover,
    }
