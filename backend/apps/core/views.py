from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.core.exceptions import PermissionDenied
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import render
from django.urls import reverse

from .dashboard import build_dashboard
from .ui_config import ui_item
from apps.stock import constants as stock_constants
from apps.stock.activity import can_view_activity
from apps.stock.models import ProductUnit
from apps.stock.selectors import (
    active_product_count,
    available_unit_count,
    client_count,
    client_markers,
    delivery_record_count,
    low_stock_alerts,
    low_stock_counts,
    out_of_stock_products,
    overdue_issue_count,
    pending_issue_count,
    pending_repair_count,
    pending_reservation_count,
    recent_receiving_count,
    repairs_without_vendor_count,
    recent_stock_activity,
    reserved_unit_count,
    stock_status_breakdown,
    supplier_count,
    user_can_use_stock_operations,
    user_can_view_stock,
)


WRITE_PAGE_PERMISSIONS = {
    "client_merge": (stock_constants.MERGE_CLIENT,),
    "inventory_add_product": (stock_constants.ADD_PRODUCT,),
    "inventory_edit_product": (stock_constants.CHANGE_PRODUCT,),
    "inventory_add_stock_unit": (stock_constants.ADD_PRODUCT_UNIT,),
    "operations_receive_stock": (
        stock_constants.ADD_RECEIVING_RECORD,
        stock_constants.ADD_PRODUCT_UNIT,
    ),
    "operations_create_delivery": (
        stock_constants.ADD_DELIVERY_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_reservation": (
        stock_constants.ADD_RESERVATION_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_issue": (
        stock_constants.ADD_ISSUE_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_repair": (
        stock_constants.ADD_REPAIR_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_removal": (
        stock_constants.ADD_REMOVAL_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_client_return": (
        stock_constants.ADD_CLIENT_RETURN_RECORD,
        stock_constants.CHANGE_PRODUCT_UNIT,
    ),
    "operations_create_client_request": (stock_constants.ADD_CLIENT_REQUEST,),
    "operations_create_client_upgrade": (stock_constants.ADD_CLIENT_UPGRADE_RECORD,),
    "operations_create_updater": (stock_constants.ADD_UPDATER,),
    "operations_updater_rollout": (
        stock_constants.ADD_CLIENT_UPGRADE_RECORD,
        stock_constants.VIEW_UPDATER,
        stock_constants.VIEW_CLIENT,
    ),
    "supplier_new": (stock_constants.ADD_SUPPLIER,),
    "client_new": (stock_constants.ADD_CLIENT,),
}


def _format_count(value):
    if isinstance(value, int):
        return f"{value:,}"

    return value


def _plural(value, singular, plural=None):
    if not isinstance(value, int):
        return plural or f"{singular}s"

    if value == 1:
        return singular

    return plural or f"{singular}s"


def _pending_actions_detail(reservations, issues, repairs, overdue_issues=0, repairs_no_vendor=0):
    counts = (reservations, issues, repairs)
    if not all(isinstance(count, int) for count in counts):
        return "Operations data unavailable"

    parts = []
    if reservations:
        parts.append(f"{_format_count(reservations)} {_plural(reservations, 'reservation')}")
    if issues:
        issue_part = f"{_format_count(issues)} temporary {_plural(issues, 'assignment')}"
        if overdue_issues:
            issue_part += f" ({_format_count(overdue_issues)} overdue)"
        parts.append(issue_part)
    if repairs:
        repair_part = f"{_format_count(repairs)} {_plural(repairs, 'repair')}"
        if repairs_no_vendor:
            repair_part += f" ({_format_count(repairs_no_vendor)} without supplier)"
        parts.append(repair_part)

    return ", ".join(parts) if parts else "Nothing awaiting action"


def _kpi_names_preview(items, total_count, show=2):
    """A compact "Product A, Product B +N more" string for a KPI card --
    used by Low Stock Alerts / Out of Stock Products so the card names the
    actual products instead of just a count. `total_count` (already computed
    separately) drives the "+N more" tally rather than len(items), since
    `items` is capped at a small limit for card display."""
    if not isinstance(total_count, int) or total_count <= 0:
        return ""

    names = [item["productName"] for item in items[:show]]
    remaining = total_count - len(names)
    preview = ", ".join(names)
    if remaining > 0:
        preview = f"{preview} +{remaining} more" if preview else f"+{remaining} more"
    return preview


def _user_display_name(user):
    full_name = user.get_full_name().strip()
    return full_name or user.get_username()


def _command_center_initial_data(
    request,
    user,
    metrics,
    quick_actions,
    modules,
    recent_activity,
    low_stock_alerts,
    out_of_stock_products,
    stock_status_chart,
    pending_reservations,
    pending_issues,
    pending_repairs,
    overdue_issues=0,
    repairs_no_vendor=0,
    current_path=None,
):
    can_view_stock = user_can_view_stock(request.user)
    inventory_href = reverse("inventory") if can_view_stock else None
    can_use_operations = user_can_use_stock_operations(request.user)
    operations_href = reverse("operations") if can_use_operations else None
    can_view_orders = user.has_perm(stock_constants.VIEW_CLIENT_REQUEST)
    can_view_units = user.has_perm(stock_constants.VIEW_PRODUCT_UNIT)
    can_view_quotations = user.has_perm(stock_constants.VIEW_INCOMING_QUOTATION)
    can_view_deliveries = user.has_perm(stock_constants.VIEW_DELIVERY_RECORD)
    can_view_movements = user.has_perm(stock_constants.VIEW_STOCK_MOVEMENT)
    can_view_reports = (
        can_view_units
        or can_view_movements
        or can_view_deliveries
        or user.has_perm(stock_constants.VIEW_REPAIR_RECORD)
        or user.has_perm(stock_constants.VIEW_ISSUE_RECORD)
        or can_view_orders
        or user.has_perm(stock_constants.VIEW_RECEIVING_RECORD)
        or user.has_perm(stock_constants.VIEW_RESERVATION_RECORD)
    )
    can_access_admin = user.is_staff or user.is_superuser
    current_path = current_path or request.path
    total_products = metrics[0]["value"]
    low_stock = metrics[3]["value"]
    out_of_stock = metrics[4]["value"]
    recent_deliveries = metrics[5]["value"]
    recent_receiving = metrics[6]["value"]
    out_of_stock_tone = (
        "danger" if isinstance(out_of_stock, int) and out_of_stock > 0 else "neutral"
    )
    low_stock_tone = (
        "warning" if isinstance(low_stock, int) and low_stock > 0 else "neutral"
    )
    pending_counts = (pending_reservations, pending_issues, pending_repairs)
    pending_actions_total = (
        sum(pending_counts) if all(isinstance(count, int) for count in pending_counts) else "-"
    )

    can_create_delivery = user.has_perm(
        stock_constants.ADD_DELIVERY_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_reservation = user.has_perm(
        stock_constants.ADD_RESERVATION_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_issue = user.has_perm(
        stock_constants.ADD_ISSUE_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_repair = user.has_perm(
        stock_constants.ADD_REPAIR_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_removal = user.has_perm(
        stock_constants.ADD_REMOVAL_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_client_return = user.has_perm(
        stock_constants.ADD_CLIENT_RETURN_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_receive_stock = user.has_perm(
        stock_constants.ADD_RECEIVING_RECORD
    ) and user.has_perm(stock_constants.ADD_PRODUCT_UNIT)
    can_change_product_unit = user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)

    return {
        "user": {
            "username": user.get_username(),
            "displayName": _user_display_name(user),
            "initials": "".join(
                part[:1] for part in _user_display_name(user).split()[:2]
            ).upper()
            or user.get_username()[:1].upper(),
            "isStaff": user.is_staff,
            "canAccessAdmin": can_access_admin,
        },
        "permissions": {
            "canCreateProduct": user.has_perm(stock_constants.ADD_PRODUCT),
            "canEditProduct": user.has_perm(stock_constants.CHANGE_PRODUCT),
            "canViewProductGroups": user.has_perm(stock_constants.VIEW_PRODUCT_GROUP),
            "canCreateProductGroup": user.has_perm(stock_constants.ADD_PRODUCT_GROUP),
            "canEditProductGroup": user.has_perm(stock_constants.CHANGE_PRODUCT_GROUP),
            "canAddStockUnit": user.has_perm(stock_constants.ADD_PRODUCT_UNIT),
            "canEditStockUnit": can_change_product_unit,
            "canReceiveStock": can_receive_stock,
            "canEditReceiving": user.has_perm(stock_constants.CHANGE_RECEIVING_RECORD),
            "canCancelReceiving": user.has_perm(stock_constants.CHANGE_RECEIVING_RECORD)
            and can_change_product_unit,
            "canCreateDelivery": can_create_delivery,
            "canEditDelivery": user.has_perm(stock_constants.CHANGE_DELIVERY_RECORD),
            "canCancelDelivery": user.has_perm(stock_constants.CHANGE_DELIVERY_RECORD)
            and can_change_product_unit,
            "canCreateReservation": can_create_reservation,
            "canEditReservation": user.has_perm(stock_constants.CHANGE_RESERVATION_RECORD),
            "canReleaseReservation": user.has_perm(
                stock_constants.CHANGE_RESERVATION_RECORD
            )
            and can_change_product_unit,
            "canCancelReservation": user.has_perm(
                stock_constants.CHANGE_RESERVATION_RECORD
            )
            and can_change_product_unit,
            "canCreateIssue": can_create_issue,
            "canEditIssue": user.has_perm(stock_constants.CHANGE_ISSUE_RECORD),
            "canReturnIssue": user.has_perm(stock_constants.CHANGE_ISSUE_RECORD)
            and can_change_product_unit,
            "canCreateRepair": can_create_repair,
            "canEditRepair": user.has_perm(stock_constants.CHANGE_REPAIR_RECORD),
            "canResolveRepair": user.has_perm(stock_constants.CHANGE_REPAIR_RECORD)
            and can_change_product_unit,
            "canCreateRemoval": can_create_removal,
            "canViewClientRequest": user.has_perm(stock_constants.VIEW_CLIENT_REQUEST),
            "canCreateClientRequest": user.has_perm(stock_constants.ADD_CLIENT_REQUEST),
            "canEditClientRequest": user.has_perm(stock_constants.CHANGE_CLIENT_REQUEST),
            "canStepBackClientRequest": user.has_perm(stock_constants.CHANGE_CLIENT_REQUEST)
            and user.has_perm(stock_constants.STEP_BACK_CLIENT_REQUEST),
            # Both also create a reservation and change units, so need its pair.
            "canReserveForClientRequest": user.has_perm(stock_constants.CHANGE_CLIENT_REQUEST)
            and can_create_reservation,
            "canReceiveFromRequest": user.has_perm(stock_constants.CHANGE_CLIENT_REQUEST)
            and can_create_reservation
            and can_receive_stock,
            "canCreateClientReturn": can_create_client_return,
            "canCreateClientUpgrade": user.has_perm(stock_constants.ADD_CLIENT_UPGRADE_RECORD),
            "canEditClientUpgrade": user.has_perm(stock_constants.CHANGE_CLIENT_UPGRADE_RECORD),
            "canCancelClientUpgrade": user.has_perm(stock_constants.CHANGE_CLIENT_UPGRADE_RECORD),
            "canViewClientUpgrade": user.has_perm(stock_constants.VIEW_CLIENT_UPGRADE_RECORD),
            "canViewUpdater": user.has_perm(stock_constants.VIEW_UPDATER),
            "canCreateUpdater": user.has_perm(stock_constants.ADD_UPDATER),
            "canEditUpdater": user.has_perm(stock_constants.CHANGE_UPDATER),
            "canPlanRollout": all(
                user.has_perm(permission)
                for permission in WRITE_PAGE_PERMISSIONS["operations_updater_rollout"]
            ),
            "canEditClientReturn": user.has_perm(stock_constants.CHANGE_CLIENT_RETURN_RECORD),
            "canCancelClientReturn": user.has_perm(
                stock_constants.CHANGE_CLIENT_RETURN_RECORD
            )
            and can_change_product_unit,
            "canCreateSupplier": user.has_perm(stock_constants.ADD_SUPPLIER),
            "canEditSupplier": user.has_perm(stock_constants.CHANGE_SUPPLIER),
            "canCreateClient": user.has_perm(stock_constants.ADD_CLIENT),
            "canEditClient": user.has_perm(stock_constants.CHANGE_CLIENT),
            "canMergeClient": user.has_perm(stock_constants.MERGE_CLIENT),
            "canSyncClients": user.has_perm(stock_constants.SYNC_CLIENTS),
            "canViewEmployees": user.has_perm(stock_constants.VIEW_INTERNAL_PARTY),
            "canManageEmployees": user.has_perm(stock_constants.ADD_INTERNAL_PARTY)
            and user.has_perm(stock_constants.CHANGE_INTERNAL_PARTY),
            "canViewSignature": user.has_perm(stock_constants.VIEW_RECORD_SIGNATURE),
            "canAddSignature": user.has_perm(stock_constants.ADD_RECORD_SIGNATURE),
            "canViewMovementHistory": user.has_perm(stock_constants.VIEW_STOCK_MOVEMENT),
            "canViewStockUnits": can_view_units,
            "canViewDeliveries": can_view_deliveries,
            "canViewHeldOut": user.has_perm(stock_constants.VIEW_ISSUE_RECORD)
            or user.has_perm(stock_constants.VIEW_RESERVATION_RECORD),
            "canViewReceiving": user.has_perm(stock_constants.VIEW_RECEIVING_RECORD),
            "canViewRepairs": user.has_perm(stock_constants.VIEW_REPAIR_RECORD),
            "canViewClientHistory": can_view_deliveries and user.has_perm(stock_constants.VIEW_CLIENT),
            "canViewIncomingQuotations": user.has_perm(stock_constants.VIEW_INCOMING_QUOTATION),
            "canReviewIncomingQuotations": user.has_perm(stock_constants.CHANGE_INCOMING_QUOTATION)
            and user.has_perm(stock_constants.ADD_CLIENT_REQUEST),
        },
        "csrfToken": get_token(request),
        "logoutHref": reverse("logout"),
        "currentPath": current_path,
        "theme": {
            "storageKey": "bim-nexus-theme",
            "default": "dark",
        },
        "api": {
            "commandCenter": reverse("command_center_data"),
            "recentActivity": "/api/stock/recent-activity/",
            "search": "/api/stock/search/",
            "serialLookup": "/api/stock/serial-lookup/",
            "reports": "/api/stock/reports/{kind}/",
            "activity": "/api/stock/activity/",
            "summary": "/api/stock/summary/",
            "products": "/api/stock/products/",
            "productDetail": "/api/stock/products/{id}/",
            "productMovements": "/api/stock/products/{id}/movements/",
            "productUnits": "/api/stock/product-units/",
            "productGroups": "/api/stock/product-groups/",
            "productUnitDetail": "/api/stock/product-units/{id}/",
            "deliveries": "/api/stock/deliveries/",
            "deliveryDetail": "/api/stock/deliveries/{id}/",
            "reservations": "/api/stock/reservations/",
            "reservationDetail": "/api/stock/reservations/{id}/",
            "issues": "/api/stock/issues/",
            "issueDetail": "/api/stock/issues/{id}/",
            "repairs": "/api/stock/repairs/",
            "repairDetail": "/api/stock/repairs/{id}/",
            "removals": "/api/stock/removals/",
            "removalDetail": "/api/stock/removals/{id}/",
            "clientRequests": "/api/stock/client-requests/",
            "clientRequestDetail": "/api/stock/client-requests/{id}/",
            "incomingQuotations": "/api/quotes/incoming/",
            "incomingQuotationCreateRequest": "/api/quotes/incoming/{id}/create-request/",
            "incomingQuotationDismiss": "/api/quotes/incoming/{id}/dismiss/",
            "incomingQuotationUpload": "/api/quotes/incoming/upload/",
            "incomingQuotationLinkRequest": "/api/quotes/incoming/{id}/link-request/",
            "incomingQuotationSuggestions": "/api/quotes/incoming/{id}/suggestions/",
            "recordHistory": "/api/stock/record-history/",
            "signatures": "/api/stock/signatures/",
            "clientUpgrades": "/api/stock/client-upgrades/",
            "clientUpgradeDetail": "/api/stock/client-upgrades/{id}/",
            "clientUpgradeAssignees": "/api/stock/client-upgrades/assignees/",
            "clientUpgradeCalendar": "/api/stock/client-upgrades/{id}/calendar/",
            "clientUpgradeWeek": "/api/stock/client-upgrades/week/",
            "clientUpgradeReport": "/api/stock/client-upgrades/report/",
            "clientUpgradeHistory": "/api/stock/clients/{id}/upgrades/",
            "updaters": "/api/stock/updaters/",
            "updaterDetail": "/api/stock/updaters/{id}/",
            "updaterRollout": "/api/stock/updaters/{id}/rollout/",
            "clientReturns": "/api/stock/client-returns/",
            "clientReturnDetail": "/api/stock/client-returns/{id}/",
            "receivingRecords": "/api/stock/receiving-records/",
            "receivingRecordDetail": "/api/stock/receiving-records/{id}/",
            "suppliers": "/api/stock/suppliers/",
            "clients": "/api/stock/clients/",
            "clientDuplicates": "/api/stock/clients/duplicates/",
            "clientDuplicatesOld": "/api/stock/clients/duplicates/old/",
            "clientDuplicateDismiss": "/api/stock/clients/duplicates/dismiss/",
            "clientMerge": "/api/stock/clients/{id}/merge/",
            "clientTaskloggerSync": "/api/stock/clients/tasklogger-sync/",
            "internalParties": "/api/stock/internal-parties/",
            "employees": "/api/stock/employees/",
            "employeeDetail": "/api/stock/employees/{id}/",
            "employeeMerge": "/api/stock/employees/{id}/merge/",
            "employeesTaskloggerSync": "/api/stock/employees/tasklogger-sync/",
            "brands": "/api/stock/brands/",
            "categories": "/api/stock/categories/",
        },
        "routes": {
            "inventory": reverse("inventory"),
            "serialLookup": reverse("serial_lookup"),
            "productGroups": reverse("inventory_groups"),
            "operationsPending": reverse("operations_pending"),
            "availableStock": f"{reverse('inventory')}?status={ProductUnit.STATUS_AVAILABLE}",
            "outOfStock": f"{reverse('inventory')}?stock=out",
            "lowStock": f"{reverse('inventory')}?stock=low",
            "addProduct": reverse("inventory_add_product"),
            "addStockUnit": reverse("inventory_add_stock_unit"),
            "receiveStock": reverse("operations_receive_stock"),
            "createDelivery": reverse("operations_create_delivery"),
            "createReservation": reverse("operations_create_reservation"),
            "createIssue": reverse("operations_create_issue"),
            "createRepair": reverse("operations_create_repair"),
            "createRemoval": reverse("operations_create_removal"),
            "createClientReturn": reverse("operations_create_client_return"),
            "createClientUpgrade": reverse("operations_create_client_upgrade"),
            "orders": reverse("orders"),
            "clientRequests": reverse("operations_client_requests"),
            "createClientRequest": reverse("operations_create_client_request"),
            "incomingQuotations": reverse("operations_incoming_quotations"),
            "suppliers": reverse("suppliers"),
            "supplierNew": reverse("supplier_new"),
            "receivingRecords": reverse("operations_receiving"),
            "deliveryRecords": reverse("operations_deliveries"),
            "reservationRecords": reverse("operations_reservations"),
            "issueRecords": reverse("operations_issues"),
            "repairRecords": reverse("operations_repairs"),
            "removalRecords": reverse("operations_removals"),
            "clientReturnRecords": reverse("operations_client_returns"),
            "clientUpgradeRecords": reverse("operations_client_upgrades"),
            "updaters": reverse("operations_updaters"),
            "createUpdater": reverse("operations_create_updater"),
            "clients": reverse("clients"),
            "clientNew": reverse("client_new"),
            "clientMerge": reverse("client_merge"),
            "employees": reverse("employees"),
            "assets": reverse("assets"),
            "knowledgeBase": reverse("knowledge_base"),
        },
        "navigation": {
            "primary": [
                {
                    "href": reverse("module_launcher"),
                    "active": current_path == reverse("module_launcher"),
                    **ui_item("command_center"),
                },
                {
                    "href": inventory_href,
                    "active": current_path.startswith(reverse("inventory")),
                    "enabled": can_view_stock,
                    **ui_item("inventory"),
                },
                {
                    "href": operations_href,
                    "active": current_path.startswith(reverse("operations"))
                    and current_path != reverse("operations_incoming_quotations"),
                    "enabled": can_use_operations,
                    **ui_item("operations"),
                },
                {
                    "href": reverse("orders") if can_view_orders else None,
                    # The All documents page belongs to Orders.
                    "active": current_path.startswith(reverse("orders"))
                    or current_path == reverse("operations_incoming_quotations"),
                    "enabled": can_view_orders,
                    **ui_item("orders"),
                },
                # Documents are reviewed on the Orders board; only someone who
                # may see them but not orders needs the page listed.
                *(
                    [
                        {
                            "href": reverse("operations_incoming_quotations"),
                            "active": current_path == reverse("operations_incoming_quotations"),
                            "enabled": True,
                            **ui_item("incoming_quotations"),
                        }
                    ]
                    if can_view_quotations and not can_view_orders
                    else []
                ),
                {
                    "href": reverse("serial_lookup") if can_view_units else None,
                    "active": current_path.startswith(reverse("serial_lookup")),
                    "enabled": can_view_units,
                    **ui_item("serial_lookup"),
                },
                {
                    "href": reverse("reports") if can_view_reports else None,
                    "active": current_path.startswith(reverse("reports")),
                    "enabled": can_view_reports,
                    **ui_item("reports"),
                },
            ],
            # Clients, Suppliers and Employees: the people and companies stock moves between.
            "directory": [
                {
                    "name": "Clients",
                    "icon": "clients",
                    "href": reverse("clients"),
                    "active": current_path.startswith(reverse("clients")),
                    "enabled": user.has_perm(stock_constants.VIEW_CLIENT),
                },
                {
                    "name": "Suppliers",
                    "icon": "suppliers",
                    "href": reverse("suppliers"),
                    "active": current_path.startswith(reverse("suppliers")),
                    "enabled": user.has_perm(stock_constants.VIEW_SUPPLIER),
                },
                {
                    "name": "Employees",
                    "icon": "user-check",
                    "href": reverse("employees"),
                    "active": current_path.startswith(reverse("employees")),
                    "enabled": user.has_perm(stock_constants.VIEW_INTERNAL_PARTY),
                },
            ],
            "secondary": (
                [
                    ui_item(
                        "activity",
                        href=reverse("activity"),
                        enabled=True,
                        active=current_path.startswith(reverse("activity")),
                    )
                ]
                if can_view_activity(user)
                else []
            )
            + (
                [
                    ui_item(
                        "administration",
                        href=reverse("admin:index"),
                        enabled=True,
                        active=False,
                        detail="Django admin",
                    )
                ]
                if can_access_admin
                else []
            ),
        },
        "kpis": [
            {
                "value": _format_count(total_products),
                "detail": "Active in catalogue",
                "trend": "",
                "href": reverse("inventory"),
                **ui_item("total_products"),
            },
            {
                "value": _format_count(low_stock),
                "detail": "Review items" if isinstance(low_stock, int) and low_stock > 0 else "None right now",
                "namesPreview": _kpi_names_preview(low_stock_alerts, low_stock),
                "trend": "",
                "href": f"{reverse('inventory')}?stock=low",
                **ui_item("low_stock", tone=low_stock_tone),
            },
            {
                "value": _format_count(out_of_stock),
                "detail": "Reorder needed" if isinstance(out_of_stock, int) and out_of_stock > 0 else "None right now",
                "namesPreview": _kpi_names_preview(out_of_stock_products, out_of_stock),
                "trend": "",
                "href": f"{reverse('inventory')}?stock=out",
                **ui_item("out_of_stock", tone=out_of_stock_tone),
            },
            {
                "value": _format_count(pending_actions_total),
                "detail": _pending_actions_detail(
                    pending_reservations, pending_issues, pending_repairs, overdue_issues, repairs_no_vendor
                ),
                "trend": "",
                "href": reverse("operations_pending") if can_use_operations else None,
                **ui_item(
                    "pending_actions",
                    **({"tone": "warning"} if overdue_issues or repairs_no_vendor else {}),
                ),
            },
        ],
        "overview": [
            {
                "value": _format_count(supplier_count()),
                "detail": "active suppliers",
                "href": reverse("suppliers"),
                "enabled": True,
                **ui_item("suppliers"),
            },
            {
                "value": _format_count(client_count()),
                "detail": "active clients",
                "href": reverse("clients"),
                "enabled": True,
                **ui_item("clients"),
            },
            {
                "value": _format_count(recent_receiving),
                "detail": "Last 30 days",
                "href": reverse("operations_receiving"),
                **ui_item("receiving_records"),
            },
            {
                "value": _format_count(recent_deliveries),
                "detail": "All-time total",
                "href": reverse("operations_deliveries"),
                **ui_item("delivery_records"),
            },
        ],
        "modules": modules,
        "quickActions": quick_actions,
        "recentActivity": recent_activity,
        "lowStockAlerts": low_stock_alerts,
        "stockStatusChart": stock_status_chart,
        # Module cards + Needs Attention; built only for the Command Center and
        # the Operations page (its open-work strip and per-workflow counts), so
        # other pages (which get this same initial data) pay no extra queries.
        "dashboard": build_dashboard(user)
        if current_path in (reverse("module_launcher"), reverse("operations"))
        else None,
        "pollIntervalMs": 60000,
    }


def _build_command_center_initial_data(request, current_path=None):
    user = request.user
    can_view_stock = user_can_view_stock(user)
    can_use_operations = user_can_use_stock_operations(user)
    low_stock_count, out_of_stock_count = low_stock_counts() if can_view_stock else ("-", 0)
    pending_reservations = pending_reservation_count() if can_view_stock else "-"
    pending_issues = pending_issue_count() if can_view_stock else "-"
    pending_repairs = pending_repair_count() if can_view_stock else "-"
    overdue_issues = overdue_issue_count() if can_view_stock else 0
    repairs_no_vendor = repairs_without_vendor_count() if can_view_stock else 0
    can_create_delivery = user.has_perm(
        stock_constants.ADD_DELIVERY_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_reservation = user.has_perm(
        stock_constants.ADD_RESERVATION_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_issue = user.has_perm(
        stock_constants.ADD_ISSUE_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_repair = user.has_perm(
        stock_constants.ADD_REPAIR_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_removal = user.has_perm(
        stock_constants.ADD_REMOVAL_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_client_return = user.has_perm(
        stock_constants.ADD_CLIENT_RETURN_RECORD
    ) and user.has_perm(stock_constants.CHANGE_PRODUCT_UNIT)
    can_create_client_upgrade = user.has_perm(stock_constants.ADD_CLIENT_UPGRADE_RECORD)
    can_create_updater = user.has_perm(stock_constants.ADD_UPDATER)
    can_receive_stock = user.has_perm(
        stock_constants.ADD_RECEIVING_RECORD
    ) and user.has_perm(stock_constants.ADD_PRODUCT_UNIT)

    metrics = [
        {
            "value": active_product_count() if can_view_stock else "-",
            **ui_item("total_products"),
        },
        {
            "value": available_unit_count() if can_view_stock else "-",
            **ui_item("available_stock"),
        },
        {
            "value": reserved_unit_count() if can_view_stock else "-",
            **ui_item("reserved_stock"),
        },
        {
            "value": low_stock_count,
            **ui_item("low_stock"),
        },
        {
            "value": out_of_stock_count,
            **ui_item("out_of_stock"),
        },
        {
            "value": delivery_record_count() if can_view_stock else "-",
            **ui_item("delivery_records"),
        },
        {
            "label": "Recent Receiving",
            "value": recent_receiving_count() if can_view_stock else "-",
            "tone": "green",
            "note": "Operational receiving records",
        },
    ]

    quick_actions = [
        {
            "href": reverse("inventory_add_product")
            if user.has_perm(stock_constants.ADD_PRODUCT)
            else None,
            "enabled": user.has_perm(stock_constants.ADD_PRODUCT),
            "description": "Register new item to catalogue",
            **ui_item("add_product"),
        },
        {
            "href": reverse("inventory_groups")
            if user.has_perm(stock_constants.VIEW_PRODUCT_GROUP)
            else None,
            "enabled": user.has_perm(stock_constants.VIEW_PRODUCT_GROUP),
            "description": "Merge interchangeable products into one stock view",
            **ui_item("product_groups"),
        },
        {
            "href": reverse("operations_create_delivery")
            if can_create_delivery
            else None,
            "enabled": can_create_delivery,
            "description": "Initiate outbound delivery order",
            **ui_item("create_delivery"),
        },
        {
            "href": reverse("operations_create_reservation")
            if can_create_reservation
            else None,
            "enabled": can_create_reservation,
            "description": "Hold available stock for a person, client, or job",
            **ui_item("create_reservation"),
        },
        {
            "href": reverse("operations_create_issue")
            if can_create_issue
            else None,
            "enabled": can_create_issue,
            "description": "Assign stock to an employee, with a return date if it is coming back",
            **ui_item("create_issue"),
        },
        {
            "href": reverse("operations_create_repair")
            if can_create_repair
            else None,
            "enabled": can_create_repair,
            "description": "Move available stock into repair or testing",
            **ui_item("create_repair"),
        },
        {
            "href": reverse("operations_create_removal")
            if can_create_removal
            else None,
            "enabled": can_create_removal,
            "description": "Permanently remove a unit for damage, loss, theft, or write-off",
            **ui_item("create_removal"),
        },
        {
            "href": reverse("operations_create_client_return")
            if can_create_client_return
            else None,
            "enabled": can_create_client_return,
            "description": "Record sold stock returned by a client",
            **ui_item("create_client_return"),
        },
        {
            "href": reverse("operations_create_client_request")
            if user.has_perm(stock_constants.ADD_CLIENT_REQUEST)
            else None,
            "enabled": user.has_perm(stock_constants.ADD_CLIENT_REQUEST),
            "description": "Track a client request from email to delivery",
            **ui_item("create_client_request"),
        },
        {
            "href": reverse("operations_create_client_upgrade")
            if can_create_client_upgrade
            else None,
            "enabled": can_create_client_upgrade,
            "description": "Record a software upgrade done at a client site",
            **ui_item("create_client_upgrade"),
        },
        {
            "href": reverse("operations_create_updater")
            if can_create_updater
            else None,
            "enabled": can_create_updater,
            "description": "Add a software updater to the catalogue",
            **ui_item("create_updater"),
        },
        {
            "href": reverse("operations_receive_stock")
            if can_receive_stock
            else None,
            "enabled": can_receive_stock,
            "description": "Record supplier stock receipt",
            **ui_item("receive_stock"),
        },
        {
            "href": reverse("inventory_add_stock_unit")
            if user.has_perm(stock_constants.ADD_PRODUCT_UNIT)
            else None,
            "enabled": user.has_perm(stock_constants.ADD_PRODUCT_UNIT),
            "description": "Manual count or direct unit entry",
            **ui_item("add_stock_unit"),
        },
        {
            "href": reverse("supplier_new")
            if user.has_perm(stock_constants.ADD_SUPPLIER)
            else None,
            "enabled": user.has_perm(stock_constants.ADD_SUPPLIER),
            "description": "Create supplier master data",
            **ui_item("add_supplier"),
        },
        {
            "href": reverse("client_new")
            if user.has_perm(stock_constants.ADD_CLIENT)
            else None,
            "enabled": user.has_perm(stock_constants.ADD_CLIENT),
            "description": "Create client master data",
            **ui_item("add_client"),
        },
    ]

    modules = [
        {
            "description": "Products, stock units, availability",
            "href": reverse("inventory") if can_view_stock else None,
            "enabled": can_view_stock,
            "count": active_product_count() if can_view_stock else None,
            "meta": "products",
            **ui_item("inventory"),
        },
        {
            "description": "Receiving, delivery, reservation, assignment, repair, unit removal, client returns, stock history",
            "href": reverse("operations") if can_use_operations else None,
            "enabled": can_use_operations,
            "count": 7,
            "meta": "active workflows",
            **ui_item("operations"),
        },
        {
            "description": "Company-owned equipment",
            "href": None,
            "enabled": False,
            "count": None,
            "meta": "Coming later",
            **ui_item("assets"),
        },
        {
            "description": "Procedures, guides, documentation",
            "href": None,
            "enabled": False,
            "count": None,
            "meta": "Coming later",
            **ui_item("knowledge_base"),
        },
        {
            "description": "Stock and operations summaries",
            "href": None,
            "enabled": False,
            "count": None,
            "meta": "Coming later",
            **ui_item("reports"),
        },
    ]

    recent_activity = recent_stock_activity(user) if can_view_stock else []
    low_stock_alerts_panel = low_stock_alerts() if can_view_stock else []
    out_of_stock_products_panel = out_of_stock_products() if can_view_stock else []
    stock_status_chart = (
        stock_status_breakdown()
        if can_view_stock
        else {"available": "-", "total": "-", "bars": []}
    )
    initial_data = _command_center_initial_data(
        request=request,
        user=user,
        metrics=metrics,
        quick_actions=quick_actions,
        modules=modules,
        recent_activity=recent_activity,
        low_stock_alerts=low_stock_alerts_panel,
        out_of_stock_products=out_of_stock_products_panel,
        stock_status_chart=stock_status_chart,
        pending_reservations=pending_reservations,
        pending_issues=pending_issues,
        pending_repairs=pending_repairs,
        overdue_issues=overdue_issues,
        repairs_no_vendor=repairs_no_vendor,
        current_path=current_path,
    )
    initial_data["clientMarkers"] = (
        client_markers() if user.has_perm(stock_constants.VIEW_CLIENT) else {}
    )

    return initial_data


@login_required
def command_center_data(request):
    return JsonResponse(
        _build_command_center_initial_data(
            request,
            current_path=reverse("module_launcher"),
        )
    )


@login_required
def module_launcher(request, *args, **kwargs):
    route_name = request.resolver_match.url_name
    required_permissions = WRITE_PAGE_PERMISSIONS.get(route_name, ())
    if required_permissions and not all(
        request.user.has_perm(permission) for permission in required_permissions
    ):
        raise PermissionDenied

    initial_data = _build_command_center_initial_data(request)

    context = {
        "initial_data": initial_data,
        "vite_dev_server": settings.BIM_VITE_DEV_SERVER,
    }

    return render(request, "bim/react_app.html", context)
