from django.contrib import admin
from django.contrib.auth.models import Group, Permission, User
from django.contrib.auth.tokens import default_token_generator
from django.contrib.messages.storage.fallback import FallbackStorage
from django.core import mail
from django.core.management import call_command
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection, models
from django.db.migrations.executor import MigrationExecutor
from django.test import RequestFactory, SimpleTestCase, TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from django.utils import timezone
import base64
from io import BytesIO, StringIO
from datetime import date, time, timedelta
from pathlib import Path
from PIL import Image
from tempfile import TemporaryDirectory
from unittest.mock import patch

from apps.core.ui_config import UI_TOKENS, ui_item

PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_ROOT = PROJECT_ROOT / "backend"
FRONTEND_SRC = PROJECT_ROOT / "frontend" / "src"
REACT_APP_SOURCE = FRONTEND_SRC / "routes" / "AppRouter.jsx"
REACT_REGISTRY_SOURCE = FRONTEND_SRC / "constants" / "uiRegistry.js"
REACT_STATUS_STYLES_SOURCE = FRONTEND_SRC / "constants" / "statusStyles.js"
REACT_SHELL_TEMPLATE = BACKEND_ROOT / "templates" / "bim" / "react_app.html"


def _admin_user_change_data(user, **overrides):
    data = {
        "username": user.username,
        "password": user.password,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_active": "on",
        "date_joined": user.date_joined.strftime("%Y-%m-%d %H:%M:%S"),
        "groups": [],
        "user_permissions": [],
    }
    data.update(overrides)
    return data

from .admin import ProductAdmin, ProductUnitAdmin, ProductUnitPurchaseForm
from .management.commands.seed_demo_data import SEED_CATEGORY_NAMES
from apps.core.dashboard import build_dashboard
from .selectors import delivery_record_count
from .services import (
    advance_client_request,
    cancel_client_request,
    cancel_delivery_record,
    cancel_receiving_record,
    client_request_line_progress,
    client_request_progress_label,
    create_client_request,
    create_client_return_record,
    create_delivery_record,
    create_issue_record,
    create_receiving_record,
    create_repair_record,
    create_reservation_record,
    release_reservation_record,
    reserve_client_request_stock,
    return_issue_record,
    step_back_client_request,
    update_client_request,
    update_delivery_record_header,
    update_reservation_record_header,
)
from .models import (
    Brand,
    Category,
    Client,
    ClientRequest,
    ClientReturnItem,
    ClientReturnRecord,
    DeliveryItem,
    DeliveryRecord,
    InternalParty,
    IssueItem,
    IssueRecord,
    Product,
    ProductGroup,
    ProductModel,
    ProductUnit,
    ReceivingItem,
    ReceivingRecord,
    RemovalItem,
    RemovalRecord,
    RepairItem,
    RepairRecord,
    ReservationItem,
    ClientUpgradeRecord,
    Updater,
    RecordChange,
    RecordSignature,
    ReservationRecord,
    StockMovement,
    Supplier,
)


# Tests for Product admin list/search/filter configuration.
class ProductAdminTests(SimpleTestCase):
    def setUp(self):
        self.product_admin = ProductAdmin(Product, admin.site)

    def test_product_admin_has_staff_friendly_listing_tools(self):
        self.assertEqual(
            self.product_admin.list_display,
            (
                "descript",
                "sku",
                "barcode",
                "total_quantity",
                "available_quantity",
                "reserved_quantity",
                "issued_quantity",
                "sold_quantity",
                "repair_quantity",
                "removed_quantity",
                "reorder_stock_level",
                "stock_alert",
                "category",
                "brand",
                "model",
                "isactive",
                "crdate",
            ),
        )
        self.assertEqual(
            self.product_admin.search_fields,
            ("descript", "sku", "barcode"),
        )
        self.assertEqual(
            self.product_admin.list_filter,
            ("category", "model__brand", "group", "isactive"),
        )
        self.assertEqual(self.product_admin.readonly_fields, ("sku", "crdate"))
        self.assertEqual(self.product_admin.ordering, ("descript", "sku"))
        self.assertEqual(
            self.product_admin.list_select_related,
            ("category", "model__brand", "group"),
        )


class UIRegistryTests(SimpleTestCase):
    def test_core_ui_tokens_define_names_icons_and_tones(self):
        for key in (
            "inventory",
            "operations",
            "total_products",
            "available_stock",
            "out_of_stock",
            "low_stock",
            "add_stock_unit",
            "receive_stock",
            "create_delivery",
            "create_reservation",
            "create_repair",
            "create_client_return",
        ):
            token = UI_TOKENS[key]

            self.assertTrue(token.get("icon"))
            self.assertTrue(token.get("tone"))
            self.assertTrue(token.get("name") or token.get("label"))

    def test_ui_item_allows_local_overrides(self):
        item = ui_item("inventory", enabled=True)

        self.assertEqual(item["name"], "Inventory")
        self.assertEqual(item["icon"], "boxes")
        self.assertEqual(item["tone"], "blue")
        self.assertTrue(item["enabled"])

    def test_delivery_ui_tokens_use_same_icon_and_tone(self):
        delivery_records = UI_TOKENS["delivery_records"]
        create_delivery = UI_TOKENS["create_delivery"]
        reservation_records = UI_TOKENS["reservation_records"]
        create_reservation = UI_TOKENS["create_reservation"]
        repair_records = UI_TOKENS["repair_records"]
        create_repair = UI_TOKENS["create_repair"]
        client_return_records = UI_TOKENS["client_return_records"]
        create_client_return = UI_TOKENS["create_client_return"]

        self.assertEqual(create_delivery["icon"], delivery_records["icon"])
        self.assertEqual(delivery_records["tone"], "indigo")
        self.assertEqual(create_delivery["icon"], "delivery")
        self.assertEqual(create_delivery["tone"], "indigo")
        self.assertEqual(create_reservation["icon"], reservation_records["icon"])
        self.assertEqual(create_reservation["tone"], reservation_records["tone"])
        self.assertEqual(create_reservation["icon"], "clock-3")
        self.assertEqual(create_reservation["tone"], "purple")
        self.assertEqual(create_repair["icon"], repair_records["icon"])
        self.assertEqual(create_repair["tone"], repair_records["tone"])
        self.assertEqual(create_repair["icon"], "wrench")
        self.assertEqual(create_repair["tone"], "pink")
        self.assertEqual(create_client_return["icon"], client_return_records["icon"])
        self.assertEqual(create_client_return["tone"], client_return_records["tone"])
        self.assertEqual(create_client_return["icon"], "reset")
        self.assertEqual(create_client_return["tone"], "yellow")

    def test_frontend_uses_registry_for_workflow_icons(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertNotIn("<Download", app_source)
        self.assertNotIn("<Truck", app_source)
        self.assertIn("workflowMeta", REACT_REGISTRY_SOURCE.read_text(encoding="utf-8"))

    def test_command_center_layout_removes_duplicate_panels(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        command_center_source = app_source[
            app_source.index("function CommandCenter"):
            app_source.index("function SettingsPage")
        ]

        self.assertNotIn("<QuickActions", command_center_source)
        self.assertNotIn("<LowStockPanel", command_center_source)

    def test_topbar_has_theme_toggle_and_account_menu_without_refresh_or_quick_add(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        topbar_source = app_source[
            app_source.index("function Topbar"):
            app_source.index("function ThemeToggle")
        ]

        self.assertIn("<ThemeToggle", topbar_source)
        self.assertIn("<AccountMenu", topbar_source)
        self.assertNotIn("<QuickAddMenu", topbar_source)
        self.assertNotIn("<LogoutForm", topbar_source)
        self.assertNotIn("Refresh", topbar_source)

        account_menu_source = app_source[
            app_source.index("function AccountMenu"):
            app_source.index("function CommandCenter")
        ]
        self.assertIn("data.user?.displayName || data.user?.username", account_menu_source)
        self.assertIn("action={data.logoutHref}", account_menu_source)
        self.assertIn("Log out", account_menu_source)

    def test_product_details_page_renders_stock_units_and_permission_aware_actions(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        product_details_source = app_source[
            app_source.index("function ProductDetailsPage"):
            app_source.index("function ProductDetailMetric")
        ]

        self.assertIn("function ProductUnitRegister", app_source)
        self.assertIn("<ProductUnitRegister", product_details_source)
        self.assertIn("units={units}", product_details_source)
        self.assertIn("movements={movements}", product_details_source)
        self.assertIn("data.api.productMovements", product_details_source)
        self.assertIn('["Movements", movements.length]', product_details_source)
        self.assertIn("onUnitSaved={handleUnitSaved}", product_details_source)
        self.assertIn("data.quickActions.find", product_details_source)
        self.assertIn("Movement History", product_details_source)
        self.assertNotIn("activityTitle(unit)", product_details_source)
        self.assertNotIn('className="text-sm text-zinc-500"', product_details_source)
        self.assertNotIn("Supplier Code", product_details_source)
        self.assertNotIn('href="/inventory/receiving/new/"', product_details_source)
        self.assertNotIn('href="/inventory/deliveries/new/"', product_details_source)
        self.assertIn("function EditUnitModal", app_source)
        self.assertIn("data.permissions?.canEditStockUnit", product_details_source)
        self.assertNotIn("/admin/bim_stock/productunit/${unit.id}/change/", app_source)

    def test_inventory_product_rows_select_inline_detail_without_navigation(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        inventory_table_source = app_source[
            app_source.index("function InventoryTable"):
            app_source.index("function TableMessage")
        ]
        inline_detail_source = app_source[
            app_source.index("function ProductDetail"):
            app_source.index("function ProductDetailsPage")
        ]

        self.assertIn("onSelect(product.id)", inventory_table_source)
        self.assertNotIn("window.location.assign", inventory_table_source)
        self.assertIn('href={`/inventory/products/${product.id}/`}', inline_detail_source)
        self.assertNotIn("/admin/bim_stock/productunit/?q=", inline_detail_source)
        self.assertIn("{canEditProduct ? (", inline_detail_source)
        self.assertIn("Panel close coming later", inline_detail_source)
        self.assertIn("Full View", inline_detail_source)

    def test_inventory_page_reuses_command_center_kpi_cards(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        inventory_page_source = app_source[
            app_source.index("function InventoryPage"):
            app_source.index("function InventoryHeader")
        ]

        self.assertIn("const inventoryKpis = [", inventory_page_source)
        self.assertIn("<KpiGrid items={inventoryKpis}", inventory_page_source)
        self.assertNotIn("<InventoryMetric", inventory_page_source)
        self.assertNotIn("function InventoryMetric", app_source)

    def test_visible_future_actions_are_disabled_or_marked_coming_later(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        inventory_header_source = app_source[
            app_source.index("function InventoryHeader"):
            app_source.index("function ProductDetail")
        ]
        stock_entry_source = app_source[
            app_source.index("function StockEntryPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        # Export works now: it downloads the listed products or units as CSV.
        self.assertIn("onClick={onExport}", inventory_header_source)
        self.assertNotIn("Export coming later", inventory_header_source)
        self.assertIn("onScan={handleProductScan}", stock_entry_source)

    def test_add_product_page_can_create_catalogue_lookups_inline(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        add_product_source = app_source[
            app_source.index("function AddProductPage"):
            app_source.index("function StockEntryPage")
        ]

        self.assertIn("function SearchableCreatableSelect", app_source)
        self.assertNotIn("function LookupCreateControl", app_source)
        self.assertIn('createLookupOption("category"', add_product_source)
        self.assertIn('createLookupOption("brand"', add_product_source)
        self.assertNotIn('createLookupOption("supplier"', add_product_source)
        self.assertNotIn("defaultSupplier", add_product_source)
        self.assertNotIn("Client records are not implemented yet.", add_product_source)
        self.assertNotIn('createLookup("type"', add_product_source)
        self.assertNotIn("data.api.types", add_product_source)
        self.assertIn("reorderStockLevel", add_product_source)
        self.assertIn('payload.append("reorder_stock_level", form.reorderStockLevel)', add_product_source)
        self.assertNotIn('payload.append("printed"', add_product_source)
        self.assertNotIn("minimum_stock_level", add_product_source)

    def test_add_product_header_does_not_show_breadcrumb_trail(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        header_source = app_source[
            app_source.index("function AddProductHeader"):
            app_source.index("function FormSection")
        ]

        self.assertIn("Add Product", header_source)
        self.assertNotIn("BIM Nexus", header_source)
        self.assertNotIn("BIM Stock", header_source)
        self.assertNotIn(">05<", header_source)
        self.assertNotIn('className="font-mono text-white">05', header_source)

    def test_add_product_page_supports_click_drop_and_upload_for_product_images(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        add_product_source = app_source[
            app_source.index("function AddProductPage"):
            app_source.index("function StockEntryPage")
        ]
        save_product_start = add_product_source.index("async function saveProduct")
        save_product_source = add_product_source[
            save_product_start:
            add_product_source.index("  return (", save_product_start)
        ]

        self.assertIn("const imageInputRef = useRef(null)", add_product_source)
        self.assertIn("const cameraInputRef = useRef(null)", add_product_source)
        self.assertIn('type="file"', add_product_source)
        self.assertIn('accept="image/png,image/jpeg"', add_product_source)
        self.assertIn('accept="image/*"', add_product_source)
        self.assertIn('capture="environment"', add_product_source)
        self.assertIn("onClick={() => imageInputRef.current?.click()}", add_product_source)
        self.assertIn("onClick={() => cameraInputRef.current?.click()}", add_product_source)
        self.assertIn("Take Photo", add_product_source)
        self.assertIn("onDrop={handleImageDrop}", add_product_source)
        self.assertIn("const payload = new FormData()", save_product_source)
        self.assertIn('payload.append("image", form.imageFile)', save_product_source)
        self.assertNotIn('"Content-Type": "application/json"', save_product_source)

    def test_receive_stock_page_can_search_and_create_suppliers(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        stock_entry_source = app_source[
            app_source.index("function StockEntryPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn("function SearchableCreatableSelect", app_source)
        self.assertIn("function createSupplierOption", stock_entry_source)
        self.assertIn("__pending: true", stock_entry_source)
        self.assertIn('label="Supplier"', stock_entry_source)
        self.assertIn('placeholder="Search or create supplier..."', stock_entry_source)
        self.assertIn("onCreate={createSupplierOption}", stock_entry_source)
        self.assertNotIn("options={suppliers.map((item) => [item.id, item.name])}", stock_entry_source)

    def test_receive_stock_date_defaults_to_today_and_uses_calendar_input(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        stock_entry_source = app_source[
            app_source.index("function StockEntryPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn('todayLocal()', stock_entry_source)
        self.assertIn("entryDate: today", stock_entry_source)
        self.assertIn('label={isReceiving ? "Receiving Date" : "Entry Date"}', stock_entry_source)
        self.assertIn('<DateInput value={form.entryDate}', stock_entry_source)

    def test_receive_stock_received_by_uses_logged_in_user_without_selector(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        stock_entry_source = app_source[
            app_source.index("function StockEntryPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn('const handledByName = data.user?.displayName || data.user?.username || "-"', stock_entry_source)
        self.assertIn('value={handledByName}', stock_entry_source)
        self.assertNotIn("activeUsers", stock_entry_source)
        self.assertNotIn("data.api.activeUsers", stock_entry_source)
        self.assertNotIn("form.handledBy", stock_entry_source)
        self.assertNotIn('<Field label={isReceiving ? "Received By" : "Added By"}>', stock_entry_source)
        self.assertNotIn('placeholder="Select active user"', stock_entry_source)

    def test_receive_stock_submits_one_receiving_record_and_preserves_add_unit_api(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        stock_entry_source = app_source[
            app_source.index("function StockEntryPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn("async function createReceivingRecord()", stock_entry_source)
        self.assertIn("async function createProductUnits()", stock_entry_source)
        self.assertIn("fetch(data.api.receivingRecords", stock_entry_source)
        self.assertIn("fetch(data.api.productUnits", stock_entry_source)
        self.assertIn("item_inputs: itemInputs", stock_entry_source)
        # Generation moved to the backend: only typed serials are sent, plus how many are auto-made.
        self.assertIn("serial_numbers: typedSerials", stock_entry_source)
        self.assertIn("auto_serial_count: quantity - typedSerials.length", stock_entry_source)
        self.assertIn('label="Purchase Order #"', stock_entry_source)
        self.assertIn('label="Supplier Invoice #"', stock_entry_source)
        self.assertNotIn('label="Reference Number"', stock_entry_source)
        self.assertNotIn('label="Delivery Note Number"', stock_entry_source)
        self.assertIn("if (isReceiving) {", stock_entry_source)
        self.assertIn("await createReceivingRecord();", stock_entry_source)
        self.assertIn("await createProductUnits();", stock_entry_source)
        self.assertIn(
            "navigateAfterDelay(created.id ? `/operations/receiving/${created.id}/` : data.routes.receivingRecords)",
            stock_entry_source,
        )
        self.assertNotIn("Invoice Reference", stock_entry_source)
        self.assertNotIn("invoiceReference", stock_entry_source)

    def test_receiving_records_route_uses_real_api_screen(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        receiving_source = app_source[
            app_source.index("function ReceivingRecordsPage"):
            app_source.index("function ReceivingRecordDetailPage")
        ]

        self.assertIn("data.api.receivingRecords", receiving_source)
        self.assertIn("fetch(endpoint", receiving_source)
        self.assertIn("Receiving Records", receiving_source)
        self.assertIn("record.total_quantity", receiving_source)
        self.assertIn("supplier_name", receiving_source)
        self.assertIn("po_number", receiving_source)
        self.assertIn("supplier_invoice_number", receiving_source)
        self.assertIn("<EmptyState", receiving_source)
        self.assertIn("<ReceivingRecordsPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Receiving Records"', app_source)

    def test_receiving_record_detail_route_uses_real_api_screen(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        detail_source = app_source[
            app_source.index("function ReceivingRecordDetailPage"):
            app_source.index("function ReceivingItemsTable")
        ]

        self.assertIn("data.api.receivingRecordDetail", detail_source)
        self.assertIn("receivingId", detail_source)
        self.assertIn("Back to Receiving Records", detail_source)
        self.assertIn("record.items", detail_source)
        self.assertIn("<ReceivingItemsTable", detail_source)
        self.assertIn("Reference cost only", app_source)
        self.assertIn("<ReceivingRecordDetailPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Receiving Record"', app_source)

    def test_delivery_records_route_uses_real_api_screen(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        delivery_source = app_source[
            app_source.index("function DeliveryRecordsPage"):
            app_source.index("function DeliveryRecordDetailPage")
        ]

        self.assertIn("data.api.deliveries", delivery_source)
        self.assertIn("fetch(endpoint", delivery_source)
        self.assertIn("Delivery Records", delivery_source)
        self.assertIn("record.total_units", delivery_source)
        self.assertIn("customer_name", delivery_source)
        self.assertIn("<EmptyState", delivery_source)
        self.assertIn("<DeliveryRecordsPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Delivery Records"', app_source)

    def test_delivery_record_detail_route_uses_real_api_screen(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        detail_source = app_source[
            app_source.index("function DeliveryRecordDetailPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn("data.api.deliveryDetail", detail_source)
        self.assertIn("deliveryId", detail_source)
        self.assertIn("Back to Delivery Records", detail_source)
        self.assertIn("record.items", detail_source)
        self.assertIn("Delivered Items", detail_source)
        self.assertIn("<DeliveryRecordDetailPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Delivery Record"', app_source)

    def test_delivery_record_detail_has_office_safe_correction_actions(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        detail_source = app_source[
            app_source.index("function DeliveryRecordDetailPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertIn("Edit Details", detail_source)
        self.assertIn("Cancel Record", detail_source)
        self.assertIn("customer_name", detail_source)
        self.assertIn("delivery_date", detail_source)
        self.assertIn("cancel_reason", detail_source)
        self.assertIn("Wrong unit, product, or serial entries should be cancelled and recreated when safe.", detail_source)

    def test_client_return_action_is_only_on_delivery_detail(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        receiving_detail_source = app_source[
            app_source.index("function ReceivingRecordDetailPage"):
            app_source.index("function ReceivingCorrectionPanel")
        ]
        delivery_detail_source = app_source[
            app_source.index("function DeliveryRecordDetailPage"):
            app_source.index("function CreateDeliveryPage")
        ]

        self.assertNotIn("Create Client Return", receiving_detail_source)
        self.assertNotIn("client-returns/new", receiving_detail_source)
        self.assertIn("Create Client Return", delivery_detail_source)
        self.assertIn("client-returns/new", delivery_detail_source)

    def test_create_delivery_redirects_to_delivery_detail(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        delivery_source = app_source[
            app_source.index("function CreateDeliveryPage"):
            app_source.index("function AddProductHeader")
        ]

        self.assertIn(
            "navigateAfterDelay(created.id ? `/operations/deliveries/${created.id}/` : data.routes.deliveryRecords)",
            delivery_source,
        )
        self.assertNotIn("window.location.assign(data.routes.inventory)", delivery_source)

    def test_operations_record_routes_separate_list_and_detail_matches(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        routes_source = app_source[app_source.index("const appRoutes = ["):]

        self.assertIn('match: (path) => path === "/operations/receiving/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/receiving/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/receiving\\/\\d+\\//.test(path)', routes_source)
        self.assertIn('<StockEntryPage data={data} mode="receive" />', routes_source)
        self.assertIn("<ReceivingRecordDetailPage data={data}", routes_source)
        self.assertIn('match: (path) => path === "/operations/deliveries/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/deliveries/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/deliveries\\/\\d+\\//.test(path)', routes_source)
        self.assertIn("<CreateDeliveryPage data={data}", routes_source)
        self.assertIn("<DeliveryRecordsPage data={data}", routes_source)
        self.assertIn("<DeliveryRecordDetailPage data={data}", routes_source)
        self.assertIn('match: (path) => path === "/operations/reservations/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/reservations/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/reservations\\/\\d+\\//.test(path)', routes_source)
        self.assertIn("<CreateReservationPage data={data}", routes_source)
        self.assertIn("<ReservationRecordsPage data={data}", routes_source)
        self.assertIn("<ReservationRecordDetailPage data={data}", routes_source)
        self.assertIn('match: (path) => path === "/operations/issues/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/issues/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/issues\\/\\d+\\//.test(path)', routes_source)
        self.assertIn("<CreateIssuePage data={data}", routes_source)
        self.assertIn("<IssueRecordsPage data={data}", routes_source)
        self.assertIn("<IssueRecordDetailPage data={data}", routes_source)
        self.assertIn('match: (path) => path === "/operations/repairs/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/repairs/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/repairs\\/\\d+\\//.test(path)', routes_source)
        self.assertIn("<CreateRepairPage data={data}", routes_source)
        self.assertIn("<RepairRecordsPage data={data}", routes_source)
        self.assertIn("<RepairRecordDetailPage data={data}", routes_source)
        self.assertIn('match: (path) => path === "/operations/client-returns/"', routes_source)
        self.assertIn('match: (path) => path.startsWith("/operations/client-returns/new")', routes_source)
        self.assertIn('match: (path) => /^\\/operations\\/client-returns\\/\\d+\\//.test(path)', routes_source)
        self.assertIn("<CreateClientReturnPage data={data}", routes_source)
        self.assertIn("<ClientReturnRecordsPage data={data}", routes_source)
        self.assertIn("<ClientReturnRecordDetailPage data={data}", routes_source)
        self.assertNotIn('path.startsWith("/inventory/receiving/new")', routes_source)
        self.assertNotIn('path.startsWith("/inventory/deliveries/new")', routes_source)
        self.assertNotIn('path.startsWith("/operations/receiving")', routes_source)
        self.assertNotIn('path.startsWith("/operations/deliveries")', routes_source)

    def test_frontend_has_reservation_list_detail_and_create_screens(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn("function ReservationRecordsPage", app_source)
        self.assertIn("function ReservationRecordDetailPage", app_source)
        self.assertIn("function CreateReservationPage", app_source)
        self.assertIn("data.api.reservations", app_source)
        self.assertIn("data.api.reservationDetail", app_source)
        self.assertIn("Release Reservation", app_source)
        self.assertIn("Deliver reserved stock to the client directly", app_source)
        self.assertIn("/operations/deliveries/new/?reservation=", app_source)

    def test_frontend_has_issue_list_detail_and_create_screens(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn("function IssueRecordsPage", app_source)
        self.assertIn("function IssueRecordDetailPage", app_source)
        self.assertIn("function CreateIssuePage", app_source)
        self.assertIn("data.api.issues", app_source)
        self.assertIn("data.api.issueDetail", app_source)
        self.assertIn("Return Assignment", app_source)
        self.assertIn("Assigned units must be returned before delivery.", app_source)

    def test_frontend_has_repair_list_detail_and_create_screens(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn("function RepairRecordsPage", app_source)
        self.assertIn("function RepairRecordDetailPage", app_source)
        self.assertIn("function CreateRepairPage", app_source)
        self.assertIn("data.api.repairs", app_source)
        self.assertIn("data.api.repairDetail", app_source)
        self.assertIn("Resolve Repair", app_source)
        self.assertIn("Reserved, issued, and sold units must use their own workflows before repair.", app_source)

    def test_frontend_has_removal_list_detail_and_create_screens(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn("function RemovalRecordsPage", app_source)
        self.assertIn("function RemovalRecordDetailPage", app_source)
        self.assertIn("function CreateRemovalPage", app_source)
        self.assertIn("data.api.removals", app_source)
        self.assertIn("data.api.removalDetail", app_source)
        self.assertIn("exclude_status=sold,removed", app_source)
        self.assertIn("This removal is permanent. Units do not return to active stock.", app_source)

    def test_frontend_has_client_return_list_detail_and_create_screens(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn("function ClientReturnRecordsPage", app_source)
        self.assertIn("function ClientReturnRecordDetailPage", app_source)
        self.assertIn("function CreateClientReturnPage", app_source)
        self.assertIn("data.api.clientReturns", app_source)
        self.assertIn("data.api.clientReturnDetail", app_source)
        self.assertIn("Return to available", app_source)
        self.assertIn("Send to repair", app_source)
        self.assertIn("not a delivery cancellation", app_source)
        self.assertIn("not a financial refund or credit", app_source)

    def test_frontend_inventory_status_vocabulary_matches_product_unit_statuses(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        status_source = REACT_STATUS_STYLES_SOURCE.read_text(encoding="utf-8")

        for status in ("available", "reserved", "issued", "sold", "repair", "inactive"):
            self.assertIn(f'["{status}",', app_source)
            self.assertIn(f"{status}:", status_source)

        self.assertNotIn('["returned",', app_source)
        self.assertNotIn("returned:", status_source)
        self.assertNotIn("damaged:", status_source)

    def test_legacy_stock_template_routes_are_not_exposed(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        react_shell_source = REACT_SHELL_TEMPLATE.read_text(encoding="utf-8")

        response = self.client.get("/stock/")

        self.assertEqual(response.status_code, 404)
        self.assertNotIn('"/stock/', app_source)
        self.assertNotIn('href="/stock/', app_source)
        self.assertNotIn("bim_stock:", react_shell_source)


# Tests the available stock count shown in Product admin.
class ProductAdminStockCountTests(TestCase):
    def setUp(self):
        self.product_admin = ProductAdmin(Product, admin.site)
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )

    def test_product_stock_counts_use_only_active_units(self):
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-1",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-2",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="INACTIVE",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=False,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="RESERVED",
            status=ProductUnit.STATUS_RESERVED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="ISSUED",
            status=ProductUnit.STATUS_ISSUED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="REPAIR",
            status=ProductUnit.STATUS_REPAIR,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="REMOVED",
            status=ProductUnit.STATUS_REMOVED,
            isactive=True,
        )

        # Total Stock = available + reserved + issued + repair. The sold unit,
        # the removed unit, and the isactive=False unit must not count toward it.
        self.assertEqual(self.product.total_units, 5)
        self.assertEqual(self.product.available_units, 2)
        self.assertEqual(self.product.reserved_units, 1)
        self.assertEqual(self.product.issued_units, 1)
        self.assertEqual(self.product.sold_units, 1)
        self.assertEqual(self.product.repair_units, 1)
        self.assertEqual(self.product.removed_units, 1)
        self.assertEqual(self.product_admin.total_quantity(self.product), 5)
        self.assertEqual(self.product_admin.available_quantity(self.product), 2)
        self.assertEqual(self.product_admin.removed_quantity(self.product), 1)

    def test_product_stock_alert_uses_product_thresholds(self):
        self.product.reorder_stock_level = 3
        self.product.save()
        ProductUnit.objects.create(
            product=self.product,
            serial_number="AVAILABLE-THRESHOLD",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )

        self.assertTrue(self.product.is_low_stock)
        self.assertEqual(self.product.stock_alert_tone, "warning")
        self.assertEqual(self.product_admin.stock_alert(self.product), "Low")

    def test_sold_units_do_not_count_as_available_after_admin_action(self):
        product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="SELL-ME",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=True,
        )

        product_unit_admin.mark_as_sold(
            request=None,
            queryset=ProductUnit.objects.filter(pk=unit.pk),
        )
        unit.refresh_from_db()

        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(unit.sold_date, timezone.localdate())
        self.assertEqual(self.product_admin.available_quantity(self.product), 0)


# Tests for ProductUnit admin list/search/filter/form layout configuration.
class ProductUnitAdminTests(SimpleTestCase):
    def setUp(self):
        self.product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)

    def test_product_unit_admin_has_staff_friendly_listing_tools(self):
        self.assertEqual(
            self.product_unit_admin.list_display,
            (
                "product",
                "serial_number",
                "status",
                "supplier",
                "cost",
                "selling_price",
                "purchase_date",
                "sold_date",
                "isactive",
            ),
        )
        self.assertEqual(
            self.product_unit_admin.search_fields,
            (
                "serial_number",
                "product__descript",
                "product__sku",
                "product__barcode",
            ),
        )
        self.assertEqual(
            self.product_unit_admin.list_filter,
            (
                "status",
                "product__category",
                "product__model__brand",
                "supplier",
                "isactive",
                "purchase_date",
                "sold_date",
            ),
        )
        self.assertEqual(self.product_unit_admin.readonly_fields, ("crdate",))
        self.assertEqual(self.product_unit_admin.actions, ("mark_as_sold",))
        self.assertEqual(
            self.product_unit_admin.list_select_related,
            ("product", "product__category", "product__model__brand", "supplier"),
        )
        self.assertEqual(
            self.product_unit_admin.autocomplete_fields,
            ("product", "supplier"),
        )
        self.assertEqual(
            self.product_unit_admin.fieldsets,
            (
                (
                    "Stock item",
                    {
                        "fields": (
                            "product",
                            "serial_number",
                            "status",
                            "isactive",
                        )
                    },
                ),
                (
                    "Purchase",
                    {
                        "fields": (
                            "supplier",
                            "cost",
                            "purchase_date",
                        )
                    },
                ),
                (
                    "Sale",
                    {
                        "fields": (
                            "selling_price",
                            "sold_date",
                        )
                    },
                ),
                (
                    "Notes",
                    {
                        "fields": (
                            "notes",
                            "crdate",
                        )
                    },
                ),
            ),
        )


class ReceivingAdminTests(SimpleTestCase):
    def test_receiving_admin_has_staff_friendly_configuration(self):
        from .admin import ReceivingRecordAdmin
        from .models import ReceivingRecord

        receiving_admin = ReceivingRecordAdmin(ReceivingRecord, admin.site)

        self.assertEqual(
            receiving_admin.list_display,
            (
                "receiving_number",
                "supplier",
                "received_date",
                "status",
                "total_quantity",
                "created_by",
                "isactive",
                "crdate",
            ),
        )
        self.assertEqual(
            receiving_admin.search_fields,
            (
                "receiving_number",
                "supplier__name",
                "items__product__descript",
                "items__serial_number",
                "items__product_unit__serial_number",
            ),
        )
        self.assertEqual(
            receiving_admin.list_filter,
            ("status", "supplier", "received_date", "isactive"),
        )
        self.assertEqual(
            receiving_admin.readonly_fields,
            ("receiving_number", "cancelled_at", "crdate"),
        )


# Tests purchase defaults used when adding new ProductUnit records.
class ProductUnitPurchaseFormTests(SimpleTestCase):
    def test_new_product_unit_defaults_to_available_purchase_today(self):
        form = ProductUnitPurchaseForm()

        self.assertEqual(
            form.fields["status"].initial,
            ProductUnit.STATUS_AVAILABLE,
        )
        self.assertEqual(form.fields["purchase_date"].initial, timezone.localdate())


# Tests selling workflow behavior in ProductUnit admin.
class ProductUnitSellingWorkflowTests(TestCase):
    def setUp(self):
        self.product_unit_admin = ProductUnitAdmin(ProductUnit, admin.site)
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        self.unit = ProductUnit.objects.create(
            product=product,
            serial_number="SOLD-BY-FORM",
            status=ProductUnit.STATUS_AVAILABLE,
        )

    def test_admin_save_sets_sold_date_when_unit_is_sold(self):
        self.unit.status = ProductUnit.STATUS_SOLD
        self.unit.selling_price = 250

        self.product_unit_admin.save_model(
            request=None,
            obj=self.unit,
            form=None,
            change=True,
        )
        self.unit.refresh_from_db()

        self.assertEqual(self.unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(self.unit.selling_price, 250)
        self.assertEqual(self.unit.sold_date, timezone.localdate())


# Tests BIM Nexus auth, role preparation, and Command Center behavior.
class BIMPOSAccessTests(TestCase):
    def test_login_page_uses_bim_nexus_template(self):
        response = self.client.get("/accounts/login/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertContains(response, "BIM Nexus Login")
        self.assertContains(response, '"type": "login"')

    def test_login_accepts_internal_email_or_username(self):
        User.objects.create_user(
            username="jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password="test-pass",
        )

        email_response = self.client.post(
            "/accounts/login/",
            {
                "username": "jad.alasmar@bimpos.com",
                "password": "test-pass",
            },
        )
        self.client.logout()
        username_response = self.client.post(
            "/accounts/login/",
            {
                "username": "jad.alasmar",
                "password": "test-pass",
            },
        )

        self.assertEqual(email_response.status_code, 302)
        self.assertEqual(email_response.url, "/")
        self.assertEqual(username_response.status_code, 302)
        self.assertEqual(username_response.url, "/")

    def test_email_login_rejects_duplicate_email(self):
        User.objects.create_user(
            username="first.user",
            email="shared@bimpos.com",
            password="test-pass",
        )
        User.objects.create_user(
            username="second.user",
            email="shared@bimpos.com",
            password="test-pass",
        )

        response = self.client.post(
            "/accounts/login/",
            {
                "username": "shared@bimpos.com",
                "password": "test-pass",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Invalid username/email or password.")

    def test_user_admin_rejects_duplicate_email_on_change(self):
        from apps.accounts.forms import BimUserChangeForm

        first_user = User.objects.create_user(
            username="first.user",
            email="shared@bimpos.com",
            password="test-pass",
        )
        second_user = User.objects.create_user(
            username="second.user",
            email="second@bimpos.com",
            password="test-pass",
        )

        form = BimUserChangeForm(
            data=_admin_user_change_data(second_user, email="SHARED@bimpos.com"),
            instance=second_user,
        )

        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)
        self.assertIn(first_user.email, form.errors["email"][0])

    def test_user_admin_rejects_blank_email_on_change(self):
        from apps.accounts.forms import BimUserChangeForm

        user = User.objects.create_user(
            username="jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password="test-pass",
        )

        form = BimUserChangeForm(
            data=_admin_user_change_data(user, email=""),
            instance=user,
        )

        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)

    def test_user_admin_rejects_duplicate_email_on_add(self):
        from apps.accounts.forms import BimUserCreationForm

        existing_user = User.objects.create_user(
            username="existing.user",
            email="shared@bimpos.com",
            password="test-pass",
        )

        form = BimUserCreationForm(
            data={
                "email": "SHARED@bimpos.com",
            },
        )

        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)
        self.assertIn(existing_user.email, form.errors["email"][0])

    def test_user_admin_creation_accepts_email_only(self):
        from apps.accounts.forms import BimUserCreationForm

        form = BimUserCreationForm(data={"email": "Jad.Alasmar@bimpos.com"})

        self.assertTrue(form.is_valid(), form.errors)
        user = form.save()
        self.assertEqual(user.email, "jad.alasmar@bimpos.com")
        self.assertTrue(user.username.startswith("pending-jad.alasmar"))
        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.is_active)
        self.assertTrue(user.groups.filter(name="Viewer").exists())

    def test_new_normal_users_start_in_viewer_group(self):
        user = User.objects.create_user(username="new-user", password="test-pass")

        self.assertTrue(user.groups.filter(name="Viewer").exists())

    def test_user_admin_creation_generates_unique_pending_usernames(self):
        from apps.accounts.forms import BimUserCreationForm

        first_form = BimUserCreationForm(data={"email": "jad.alasmar@bimpos.com"})
        second_form = BimUserCreationForm(data={"email": "jad.alasmar@example.com"})

        self.assertTrue(first_form.is_valid(), first_form.errors)
        first_user = first_form.save()
        self.assertTrue(second_form.is_valid(), second_form.errors)
        second_user = second_form.save()

        self.assertNotEqual(first_user.username, second_user.username)
        self.assertTrue(second_user.username.startswith("pending-jad.alasmar"))

    def test_user_admin_allows_unchanged_email_on_change(self):
        from apps.accounts.forms import BimUserChangeForm

        user = User.objects.create_user(
            username="jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password="test-pass",
        )

        form = BimUserChangeForm(
            data=_admin_user_change_data(user),
            instance=user,
        )

        self.assertTrue(form.is_valid(), form.errors)

    def test_password_setup_link_sets_username_and_first_password(self):
        user = User.objects.create_user(
            username="pending-jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        setup_url = f"/accounts/setup/{uidb64}/{token}/"

        get_response = self.client.get(setup_url)
        post_response = self.client.post(
            setup_url,
            {
                "username": "jad.alasmar",
                "first_name": "Jad",
                "last_name": "Alasmar",
                "new_password1": "StrongPass123!",
                "new_password2": "StrongPass123!",
            },
        )
        user.refresh_from_db()

        self.assertEqual(get_response.status_code, 200)
        self.assertTemplateUsed(get_response, "bim/react_app.html")
        self.assertContains(get_response, "Create your BIM Nexus account")
        self.assertEqual(post_response.status_code, 302)
        self.assertEqual(post_response.url, "/accounts/login/")
        self.assertEqual(user.username, "jad.alasmar")
        self.assertEqual(user.first_name, "Jad")
        self.assertEqual(user.last_name, "Alasmar")
        self.assertTrue(user.has_usable_password())
        self.assertTrue(
            self.client.login(
                username="jad.alasmar@bimpos.com",
                password="StrongPass123!",
            )
        )

    def test_password_setup_username_suggestion_is_placeholder_only(self):
        user = User.objects.create_user(
            username="pending-jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)

        response = self.client.get(f"/accounts/setup/{uidb64}/{token}/")

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, '"usernamePlaceholder": "jad.alasmar"')
        self.assertNotContains(response, '"value": "jad.alasmar"')

    def test_password_setup_blank_username_uses_email_default(self):
        user = User.objects.create_user(
            username="pending-jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)

        response = self.client.post(
            f"/accounts/setup/{uidb64}/{token}/",
            {
                "username": "",
                "first_name": "Jad",
                "last_name": "Alasmar",
                "new_password1": "StrongPass123!",
                "new_password2": "StrongPass123!",
            },
        )
        user.refresh_from_db()

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, "/accounts/login/")
        self.assertEqual(user.username, "jad.alasmar")
        self.assertTrue(user.has_usable_password())

    def test_password_setup_requires_first_and_last_name(self):
        user = User.objects.create_user(
            username="pending-jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)

        response = self.client.post(
            f"/accounts/setup/{uidb64}/{token}/",
            {
                "username": "jad.alasmar",
                "first_name": "",
                "last_name": "",
                "new_password1": "StrongPass123!",
                "new_password2": "StrongPass123!",
            },
        )
        user.refresh_from_db()

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "This field is required")
        self.assertEqual(user.username, "pending-jad.alasmar")
        self.assertFalse(user.has_usable_password())

    def test_password_setup_rejects_duplicate_username(self):
        User.objects.create_user(username="jad.alasmar", email="existing@bimpos.com")
        user = User.objects.create_user(
            username="pending-jad.alasmar",
            email="new.user@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)

        response = self.client.post(
            f"/accounts/setup/{uidb64}/{token}/",
            {
                "username": "JAD.ALASMAR",
                "first_name": "New",
                "last_name": "User",
                "new_password1": "StrongPass123!",
                "new_password2": "StrongPass123!",
            },
        )
        user.refresh_from_db()

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Username is already used")
        self.assertEqual(user.username, "pending-jad.alasmar")
        self.assertFalse(user.has_usable_password())

    def test_password_setup_rejects_invalid_token(self):
        user = User.objects.create_user(
            username="jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))

        response = self.client.get(f"/accounts/setup/{uidb64}/invalid-token/")

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "This password setup link is invalid")

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_password_setup_email_contains_secure_link(self):
        from apps.accounts.utils import send_password_setup_email

        user = User.objects.create_user(
            username="jad.alasmar",
            email="jad.alasmar@bimpos.com",
            password=None,
        )
        request = RequestFactory().get("/")

        sent = send_password_setup_email(user, request)

        self.assertTrue(sent)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ["jad.alasmar@bimpos.com"])
        self.assertIn("/accounts/setup/", mail.outbox[0].body)

    def test_user_admin_generates_manual_setup_link_without_sending_email(self):
        from apps.accounts.admin import BimUserAdmin

        user = User.objects.create_user(
            username="pending-manual.user",
            email="manual.user@bimpos.com",
            password="OldPass123!",
        )
        request = RequestFactory().get("/admin/auth/user/")
        request.session = {}
        request._messages = FallbackStorage(request)
        user_admin = BimUserAdmin(User, admin.site)

        with patch(
            "apps.accounts.utils.send_mail",
            side_effect=AssertionError("email should not be sent"),
        ):
            user_admin.send_password_setup_links(
                request,
                User.objects.filter(pk=user.pk),
            )

        user.refresh_from_db()
        admin_messages = [str(message) for message in list(request._messages)]

        self.assertFalse(user.has_usable_password())
        self.assertTrue(user.is_active)
        self.assertTrue(
            any("/accounts/setup/" in message for message in admin_messages)
        )
        self.assertTrue(
            any("Manual setup link" in message for message in admin_messages)
        )

    def test_logout_requires_post(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        self.client.force_login(user)

        get_response = self.client.get("/accounts/logout/")
        post_response = self.client.post("/accounts/logout/")

        self.assertEqual(get_response.status_code, 405)
        self.assertEqual(post_response.status_code, 302)
        self.assertEqual(post_response.url, "/accounts/login/")

    def test_module_launcher_requires_login(self):
        response = self.client.get("/")

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.url, "/accounts/login/?next=/")

    def test_app_routes_require_login(self):
        protected_routes = (
            "/",
            "/api/command-center/",
            "/operations/",
            "/operations/receiving/",
            "/operations/receiving/new/",
            "/operations/receiving/1/",
            "/operations/deliveries/",
            "/operations/deliveries/new/",
            "/operations/deliveries/1/",
            "/operations/reservations/",
            "/operations/reservations/new/",
            "/operations/reservations/1/",
            "/inventory/",
            "/inventory/products/new/",
            "/inventory/stock-units/new/",
            "/suppliers/",
            "/clients/",
            "/assets/",
            "/knowledge-base/",
        )

        for route in protected_routes:
            with self.subTest(route=route):
                response = self.client.get(route)

                self.assertEqual(response.status_code, 302)
                self.assertEqual(response.url, f"/accounts/login/?next={route}")

    def test_command_center_data_api_returns_refreshable_dashboard_payload(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        supplier = Supplier.objects.create(name="Gulf Networks LLC")
        unit = ProductUnit.objects.create(
            product=product,
            serial_number="AUTO-REFRESH-UNIT",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=supplier,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/api/command-center/")
        data = response.json()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(data["currentPath"], "/")
        self.assertEqual(data["api"]["commandCenter"], "/api/command-center/")
        self.assertEqual(data["pollIntervalMs"], 60000)
        self.assertNotIn(unit.serial_number, str(data["recentActivity"]))

    def test_command_center_shows_inventory_module_by_permission(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertContains(response, 'id="bim-nexus-root"')
        self.assertContains(response, "bim-nexus-initial-data")
        self.assertEqual(response.context["initial_data"]["user"]["username"], "viewer")
        inventory_module = next(
            module
            for module in response.context["initial_data"]["modules"]
            if module["name"] == "Inventory"
        )
        self.assertTrue(inventory_module["enabled"])
        self.assertEqual(inventory_module["href"], "/inventory/")

    def test_command_center_system_overview_excludes_sites_and_has_icons(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        User.objects.create_user(username="inactive", password="test-pass", is_active=False)
        self.client.force_login(user)

        response = self.client.get("/")

        overview = response.context["initial_data"]["overview"]
        overview_labels = [item["label"] for item in overview]

        self.assertEqual(
            overview_labels,
            [
                "Suppliers",
                "Clients",
                "Receiving Records",
                "Delivery Records",
            ],
        )
        self.assertTrue(all(item.get("icon") for item in overview))
        overview_by_label = {item["label"]: item for item in overview}
        self.assertEqual(overview_by_label["Suppliers"]["href"], "/suppliers/")
        self.assertEqual(overview_by_label["Receiving Records"]["tone"], "teal")
        self.assertEqual(overview_by_label["Receiving Records"]["href"], "/operations/receiving/")
        self.assertEqual(overview_by_label["Delivery Records"]["tone"], "indigo")
        self.assertEqual(overview_by_label["Delivery Records"]["href"], "/operations/deliveries/")
        self.assertEqual(overview_by_label["Clients"]["href"], "/clients/")
        self.assertTrue(overview_by_label["Clients"]["enabled"])
        self.assertNotIn("Total Assets", overview_labels)
        self.assertNotIn("Knowledge Docs", overview_labels)
        self.assertNotIn("Sites", overview_labels)
        self.assertNotIn("Sold Units", overview_labels)
        self.assertNotIn("Product Categories", overview_labels)

    def test_command_center_kpis_are_clickable_navigation_shortcuts(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")
        initial_data = response.context["initial_data"]
        kpis_by_label = {
            item["label"]: item
            for item in initial_data["kpis"]
        }

        self.assertEqual(kpis_by_label["Total Products"]["href"], "/inventory/")
        self.assertEqual(kpis_by_label["Out of Stock Products"]["href"], "/inventory/?stock=out")
        self.assertEqual(kpis_by_label["Low Stock Alerts"]["href"], "/inventory/?stock=low")
        self.assertNotIn("Total Stock", kpis_by_label)
        self.assertNotIn("Available Stock", kpis_by_label)
        self.assertNotIn("Reserved Stock", kpis_by_label)

        # Reserved/Issued/Repair are chart rows, not KPI cards -- each bar
        # carries the same filtered-inventory link the old per-status KPI
        # cards used.
        bars_by_status = {
            bar["status"]: bar for bar in initial_data["stockStatusChart"]["bars"]
        }
        self.assertEqual(bars_by_status["reserved"]["href"], "/inventory/?status=reserved")
        self.assertEqual(bars_by_status["issued"]["href"], "/inventory/?status=issued")
        self.assertEqual(bars_by_status["repair"]["href"], "/inventory/?status=repair")

    def test_command_center_pending_modules_and_actions_are_disabled(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")

        pending_modules = [
            module
            for module in response.context["initial_data"]["modules"]
            if module["name"] in {"Assets", "Knowledge Base", "Reports"}
        ]

        self.assertTrue(pending_modules)
        self.assertTrue(all(module["enabled"] is False for module in pending_modules))
        self.assertTrue(all(module["href"] is None for module in pending_modules))
        self.assertTrue(all(module["count"] is None for module in pending_modules))

    def test_operations_module_and_page_are_available_for_stock_workflows(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="add_productunit"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        command_response = self.client.get("/")
        operations_module = next(
            module
            for module in command_response.context["initial_data"]["modules"]
            if module["name"] == "Operations"
        )
        operations_nav = next(
            item
            for item in command_response.context["initial_data"]["navigation"]["primary"]
            if item["name"] == "Operations"
        )
        operations_response = self.client.get("/operations/")

        self.assertTrue(operations_module["enabled"])
        self.assertEqual(operations_module["href"], "/operations/")
        self.assertEqual(operations_module["count"], 7)
        self.assertTrue(operations_nav["enabled"])
        self.assertEqual(operations_nav["href"], "/operations/")
        self.assertEqual(operations_response.status_code, 200)
        self.assertTemplateUsed(operations_response, "bim/react_app.html")
        self.assertEqual(
            operations_response.context["initial_data"]["currentPath"],
            "/operations/",
        )

    def test_command_center_initial_data_does_not_include_demo_values(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")

        initial_data = str(response.context["initial_data"])
        for demo_value in (
            "+34 this week",
            "-12 since yesterday",
            "+4 since yesterday",
            "PO-2024",
            "DLV-2024",
            "Ahmad Al-Rashidi",
            "Sara Hassan",
            "Office A",
            "Gulf Networks",
        ):
            self.assertNotIn(demo_value, initial_data)

    def test_command_center_ignores_sold_units_without_delivery_records(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        unit = ProductUnit.objects.create(
            product=product,
            serial_number="DELIVERED-ACTIVITY",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        initial_data = response.context["initial_data"]

        self.assertEqual(initial_data["recentActivity"], [])
        self.assertNotIn(unit.serial_number, str(initial_data["recentActivity"]))
        self.assertNotIn("DLV-", str(initial_data["recentActivity"]))

    def test_command_center_ignores_product_unit_only_receiving_history(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        supplier = Supplier.objects.create(name="Gulf Networks LLC")
        unit = ProductUnit.objects.create(
            product=product,
            serial_number="RECEIVING-ACTIVITY",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=supplier,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        initial_data = response.context["initial_data"]
        overview_by_label = {
            item["label"]: item for item in initial_data["overview"]
        }

        self.assertEqual(overview_by_label["Receiving Records"]["value"], "0")
        self.assertNotIn(unit.serial_number, str(initial_data["recentActivity"]))
        self.assertNotIn("LEGACY-", str(initial_data["recentActivity"]))
        self.assertNotIn("RCV-", str(initial_data["recentActivity"]))

    def test_command_center_recent_activity_merges_and_sorts_all_workflow_types(self):
        from datetime import timedelta
        from .models import RemovalRecord

        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        today = timezone.localdate()

        removal = RemovalRecord.objects.create(
            reason=RemovalRecord.REASON_LOST,
            removal_date=today,
        )
        client_return = ClientReturnRecord.objects.create(
            customer_name="Acme Co",
            resolution=ClientReturnRecord.RESOLUTION_AVAILABLE,
            return_date=today - timedelta(days=1),
        )
        repair = RepairRecord.objects.create(
            repair_reason="Screen crack",
            repair_date=today - timedelta(days=2),
        )
        issue = IssueRecord.objects.create(
            issued_to="Field Tech",
            issue_date=today - timedelta(days=3),
        )
        reservation = ReservationRecord.objects.create(
            reserved_for="Front Desk",
            reserved_at=timezone.now() - timedelta(days=4),
        )
        delivery = DeliveryRecord.objects.create(
            customer_name="Acme Co",
            delivery_date=today - timedelta(days=5),
        )
        receiving = ReceivingRecord.objects.create(
            received_date=today - timedelta(days=6),
        )
        self.client.force_login(user)

        response = self.client.get("/")
        activity = response.context["initial_data"]["recentActivity"]

        self.assertEqual(len(activity), 7)
        self.assertEqual(
            [item["reference"] for item in activity],
            [
                removal.removal_number,
                client_return.return_number,
                repair.repair_number,
                issue.issue_number,
                reservation.reservation_number,
                delivery.delivery_number,
                receiving.receiving_number,
            ],
        )
        self.assertEqual(
            [item["type"] for item in activity],
            [
                "Removal",
                "Client Return",
                "Repair",
                "Assignment",
                "Reservation",
                "Delivery",
                "Receiving",
            ],
        )
        self.assertEqual(
            [item["status_class"] for item in activity],
            ["removed", "released", "repair", "issued", "reserved", "delivered", "received"],
        )

    def test_command_center_recent_activity_respects_per_type_permission(self):
        from .models import RemovalRecord

        user = User.objects.create_user(username="limited-viewer", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_removalrecord"),
        )
        ReceivingRecord.objects.create()
        DeliveryRecord.objects.create(customer_name="Acme Co")
        removal = RemovalRecord.objects.create(reason=RemovalRecord.REASON_STOLEN)
        self.client.force_login(user)

        response = self.client.get("/")
        activity = response.context["initial_data"]["recentActivity"]

        self.assertEqual(len(activity), 1)
        self.assertEqual(activity[0]["type"], "Removal")
        self.assertEqual(activity[0]["reference"], removal.removal_number)

    def test_recent_activity_api_paginates_older_rows(self):
        from datetime import timedelta

        from .models import RemovalRecord

        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_removalrecord"))
        today = timezone.localdate()
        removals = [
            RemovalRecord.objects.create(
                reason=RemovalRecord.REASON_OTHER,
                removal_date=today - timedelta(days=index),
            )
            for index in range(10)
        ]
        self.client.force_login(user)

        first_page = self.client.get("/api/stock/recent-activity/", {"limit": 8})
        second_page = self.client.get(
            "/api/stock/recent-activity/", {"limit": 8, "offset": 8}
        )

        self.assertEqual(first_page.status_code, 200)
        first_data = first_page.json()
        self.assertEqual(len(first_data["results"]), 8)
        self.assertTrue(first_data["hasMore"])
        self.assertEqual(
            [item["reference"] for item in first_data["results"]],
            [removal.removal_number for removal in removals[:8]],
        )

        second_data = second_page.json()
        self.assertEqual(len(second_data["results"]), 2)
        self.assertFalse(second_data["hasMore"])
        self.assertEqual(
            [item["reference"] for item in second_data["results"]],
            [removal.removal_number for removal in removals[8:]],
        )

    def test_recent_activity_api_respects_per_type_permission(self):
        from .models import RemovalRecord

        user = User.objects.create_user(username="limited-viewer", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(Permission.objects.get(codename="view_removalrecord"))
        DeliveryRecord.objects.create(customer_name="Acme Co")
        removal = RemovalRecord.objects.create(reason=RemovalRecord.REASON_STOLEN)
        self.client.force_login(user)

        response = self.client.get("/api/stock/recent-activity/")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data["results"]), 1)
        self.assertEqual(data["results"][0]["type"], "Removal")
        self.assertEqual(data["results"][0]["reference"], removal.removal_number)
        self.assertFalse(data["hasMore"])

    def test_command_center_recent_activity_uses_receiving_records(self):
        from .services import create_receiving_record

        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        supplier = Supplier.objects.create(name="Gulf Networks LLC")
        receiving = create_receiving_record(
            supplier=supplier,
            items=[
                {
                    "product": product,
                    "quantity": 2,
                    "serial_numbers": ["REC-ACT-1", "REC-ACT-2"],
                }
            ],
        )
        self.client.force_login(user)

        response = self.client.get("/")
        activity = response.context["initial_data"]["recentActivity"][0]
        overview_by_label = {
            item["label"]: item for item in response.context["initial_data"]["overview"]
        }

        self.assertEqual(activity["type"], "Receiving")
        self.assertEqual(activity["reference"], receiving.receiving_number)
        self.assertEqual(activity["related"], "2 stock units")
        self.assertEqual(activity["href"], f"/operations/receiving/{receiving.pk}/")
        self.assertEqual(overview_by_label["Receiving Records"]["value"], "1")

    def test_manual_add_unit_is_not_counted_as_receiving_record(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        manual_unit = ProductUnit.objects.create(
            product=product,
            serial_number="MANUAL-UNIT",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=None,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        initial_data = response.context["initial_data"]
        overview_by_label = {
            item["label"]: item for item in initial_data["overview"]
        }

        self.assertEqual(overview_by_label["Receiving Records"]["value"], "0")
        self.assertNotIn(manual_unit.serial_number, str(initial_data["recentActivity"]))
        self.assertNotIn("RCV-", str(initial_data["recentActivity"]))

    def test_command_center_quick_actions_are_current_workflows_only(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="add_product"),
            Permission.objects.get(codename="add_productunit"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_deliveryrecord"),
            Permission.objects.get(codename="add_reservationrecord"),
            Permission.objects.get(codename="add_issuerecord"),
            Permission.objects.get(codename="add_repairrecord"),
            Permission.objects.get(codename="add_clientreturnrecord"),
            Permission.objects.get(codename="change_productunit"),
            Permission.objects.get(codename="view_product"),
        )
        self.client.force_login(user)

        response = self.client.get("/")
        actions = response.context["initial_data"]["quickActions"]
        actions_by_label = {action["label"]: action for action in actions}

        self.assertEqual(
            set(actions_by_label),
            {
                "Add Product",
                "Product Groups",
                "Create Delivery",
                "Create Reservation",
                "Create Assignment",
                "Create Repair",
                "Remove Unit",
                "Create Client Return",
                "New Client Request",
                "Add Client Upgrade",
                "Add Updater",
                "Receive Stock",
                "Add Unit",
                "Add Supplier",
                "Add Client",
            },
        )
        self.assertEqual(actions_by_label["Add Product"]["href"], "/inventory/products/new/")
        self.assertEqual(actions_by_label["Create Delivery"]["href"], "/operations/deliveries/new/")
        self.assertEqual(actions_by_label["Create Reservation"]["href"], "/operations/reservations/new/")
        self.assertEqual(actions_by_label["Create Assignment"]["href"], "/operations/issues/new/")
        self.assertEqual(actions_by_label["Create Repair"]["href"], "/operations/repairs/new/")
        self.assertEqual(actions_by_label["Create Client Return"]["href"], "/operations/client-returns/new/")
        self.assertEqual(actions_by_label["Receive Stock"]["href"], "/operations/receiving/new/")
        self.assertEqual(actions_by_label["Add Unit"]["href"], "/inventory/stock-units/new/")
        self.assertTrue(actions_by_label["Add Product"]["enabled"])
        self.assertTrue(actions_by_label["Create Delivery"]["enabled"])
        self.assertTrue(actions_by_label["Create Reservation"]["enabled"])
        self.assertTrue(actions_by_label["Create Assignment"]["enabled"])
        self.assertTrue(actions_by_label["Create Repair"]["enabled"])
        self.assertTrue(actions_by_label["Create Client Return"]["enabled"])
        self.assertTrue(actions_by_label["Receive Stock"]["enabled"])
        self.assertTrue(actions_by_label["Add Unit"]["enabled"])
        self.assertEqual(actions_by_label["Create Delivery"]["icon"], "delivery")
        self.assertEqual(actions_by_label["Create Delivery"]["tone"], "indigo")
        self.assertEqual(actions_by_label["Create Assignment"]["icon"], "user-check")
        self.assertEqual(actions_by_label["Create Assignment"]["tone"], "cyan")
        self.assertEqual(actions_by_label["Create Repair"]["icon"], "wrench")
        self.assertEqual(actions_by_label["Create Repair"]["tone"], "pink")
        self.assertEqual(actions_by_label["Create Client Return"]["icon"], "reset")
        self.assertEqual(actions_by_label["Create Client Return"]["tone"], "yellow")
        self.assertFalse(actions_by_label["Add Supplier"]["enabled"])
        self.assertIsNone(actions_by_label["Add Supplier"]["href"])
        self.assertFalse(actions_by_label["Add Client"]["enabled"])
        self.assertIsNone(actions_by_label["Add Client"]["href"])
        self.assertFalse(actions_by_label["Remove Unit"]["enabled"])
        self.assertIsNone(actions_by_label["Remove Unit"]["href"])

    def test_command_center_create_delivery_requires_add_delivery_permission(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="change_productunit"))
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/")
        actions_by_label = {
            action["label"]: action
            for action in response.context["initial_data"]["quickActions"]
        }

        self.assertFalse(actions_by_label["Create Delivery"]["enabled"])
        self.assertIsNone(actions_by_label["Create Delivery"]["href"])

    def test_command_center_stock_alert_kpis_use_inventory_counts(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        out_product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
            reorder_stock_level=2,
        )
        low_model = ProductModel.objects.create(brand=brand, modelname="L200")
        low_product = Product.objects.create(
            descript="Canon laser printer L200",
            category=category,
            model=low_model,
            reorder_stock_level=3,
        )
        ProductUnit.objects.create(
            product=low_product,
            serial_number="LOW-STOCK-1",
            status=ProductUnit.STATUS_AVAILABLE,
        )
        ProductUnit.objects.create(
            product=low_product,
            serial_number="LOW-STOCK-2",
            status=ProductUnit.STATUS_AVAILABLE,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        out_of_stock_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Out of Stock Products"
        )
        low_stock_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Low Stock Alerts"
        )

        self.assertEqual(out_of_stock_kpi["value"], "1")
        self.assertEqual(out_of_stock_kpi["tone"], "danger")
        self.assertEqual(out_of_stock_kpi["detail"], "Reorder needed")
        self.assertEqual(low_stock_kpi["value"], "1")
        self.assertEqual(low_stock_kpi["tone"], "warning")
        self.assertEqual(low_stock_kpi["detail"], "Review items")
        self.assertLess(
            response.context["initial_data"]["kpis"].index(low_stock_kpi),
            response.context["initial_data"]["kpis"].index(out_of_stock_kpi),
        )
        low_stock_alert = response.context["initial_data"]["lowStockAlerts"][0]
        self.assertEqual(low_stock_alert["productName"], "Canon laser printer L200")
        self.assertEqual(low_stock_alert["category"], "Laser")
        self.assertEqual(low_stock_alert["availableQuantity"], 2)
        self.assertEqual(low_stock_alert["reorderThreshold"], 3)
        self.assertEqual(
            low_stock_alert["href"],
            f"/inventory/products/{low_product.pk}/",
        )
        self.assertEqual(low_stock_alert["status"], "Low Stock")
        self.assertEqual(low_stock_alert["status_class"], "low_stock")

    def test_command_center_pending_actions_kpi_sums_active_operations_records(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        ReservationRecord.objects.create(reserved_for="Service desk")
        IssueRecord.objects.create(
            issued_to="Technician Team",
            expected_return_date=timezone.localdate() + timedelta(days=3),
        )
        # Assigned for good (no return date): not pending work.
        IssueRecord.objects.create(issued_to="Permanent Holder")
        RepairRecord.objects.create(
            repair_reason="Printer head failure",
            vendor=Supplier.objects.create(name="Pending Actions Vendor"),
        )
        RepairRecord.objects.create(
            repair_reason="Already resolved unit",
            status=RepairRecord.STATUS_RESOLVED,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        pending_actions_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(pending_actions_kpi["value"], "3")
        self.assertEqual(pending_actions_kpi["tone"], "blue")
        self.assertEqual(
            pending_actions_kpi["detail"],
            "1 reservation, 1 temporary assignment, 1 repair",
        )

    def test_command_center_pending_actions_card_links_to_pending_page(self):
        user = User.objects.create_superuser(
            username="pending-admin", email="pending-admin@example.com", password="test-pass"
        )
        self.client.force_login(user)

        response = self.client.get("/")
        pending_actions_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(pending_actions_kpi["href"], "/operations/pending/")
        self.assertEqual(self.client.get("/operations/pending/").status_code, 200)

    def test_command_center_pending_actions_flags_overdue_and_vendorless_repairs(self):
        user = User.objects.create_user(username="viewer-flags", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        IssueRecord.objects.create(
            issued_to="Technician Team",
            expected_return_date=timezone.localdate() - timedelta(days=2),
        )
        IssueRecord.objects.create(
            issued_to="Not due yet",
            expected_return_date=timezone.localdate() + timedelta(days=2),
        )
        IssueRecord.objects.create(issued_to="Permanent Holder")
        RepairRecord.objects.create(repair_reason="No vendor yet")
        RepairRecord.objects.create(
            repair_reason="Resolved without vendor",
            status=RepairRecord.STATUS_RESOLVED,
        )
        self.client.force_login(user)

        response = self.client.get("/")
        pending_actions_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(pending_actions_kpi["value"], "3")
        self.assertEqual(pending_actions_kpi["tone"], "warning")
        self.assertEqual(
            pending_actions_kpi["detail"],
            "2 temporary assignments (1 overdue), 1 repair (1 without supplier)",
        )

    def test_command_center_pending_actions_kpi_is_neutral_when_empty(self):
        user = User.objects.create_user(username="viewer-empty", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")
        pending_actions_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(pending_actions_kpi["value"], "0")
        self.assertEqual(pending_actions_kpi["tone"], "blue")
        self.assertEqual(pending_actions_kpi["detail"], "Nothing awaiting action")

    def test_command_center_quick_add_includes_disabled_supplier_action(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="add_product"),
            Permission.objects.get(codename="add_productunit"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_deliveryrecord"),
            Permission.objects.get(codename="add_reservationrecord"),
            Permission.objects.get(codename="add_issuerecord"),
            Permission.objects.get(codename="add_repairrecord"),
            Permission.objects.get(codename="add_clientreturnrecord"),
            Permission.objects.get(codename="change_productunit"),
            Permission.objects.get(codename="view_product"),
        )
        self.client.force_login(user)

        response = self.client.get("/")
        actions = response.context["initial_data"]["quickActions"]
        actions_by_label = {action["label"]: action for action in actions}

        self.assertEqual(
            set(actions_by_label),
            {
                "Add Product",
                "Product Groups",
                "Create Delivery",
                "Create Reservation",
                "Create Assignment",
                "Create Repair",
                "Remove Unit",
                "Create Client Return",
                "New Client Request",
                "Add Client Upgrade",
                "Add Updater",
                "Receive Stock",
                "Add Unit",
                "Add Supplier",
                "Add Client",
            },
        )
        self.assertFalse(actions_by_label["Add Supplier"]["enabled"])
        self.assertIsNone(actions_by_label["Add Supplier"]["href"])
        self.assertEqual(actions_by_label["Add Supplier"]["description"], "Create supplier master data")
        self.assertFalse(actions_by_label["Add Client"]["enabled"])
        self.assertIsNone(actions_by_label["Add Client"]["href"])
        self.assertEqual(actions_by_label["Add Client"]["description"], "Create client master data")

    def test_command_center_uses_final_sidebar_labels_and_theme(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/")
        secondary_nav = response.context["initial_data"]["navigation"]["secondary"]

        self.assertEqual(secondary_nav, [])
        self.assertFalse(response.context["initial_data"]["user"]["canAccessAdmin"])
        self.assertEqual(
            response.context["initial_data"]["theme"]["storageKey"],
            "bim-nexus-theme",
        )
        self.assertEqual(response.context["initial_data"]["theme"]["default"], "dark")

    def test_command_center_shows_administration_for_admin_users(self):
        user = User.objects.create_superuser(
            username="admin",
            email="admin@bimpos.com",
            password="test-pass",
        )
        self.client.force_login(user)

        response = self.client.get("/")
        secondary_nav = response.context["initial_data"]["navigation"]["secondary"]

        self.assertTrue(response.context["initial_data"]["user"]["canAccessAdmin"])
        self.assertEqual(len(secondary_nav), 1)
        self.assertEqual(secondary_nav[0]["name"], "Administration")
        self.assertTrue(secondary_nav[0]["enabled"])
        self.assertEqual(secondary_nav[0]["href"], "/admin/")
        self.assertEqual(secondary_nav[0]["detail"], "Django admin")

    def test_command_center_low_stock_kpi_detail_is_constant_regardless_of_count(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")

        for index in range(2):
            model = ProductModel.objects.create(brand=brand, modelname=f"L{index}")
            product = Product.objects.create(
                descript=f"Canon laser printer {index}",
                category=category,
                model=model,
                reorder_stock_level=3,
            )
            ProductUnit.objects.create(
                product=product,
                serial_number=f"LOW-STOCK-PLURAL-{index}",
                status=ProductUnit.STATUS_AVAILABLE,
            )
            ProductUnit.objects.create(
                product=product,
                serial_number=f"LOW-STOCK-PLURAL-B-{index}",
                status=ProductUnit.STATUS_AVAILABLE,
            )

        self.client.force_login(user)

        response = self.client.get("/")
        low_stock_kpi = next(
            item
            for item in response.context["initial_data"]["kpis"]
            if item["label"] == "Low Stock Alerts"
        )

        self.assertEqual(low_stock_kpi["value"], "2")
        self.assertEqual(low_stock_kpi["detail"], "Review items")

    def test_inventory_react_page_uses_inventory_navigation(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        self.client.force_login(user)

        response = self.client.get("/inventory/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(response.context["initial_data"]["currentPath"], "/inventory/")
        inventory_nav = next(
            item
            for item in response.context["initial_data"]["navigation"]["primary"]
            if item["name"] == "Inventory"
        )
        self.assertTrue(inventory_nav["active"])
        self.assertEqual(
            response.context["initial_data"]["api"]["products"],
            "/api/stock/products/",
        )

    def test_add_product_react_page_uses_add_product_route(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="add_product"),
        )
        self.client.force_login(user)

        response = self.client.get("/inventory/products/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/inventory/products/new/",
        )
        add_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Add Product"
        )
        self.assertEqual(add_action["href"], "/inventory/products/new/")

    def test_product_detail_react_page_uses_product_detail_route(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_product"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )
        self.client.force_login(user)

        response = self.client.get(f"/inventory/products/{product.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            f"/inventory/products/{product.pk}/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["productDetail"].format(
                id=product.pk,
            ),
            f"/api/stock/products/{product.pk}/",
        )

    def test_add_stock_unit_react_page_uses_stock_unit_route(self):
        user = User.objects.create_user(username="operator", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_supplier"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/inventory/stock-units/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/inventory/stock-units/new/",
        )
        add_stock_unit_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Add Unit"
        )
        self.assertEqual(add_stock_unit_action["href"], "/inventory/stock-units/new/")

    def test_receive_stock_react_page_uses_receiving_route(self):
        user = User.objects.create_user(username="receiver", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_supplier"),
            Permission.objects.get(codename="add_receivingrecord"),
            Permission.objects.get(codename="add_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/operations/receiving/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/receiving/new/",
        )
        receive_stock_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Receive Stock"
        )
        self.assertEqual(receive_stock_action["href"], "/operations/receiving/new/")

        old_response = self.client.get("/inventory/receiving/new/")
        self.assertEqual(old_response.status_code, 404)

    def test_receiving_records_react_page_exposes_receiving_api(self):
        user = User.objects.create_user(username="receiver", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_receivingrecord"))
        self.client.force_login(user)

        response = self.client.get("/operations/receiving/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/receiving/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["receivingRecords"],
            "/api/stock/receiving-records/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["receivingRecordDetail"].format(id=42),
            "/api/stock/receiving-records/42/",
        )

    def test_create_delivery_react_page_uses_delivery_route(self):
        user = User.objects.create_user(username="support", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="view_product"),
            Permission.objects.get(codename="view_productunit"),
            Permission.objects.get(codename="add_deliveryrecord"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/operations/deliveries/new/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(
            response.context["initial_data"]["currentPath"],
            "/operations/deliveries/new/",
        )
        delivery_action = next(
            action
            for action in response.context["initial_data"]["quickActions"]
            if action["label"] == "Create Delivery"
        )
        self.assertEqual(delivery_action["href"], "/operations/deliveries/new/")

        old_response = self.client.get("/inventory/deliveries/new/")
        self.assertEqual(old_response.status_code, 404)

    def test_delivery_records_shell_exposes_delivery_detail_api(self):
        user = User.objects.create_user(username="dispatcher", password="test-pass")
        user.user_permissions.add(Permission.objects.get(codename="view_deliveryrecord"))
        self.client.force_login(user)

        response = self.client.get("/operations/deliveries/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.context["initial_data"]["api"]["deliveries"],
            "/api/stock/deliveries/",
        )
        self.assertEqual(
            response.context["initial_data"]["api"]["deliveryDetail"].format(id=42),
            "/api/stock/deliveries/42/",
        )

    def test_settings_react_page_provides_theme_settings(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        self.client.force_login(user)

        response = self.client.get("/settings/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        self.assertEqual(response.context["initial_data"]["currentPath"], "/settings/")
        self.assertEqual(response.context["initial_data"]["navigation"]["secondary"], [])
        self.assertEqual(response.context["initial_data"]["theme"]["storageKey"], "bim-nexus-theme")
        self.assertEqual(response.context["initial_data"]["theme"]["default"], "dark")

    def test_command_center_disables_inventory_without_permission(self):
        user = User.objects.create_user(username="viewer", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        inventory_module = next(
            module
            for module in response.context["initial_data"]["modules"]
            if module["name"] == "Inventory"
        )
        self.assertFalse(inventory_module["enabled"])
        self.assertIsNone(inventory_module["href"])

    def test_bimpos_groups_are_prepared(self):
        for group_name in ("Administrator", "IT Support", "Viewer"):
            self.assertTrue(Group.objects.filter(name=group_name).exists())
        self.assertFalse(Group.objects.filter(name="Operations Manager").exists())

    def test_bimpos_groups_have_expected_permission_levels(self):
        administrator_group = Group.objects.get(name="Administrator")
        it_support_group = Group.objects.get(name="IT Support")
        viewer_group = Group.objects.get(name="Viewer")

        administrator_permissions = set(
            administrator_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )
        it_support_permissions = set(
            it_support_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )
        viewer_permissions = set(
            viewer_group.permissions.filter(content_type__app_label="bim_stock")
            .values_list("codename", flat=True)
        )

        self.assertTrue(administrator_permissions)
        self.assertIn("add_product", it_support_permissions)
        self.assertIn("change_product", it_support_permissions)
        self.assertIn("add_productunit", it_support_permissions)
        self.assertIn("change_productunit", it_support_permissions)
        self.assertIn("add_receivingrecord", it_support_permissions)
        self.assertIn("add_deliveryrecord", it_support_permissions)
        self.assertIn("add_reservationrecord", it_support_permissions)
        self.assertIn("add_issuerecord", it_support_permissions)
        self.assertIn("add_repairrecord", it_support_permissions)
        self.assertIn("add_clientreturnrecord", it_support_permissions)
        self.assertIn("add_supplier", it_support_permissions)
        self.assertIn("add_client", it_support_permissions)
        self.assertTrue(all(not code.startswith("delete_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("add_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("change_") for code in it_support_permissions))
        self.assertTrue(any(code.startswith("view_") for code in it_support_permissions))
        self.assertTrue(viewer_permissions)
        self.assertTrue(all(code.startswith("view_") for code in viewer_permissions))

    def test_initial_data_exposes_stock_action_permissions(self):
        user = User.objects.create_user(username="support", password="test-pass")
        user.user_permissions.add(
            Permission.objects.get(codename="change_receivingrecord"),
            Permission.objects.get(codename="change_deliveryrecord"),
            Permission.objects.get(codename="change_productunit"),
        )
        self.client.force_login(user)

        response = self.client.get("/")

        permissions = response.context["initial_data"]["permissions"]
        self.assertTrue(permissions["canEditReceiving"])
        self.assertTrue(permissions["canCancelReceiving"])
        self.assertTrue(permissions["canEditDelivery"])
        self.assertTrue(permissions["canCancelDelivery"])
        self.assertFalse(permissions["canCreateProduct"])

    def test_viewer_cannot_open_write_pages(self):
        user = User.objects.create_user(username="strict-viewer", password="test-pass")
        user.groups.add(Group.objects.get(name="Viewer"))
        self.client.force_login(user)

        write_routes = (
            "/inventory/products/new/",
            "/inventory/stock-units/new/",
            "/operations/receiving/new/",
            "/operations/deliveries/new/",
            "/operations/reservations/new/",
            "/operations/issues/new/",
            "/operations/repairs/new/",
            "/operations/removals/new/",
            "/operations/client-returns/new/",
            "/suppliers/new/",
            "/clients/new/",
        )

        for route in write_routes:
            with self.subTest(route=route):
                self.assertEqual(self.client.get(route).status_code, 403)

    def test_frontend_hides_viewer_write_controls(self):
        routes_source = REACT_APP_SOURCE.read_text(encoding="utf-8")

        self.assertIn('disabled={!canSave}', routes_source)
        self.assertIn(
            "workflows.filter((workflow) => workflow.enabled || !workflow.href)",
            routes_source,
        )
        for permission in (
            "canReceiveStock",
            "canCreateReservation",
            "canCreateIssue",
            "canCreateRepair",
            "canCreateRemoval",
            "canCreateClientReturn",
            "canCreateDelivery",
        ):
            with self.subTest(permission=permission):
                self.assertIn(
                    f"Boolean(data.permissions?.{permission})",
                    routes_source,
                )


# Tests ProductUnit model fields that support pricing.
class ProductUnitModelTests(SimpleTestCase):
    def test_product_unit_tracks_client_selling_price(self):
        field = ProductUnit._meta.get_field("selling_price")

        self.assertIsInstance(field, models.DecimalField)
        self.assertEqual(field.max_digits, 10)
        self.assertEqual(field.decimal_places, 2)
        self.assertEqual(field.default, 0)


# Tests status/date consistency on direct ProductUnit saves.
class ProductUnitStatusBehaviorTests(TestCase):
    def setUp(self):
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=category,
            model=model,
        )

    def test_product_unit_status_choices_match_office_ready_set(self):
        self.assertEqual(
            [choice[0] for choice in ProductUnit.STATUS_CHOICES],
            [
                ProductUnit.STATUS_AVAILABLE,
                ProductUnit.STATUS_RESERVED,
                ProductUnit.STATUS_ISSUED,
                ProductUnit.STATUS_SOLD,
                ProductUnit.STATUS_REPAIR,
                ProductUnit.STATUS_INACTIVE,
                ProductUnit.STATUS_REMOVED,
            ],
        )

    def test_sold_status_sets_sold_date_on_save(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-SOLD",
            status=ProductUnit.STATUS_SOLD,
        )

        self.assertEqual(unit.sold_date, timezone.localdate())

    def test_available_status_clears_sold_date_on_save(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-AVAILABLE",
            status=ProductUnit.STATUS_SOLD,
            sold_date=timezone.localdate(),
        )

        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.save()
        unit.refresh_from_db()

        self.assertIsNone(unit.sold_date)

    def test_inactive_status_is_available_for_api_ready_stock_state(self):
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="MODEL-INACTIVE",
            status=ProductUnit.STATUS_INACTIVE,
            sold_date=timezone.localdate(),
        )

        self.assertEqual(unit.status, ProductUnit.STATUS_INACTIVE)
        self.assertIsNone(unit.sold_date)

    def test_issued_and_repair_statuses_clear_sold_date_on_save(self):
        for status in (ProductUnit.STATUS_ISSUED, ProductUnit.STATUS_REPAIR):
            with self.subTest(status=status):
                unit = ProductUnit.objects.create(
                    product=self.product,
                    serial_number=f"MODEL-{status.upper()}",
                    status=status,
                    sold_date=timezone.localdate(),
                )

                self.assertEqual(unit.status, status)
                self.assertIsNone(unit.sold_date)


class ReceivingRecordModelTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Laser")
        self.brand = Brand.objects.create(brandname="Canon")
        self.model = ProductModel.objects.create(brand=self.brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=self.category,
            model=self.model,
        )

    def test_receiving_record_generates_year_sequence(self):
        from .models import ReceivingRecord

        first = ReceivingRecord.objects.create()
        second = ReceivingRecord.objects.create()

        self.assertEqual(
            first.receiving_number,
            f"RCV-{timezone.localdate().year}-0001",
        )
        self.assertEqual(
            second.receiving_number,
            f"RCV-{timezone.localdate().year}-0002",
        )

    def test_receiving_item_supports_quantity_without_product_unit(self):
        from .models import ReceivingItem, ReceivingRecord

        receiving = ReceivingRecord.objects.create()
        item = ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            quantity=5,
            cost="12.50",
        )

        self.assertEqual(item.quantity, 5)
        self.assertIsNone(item.product_unit)
        self.assertEqual(receiving.total_quantity, 5)


class ReceivingServiceTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Laser")
        self.brand = Brand.objects.create(brandname="Canon")
        self.model = ProductModel.objects.create(brand=self.brand, modelname="L100")
        self.supplier = Supplier.objects.create(name="Gulf Networks LLC")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=self.category,
            model=self.model,
        )
        self.user = User.objects.create_user(username="receiver", password="test-pass")

    def test_service_creates_manual_receiving_without_supplier_invoice(self):
        from .models import ReceivingRecord
        from .services import create_receiving_record

        receiving = create_receiving_record(
            created_by=self.user,
            received_date=timezone.localdate(),
            items=[
                {
                    "product": self.product,
                    "quantity": 3,
                    "cost": "7.25",
                    "notes": "Opening count",
                }
            ],
        )

        self.assertIsNone(receiving.supplier)
        self.assertEqual(receiving.total_quantity, 3)
        self.assertEqual(receiving.items.get().product, self.product)
        self.assertEqual(ProductUnit.objects.filter(serial_number="").count(), 0)
        self.assertTrue(ReceivingRecord.objects.filter(pk=receiving.pk).exists())

    def test_service_creates_stock_units_for_serialized_supplier_receiving(self):
        from .services import create_receiving_record

        receiving = create_receiving_record(
            supplier=self.supplier,
            created_by=self.user,
            received_date=timezone.localdate(),
            items=[
                {
                    "product": self.product,
                    "quantity": 2,
                    "serial_numbers": ["RCV-SN-1", "RCV-SN-2"],
                    "cost": "88.40",
                    "notes": "Supplier delivery",
                }
            ],
        )

        self.assertEqual(receiving.supplier, self.supplier)
        self.assertEqual(receiving.total_quantity, 2)
        self.assertEqual(receiving.items.count(), 2)
        units = ProductUnit.objects.filter(serial_number__in=["RCV-SN-1", "RCV-SN-2"])
        self.assertEqual(units.count(), 2)
        self.assertTrue(all(unit.supplier == self.supplier for unit in units))
        self.assertTrue(
            all(unit.status == ProductUnit.STATUS_AVAILABLE for unit in units)
        )
        self.assertTrue(
            all(item.product_unit_id for item in receiving.items.order_by("serial_number"))
        )
        movements = StockMovement.objects.filter(receiving_record=receiving).order_by(
            "product_unit__serial_number"
        )
        self.assertEqual(movements.count(), 2)
        self.assertEqual(
            [movement.movement_type for movement in movements],
            [StockMovement.TYPE_RECEIVED, StockMovement.TYPE_RECEIVED],
        )
        self.assertTrue(
            all(movement.to_status == ProductUnit.STATUS_AVAILABLE for movement in movements)
        )
        self.assertTrue(all(movement.performed_by == self.user for movement in movements))

    def test_service_rejects_serial_count_that_does_not_match_quantity(self):
        from django.core.exceptions import ValidationError
        from .services import create_receiving_record

        with self.assertRaises(ValidationError):
            create_receiving_record(
                items=[
                    {
                        "product": self.product,
                        "quantity": 2,
                        "serial_numbers": ["ONLY-ONE"],
                    }
                ],
            )

    def test_service_rejects_existing_serial_numbers(self):
        from django.core.exceptions import ValidationError
        from .services import create_receiving_record

        ProductUnit.objects.create(
            product=self.product,
            serial_number="EXISTING-RCV-SN",
            status=ProductUnit.STATUS_AVAILABLE,
        )

        with self.assertRaises(ValidationError):
            create_receiving_record(
                items=[
                    {
                        "product": self.product,
                        "quantity": 1,
                        "serial_numbers": ["EXISTING-RCV-SN"],
                    }
                ],
            )


class RemovalServiceTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Laser")
        self.brand = Brand.objects.create(brandname="Canon")
        self.model = ProductModel.objects.create(brand=self.brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=self.category,
            model=self.model,
        )
        self.user = User.objects.create_user(username="remover", password="test-pass")

    def test_removal_allows_units_in_any_status_except_sold_or_removed(self):
        from .models import RemovalRecord, StockMovement
        from .services import create_removal_record

        available_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-AVAILABLE",
            status=ProductUnit.STATUS_AVAILABLE,
        )
        reserved_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-RESERVED",
            status=ProductUnit.STATUS_RESERVED,
        )

        removal = create_removal_record(
            unit_ids=[available_unit.pk, reserved_unit.pk],
            reason=RemovalRecord.REASON_DAMAGED,
            notes="Water damage found during audit",
            removed_by=self.user,
        )

        available_unit.refresh_from_db()
        reserved_unit.refresh_from_db()
        self.assertEqual(removal.removal_number[:9], f"RMV-{timezone.localdate().year}-")
        self.assertEqual(removal.total_units, 2)
        self.assertEqual(available_unit.status, ProductUnit.STATUS_REMOVED)
        self.assertEqual(reserved_unit.status, ProductUnit.STATUS_REMOVED)
        for unit in (available_unit, reserved_unit):
            movement = StockMovement.objects.get(
                product_unit=unit,
                movement_type=StockMovement.TYPE_REMOVED,
            )
            self.assertEqual(movement.to_status, ProductUnit.STATUS_REMOVED)
            self.assertEqual(movement.removal_record, removal)
            self.assertEqual(movement.performed_by, self.user)

    def test_removal_rejects_sold_units(self):
        from django.core.exceptions import ValidationError
        from .models import RemovalRecord
        from .services import create_removal_record

        sold_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-SOLD",
            status=ProductUnit.STATUS_SOLD,
        )

        with self.assertRaises(ValidationError):
            create_removal_record(unit_ids=[sold_unit.pk], reason=RemovalRecord.REASON_LOST)

        sold_unit.refresh_from_db()
        self.assertEqual(sold_unit.status, ProductUnit.STATUS_SOLD)

    def test_removal_rejects_already_removed_units(self):
        from django.core.exceptions import ValidationError
        from .models import RemovalRecord
        from .services import create_removal_record

        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-ALREADY",
            status=ProductUnit.STATUS_REMOVED,
        )

        with self.assertRaises(ValidationError):
            create_removal_record(unit_ids=[unit.pk], reason=RemovalRecord.REASON_OTHER)


class InventoryApiTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Laser")
        self.brand = Brand.objects.create(brandname="Canon")
        self.model = ProductModel.objects.create(brand=self.brand, modelname="L100")
        self.supplier = Supplier.objects.create(name="Gulf Networks LLC")
        self.product = Product.objects.create(
            descript="Canon laser printer",
            category=self.category,
            model=self.model,
            barcode="BAR-CANON-L100",
            reorder_stock_level=2,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-AVAILABLE",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=self.supplier,
            cost=50,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-RESERVED",
            status=ProductUnit.STATUS_RESERVED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-INACTIVE",
            status=ProductUnit.STATUS_AVAILABLE,
            isactive=False,
        )

    def _user_with_permissions(self, *codenames):
        user = User.objects.create_user(username="api-user", password="test-pass")
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        return user

    def _sold_unit_with_delivery(
        self, serial_number="API-AVAILABLE", customer_name="Retail Client", with_client=True
    ):
        unit = ProductUnit.objects.get(serial_number=serial_number)
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        client = (
            Client.objects.get_or_create(name=customer_name)[0] if with_client else None
        )
        delivery = DeliveryRecord.objects.create(
            client=client,
            customer_name=customer_name,
            receiver_name="Client Receiver",
            delivery_date=timezone.localdate(),
        )
        delivery_item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Original delivered unit",
        )
        return unit, delivery, delivery_item

    def test_inventory_api_requires_login(self):
        response = self.client.get("/api/stock/products/")

        self.assertIn(response.status_code, (401, 403))

    def test_viewer_write_requests_are_denied_before_validation(self):
        user = User.objects.create_user(username="api-viewer", password="test-pass")
        user.groups.add(Group.objects.get(name="Viewer"))
        self.client.force_login(user)

        collection_endpoints = (
            "/api/stock/products/",
            "/api/stock/product-units/",
            "/api/stock/receiving-records/",
            "/api/stock/deliveries/",
            "/api/stock/reservations/",
            "/api/stock/issues/",
            "/api/stock/repairs/",
            "/api/stock/client-returns/",
            "/api/stock/categories/",
            "/api/stock/brands/",
            "/api/stock/suppliers/",
            "/api/stock/clients/",
        )

        for endpoint in collection_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.post(endpoint, {}, content_type="application/json").status_code,
                    403,
                )

        patch_endpoints = (
            f"/api/stock/products/{self.product.pk}/",
            f"/api/stock/product-units/{ProductUnit.objects.get(serial_number='API-AVAILABLE').pk}/",
            f"/api/stock/suppliers/{self.supplier.pk}/",
        )

        for endpoint in patch_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.patch(endpoint, {}, content_type="application/json").status_code,
                    403,
                )

        action_endpoints = (
            "/api/stock/receiving-records/999/cancel/",
            "/api/stock/deliveries/999/cancel/",
            "/api/stock/reservations/999/release/",
            "/api/stock/reservations/999/cancel/",
            "/api/stock/issues/999/return/",
            "/api/stock/repairs/999/resolve/",
        )

        for endpoint in action_endpoints:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(
                    self.client.post(endpoint, {}, content_type="application/json").status_code,
                    403,
                )

    def test_product_api_lists_active_products_with_counts_and_filters(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.get(
            "/api/stock/products/",
            {"q": "CANON-L100", "category": self.category.pk, "status": "available"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 1)
        product_data = response.json()[0]
        self.assertEqual(product_data["descript"], "Canon laser printer")
        self.assertEqual(product_data["sku"], "LAS-CAN-L100")
        self.assertEqual(product_data["barcode"], "BAR-CANON-L100")
        self.assertEqual(product_data["category_name"], "Laser")
        self.assertEqual(product_data["brand_name"], "Canon")
        self.assertNotIn("default_supplier", product_data)
        self.assertNotIn("default_supplier_name", product_data)
        self.assertEqual(product_data["model_name"], "L100")
        self.assertEqual(product_data["total_units"], 2)
        self.assertEqual(product_data["available_units"], 1)
        self.assertEqual(product_data["reserved_units"], 1)
        self.assertIn("issued_units", product_data)
        self.assertIn("repair_units", product_data)
        self.assertNotIn("returned_units", product_data)
        self.assertEqual(product_data["reorder_stock_level"], 2)
        self.assertTrue(product_data["is_low_stock"])
        self.assertNotIn("is_critical_stock", product_data)
        self.assertEqual(product_data["stock_alert_tone"], "warning")

    def test_product_api_requires_product_permission(self):
        user = User.objects.create_user(username="no-perm", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/products/")

        self.assertEqual(response.status_code, 403)

    def test_product_api_total_units_excludes_sold_units(self):
        # self.product already has one available and one reserved active unit
        # (plus one isactive=False unit that never counts). Selling the
        # available unit must drop it out of Total Stock entirely rather than
        # still being counted -- Total Stock = available + reserved + issued + repair.
        user = self._user_with_permissions("view_product")
        sold_unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        sold_unit.status = ProductUnit.STATUS_SOLD
        sold_unit.sold_date = timezone.localdate()
        sold_unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/products/")
        detail_response = self.client.get(f"/api/stock/products/{self.product.pk}/")

        self.assertEqual(list_response.status_code, 200, list_response.content)
        self.assertEqual(detail_response.status_code, 200, detail_response.content)
        list_data = list_response.json()[0]
        detail_data = detail_response.json()

        for payload in (list_data, detail_data):
            self.assertEqual(payload["sold_units"], 1)
            self.assertEqual(payload["reserved_units"], 1)
            self.assertEqual(payload["available_units"], 0)
            self.assertEqual(payload["total_units"], 1)

    def test_product_api_creates_product_with_auto_sku(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)
        new_model = ProductModel.objects.create(brand=self.brand, modelname="L200")

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Canon laser printer L200",
                "category": self.category.pk,
                "model": new_model.pk,
                "barcode": "BAR-CANON-L200",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["sku"], "LAS-CAN-L200")
        self.assertNotIn("default_supplier", response.json())

    def test_product_api_creates_product_with_new_model_name(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Canon laser printer L300",
                "category": self.category.pk,
                "brand": self.brand.pk,
                "model_name_input": "L300",
                "barcode": "BAR-CANON-L300",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["model_name"], "L300")
        self.assertEqual(response.json()["sku"], "LAS-CAN-L300")
        self.assertTrue(
            ProductModel.objects.filter(brand=self.brand, modelname="L300").exists()
        )

    def test_product_api_creates_product_with_new_category_and_brand_names(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/products/",
            {
                "descript": "Epson inkjet printer L500",
                "category_name_input": "Inkjet",
                "brand_name_input": "Epson",
                "model_name_input": "L500",
                "barcode": "BAR-EPSON-L500",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["category_name"], "Inkjet")
        self.assertEqual(response.json()["brand_name"], "Epson")
        self.assertEqual(response.json()["model_name"], "L500")
        self.assertTrue(Category.objects.filter(name="Inkjet").exists())
        self.assertTrue(Brand.objects.filter(brandname="Epson").exists())
        self.assertTrue(
            ProductModel.objects.filter(brand__brandname="Epson", modelname="L500").exists()
        )

    def test_product_api_does_not_persist_new_category_and_brand_on_save_failure(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)

        # "Laser2"/"Canonical"/"L100" generate the same SKU (LAS-CAN-L100) as the
        # existing self.product, so Product.save()'s unique SKU constraint fails
        # after the new Category/Brand/ProductModel rows would otherwise have been
        # created -- proving the whole thing rolls back together, not just the
        # Product row.
        with self.assertRaises(IntegrityError):
            self.client.post(
                "/api/stock/products/",
                {
                    "descript": "Duplicate SKU collision",
                    "category_name_input": "Laser2",
                    "brand_name_input": "Canonical",
                    "model_name_input": "L100",
                    "barcode": "BAR-COLLISION",
                },
                content_type="application/json",
            )

        self.assertFalse(Category.objects.filter(name="Laser2").exists())
        self.assertFalse(Brand.objects.filter(brandname="Canonical").exists())
        self.assertFalse(
            ProductModel.objects.filter(brand__brandname="Canonical", modelname="L100").exists()
        )

    def test_product_api_creates_product_with_image_upload(self):
        user = self._user_with_permissions("view_product", "add_product")
        self.client.force_login(user)
        image_file = BytesIO()
        Image.new("RGB", (1, 1), color="white").save(image_file, format="PNG")
        image = SimpleUploadedFile(
            "printer.png",
            image_file.getvalue(),
            content_type="image/png",
        )

        with TemporaryDirectory() as media_root, override_settings(MEDIA_ROOT=media_root):
            response = self.client.post(
                "/api/stock/products/",
                {
                    "descript": "Canon laser printer L400",
                    "category": self.category.pk,
                    "brand": self.brand.pk,
                    "model_name_input": "L400",
                    "barcode": "BAR-CANON-L400",
                    "image": image,
                },
            )

        self.assertEqual(response.status_code, 201, response.content)
        product = Product.objects.get(pk=response.json()["id"])
        self.assertTrue(product.image.name.startswith("products_images/printer"))

    def test_product_units_api_searches_serial_and_creates_unit(self):
        user = self._user_with_permissions("view_productunit", "add_productunit")
        self.client.force_login(user)

        search_response = self.client.get(
            "/api/stock/product-units/",
            {"q": "API-AVAILABLE", "status": ProductUnit.STATUS_AVAILABLE},
        )
        create_response = self.client.post(
            "/api/stock/product-units/",
            {
                "product": self.product.pk,
                "serial_number": "API-NEW",
                "status": ProductUnit.STATUS_AVAILABLE,
                "supplier": self.supplier.pk,
                "cost": "75.50",
            },
            content_type="application/json",
        )

        self.assertEqual(search_response.status_code, 200)
        self.assertEqual(len(search_response.json()), 1)
        self.assertEqual(search_response.json()[0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(create_response.status_code, 201)
        self.assertEqual(create_response.json()["product_sku"], "LAS-CAN-L100")
        movement = StockMovement.objects.get(
            product_unit__serial_number="API-NEW",
            movement_type=StockMovement.TYPE_MANUAL_ADD,
        )
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.product, self.product)
        self.assertEqual(movement.performed_by, user)

    def test_product_units_api_creates_manual_unit_without_supplier(self):
        user = self._user_with_permissions("view_productunit", "add_productunit")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/product-units/",
            {
                "product": self.product.pk,
                "serial_number": "MANUAL-COUNT-1",
                "status": ProductUnit.STATUS_AVAILABLE,
                "supplier": None,
                "cost": "0.00",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(response.json()["supplier"])
        self.assertEqual(response.json()["supplier_name"], None)

    def test_product_units_api_records_manual_update_movement_when_status_changes(self):
        user = self._user_with_permissions("view_productunit", "change_productunit")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/",
            {"status": ProductUnit.STATUS_RESERVED},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_MANUAL_UPDATE,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.performed_by, user)

    def test_product_units_api_does_not_record_manual_update_for_non_status_edit(self):
        user = self._user_with_permissions("view_productunit", "change_productunit")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/",
            {"notes": "Updated maintenance note"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_MANUAL_UPDATE,
            ).exists()
        )

    def test_product_movements_api_returns_product_history(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_MANUAL_ADD,
            from_status="",
            to_status=ProductUnit.STATUS_AVAILABLE,
            reason="Opening unit",
            notes="Initial count",
            performed_by=user,
            reference="Manual Add Unit",
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(response.json()), 1)
        movement_data = response.json()[0]
        self.assertEqual(movement_data["movement_type"], StockMovement.TYPE_MANUAL_ADD)
        self.assertEqual(movement_data["movement_type_label"], "Manual Add")
        self.assertEqual(movement_data["product_unit"], unit.pk)
        self.assertEqual(movement_data["serial_number"], "API-AVAILABLE")
        self.assertEqual(movement_data["from_status"], "")
        self.assertEqual(movement_data["to_status"], ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement_data["performed_by_name"], user.username)
        self.assertEqual(movement_data["reference"], "Manual Add Unit")

    def test_product_movements_api_requires_view_movement_permission(self):
        user = self._user_with_permissions("view_product")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 403)

    def test_reservation_api_creates_record_and_marks_units_reserved(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "internal",
                "internal_name_input": "Front Office POS refresh",
                "internal_kind_input": "department",
                "reason": "Hold for installation",
                "notes": "Install window pending",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        reservation = ReservationRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(response.json()["reservation_number"][:9], f"RSV-{timezone.localdate().year}-")
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(reservation.reserved_for, "Front Office POS refresh")
        self.assertEqual(reservation.reserved_by, user)
        self.assertIsNotNone(reservation.reserved_at)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        item = ReservationItem.objects.get(reservation=reservation, product_unit=unit)
        self.assertTrue(item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.reference, reservation.reservation_number)
        self.assertEqual(movement.performed_by, user)

    def test_reservation_api_creates_new_client_and_supplier_from_name_input(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "client",
                "client_name_input": "Brand New Client",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        new_client = Client.objects.get(name="Brand New Client")
        reservation = ReservationRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(reservation.reserved_for_client, new_client)
        self.assertEqual(reservation.reserved_for, "Brand New Client")

        # Editing the reservation can switch it to another brand-new supplier.
        edit = self.client.patch(
            f"/api/stock/reservations/{reservation.pk}/",
            {"reserved_for_type": "supplier", "supplier_name_input": "Brand New Supplier"},
            content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        reservation.refresh_from_db()
        self.assertEqual(reservation.reserved_for_type, ReservationRecord.TYPE_SUPPLIER)
        self.assertEqual(reservation.reserved_for_supplier.name, "Brand New Supplier")
        self.assertIsNone(reservation.reserved_for_client)

    def test_reservation_api_rejects_sold_reserved_and_inactive_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_productunit",
        )
        sold_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RES-SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        reserved_unit = ProductUnit.objects.get(serial_number="API-RESERVED")
        inactive_unit = ProductUnit.objects.get(serial_number="API-INACTIVE")
        self.client.force_login(user)

        for unit in (sold_unit, reserved_unit, inactive_unit):
            response = self.client.post(
                "/api/stock/reservations/",
                {
                    "reserved_for_type": "internal",
                    "internal_name_input": "Blocked hold",
                    "internal_kind_input": "department",
                    "reason": "Not available",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(ReservationRecord.objects.count(), 0)
        self.assertFalse(StockMovement.objects.filter(movement_type=StockMovement.TYPE_RESERVED).exists())

    def test_reservation_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_reservationrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
            notes="Keep charger attached",
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/reservations/", {"q": "Service"})
        detail_response = self.client.get(f"/api/stock/reservations/{reservation.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["reservation_number"], reservation.reservation_number)
        self.assertEqual(detail_response.json()["reserved_for"], "Service desk")
        self.assertEqual(detail_response.json()["reserved_by_name"], user.username)
        self.assertEqual(detail_response.json()["total_units"], 1)
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(detail_response.json()["items"][0]["notes"], "Keep charger attached")

    def test_reservation_api_releases_active_reserved_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        item = ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "No longer needed"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        reservation.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_RELEASED)
        self.assertEqual(reservation.release_reason, "No longer needed")
        self.assertEqual(reservation.released_by, user)
        self.assertIsNotNone(reservation.released_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reference, reservation.reservation_number)
        self.assertEqual(movement.reason, "No longer needed")

    def test_reservation_api_blocks_release_when_unit_was_changed(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Try release"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        reservation.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
            ).exists()
        )

    def test_reservation_api_can_cancel_active_reservation_to_release_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/cancel/",
            {"release_reason": "Wrong unit held"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        reservation.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_CANCELLED)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertTrue(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
                reason="Wrong unit held",
            ).exists()
        )

    def test_reservation_api_permissions_are_explicit(self):
        no_view_user = User.objects.create_user(username="reservation-no-view", password="test-pass")
        no_view_user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)
        self.assertEqual(self.client.get("/api/stock/reservations/").status_code, 403)

        create_user = User.objects.create_user(username="reservation-create", password="test-pass")
        create_user.user_permissions.add(Permission.objects.get(codename="view_reservationrecord"))
        create_user.user_permissions.add(Permission.objects.get(codename="add_reservationrecord"))
        create_user.groups.clear()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(create_user)
        create_response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "internal",
                "internal_name_input": "Missing product-unit permission",
                "internal_kind_input": "department",
                "reason": "Blocked",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 403)

        release_user = User.objects.create_user(username="reservation-release", password="test-pass")
        release_user.user_permissions.add(Permission.objects.get(codename="view_reservationrecord"))
        release_user.user_permissions.add(Permission.objects.get(codename="change_reservationrecord"))
        release_user.groups.clear()
        reservation = ReservationRecord.objects.create(reserved_for="Service desk")
        self.client.force_login(release_user)
        release_response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Missing product-unit permission"},
            content_type="application/json",
        )
        self.assertEqual(release_response.status_code, 403)

    def test_product_movements_api_includes_reservation_movements(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        reservation = ReservationRecord.objects.create(reserved_for="Front desk")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVED,
            from_status=ProductUnit.STATUS_AVAILABLE,
            to_status=ProductUnit.STATUS_RESERVED,
            performed_by=user,
            reservation_record=reservation,
            reference=reservation.reservation_number,
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()[0]["movement_type"], StockMovement.TYPE_RESERVED)
        self.assertEqual(response.json()[0]["reservation"], reservation.pk)
        self.assertEqual(response.json()[0]["reservation_number"], reservation.reservation_number)

    def test_issue_api_creates_record_and_marks_units_issued(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "add_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/issues/",
            {
                "assigned_to_name_input": "Technician Team",
                "assigned_to_kind_input": "department",
                "reason": "Temporary setup",
                "issue_date": str(timezone.localdate()),
                "notes": "Return after event",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        issue = IssueRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(response.json()["issue_number"][:9], f"ISS-{timezone.localdate().year}-")
        self.assertEqual(issue.status, IssueRecord.STATUS_ACTIVE)
        self.assertEqual(issue.issued_to, "Technician Team")
        self.assertEqual(issue.issued_by, user)
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)
        item = IssueItem.objects.get(issue=issue, product_unit=unit)
        self.assertTrue(item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_ISSUED)
        self.assertEqual(movement.reference, issue.issue_number)
        self.assertEqual(movement.issue_record, issue)
        self.assertEqual(movement.performed_by, user)

    def test_issue_api_rejects_unavailable_units(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "add_issuerecord",
            "change_productunit",
        )
        unavailable_units = [
            ProductUnit.objects.get(serial_number="API-RESERVED"),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-SOLD",
                status=ProductUnit.STATUS_SOLD,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-REPAIR",
                status=ProductUnit.STATUS_REPAIR,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-ISSUED",
                status=ProductUnit.STATUS_ISSUED,
                isactive=True,
            ),
            ProductUnit.objects.get(serial_number="API-INACTIVE"),
        ]
        self.client.force_login(user)

        for unit in unavailable_units:
            response = self.client.post(
                "/api/stock/issues/",
                {
                    "assigned_to_name_input": "Blocked issue",
                    "assigned_to_kind_input": "department",
                    "reason": "Not available",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(IssueRecord.objects.count(), 0)
        self.assertFalse(StockMovement.objects.filter(movement_type=StockMovement.TYPE_ISSUED).exists())

    def test_issue_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_issuerecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            reason="Temporary setup",
            issued_by=user,
        )
        IssueItem.objects.create(
            issue=issue,
            product=self.product,
            product_unit=unit,
            notes="Cable attached",
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/issues/", {"q": "Technician"})
        detail_response = self.client.get(f"/api/stock/issues/{issue.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["issue_number"], issue.issue_number)
        self.assertEqual(detail_response.json()["issued_to"], "Technician Team")
        self.assertEqual(detail_response.json()["issued_by_name"], user.username)
        self.assertEqual(detail_response.json()["total_units"], 1)
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")

    def test_issue_api_returns_active_issued_units(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            reason="Temporary setup",
            issued_by=user,
        )
        item = IssueItem.objects.create(
            issue=issue,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {
                "return_reason": "Task complete",
                "returned_date": str(timezone.localdate()),
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        issue.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(issue.status, IssueRecord.STATUS_RETURNED)
        self.assertEqual(issue.return_reason, "Task complete")
        self.assertEqual(issue.returned_by, user)
        self.assertIsNotNone(issue.returned_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUE_RETURNED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_ISSUED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reference, issue.issue_number)
        self.assertEqual(movement.issue_record, issue)

    def test_issue_api_blocks_return_when_unit_was_changed(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Try return"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        issue.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(issue.status, IssueRecord.STATUS_ACTIVE)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_ISSUE_RETURNED,
            ).exists()
        )

    def test_issue_api_blocks_return_when_issue_is_not_active(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            status=IssueRecord.STATUS_RETURNED,
        )
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Duplicate return"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)

    def test_issue_api_permissions_are_explicit(self):
        no_view_user = User.objects.create_user(username="issue-no-view", password="test-pass")
        no_view_user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)
        self.assertEqual(self.client.get("/api/stock/issues/").status_code, 403)

        create_user = User.objects.create_user(username="issue-create", password="test-pass")
        create_user.user_permissions.add(Permission.objects.get(codename="view_issuerecord"))
        create_user.user_permissions.add(Permission.objects.get(codename="add_issuerecord"))
        create_user.groups.clear()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(create_user)
        create_response = self.client.post(
            "/api/stock/issues/",
            {
                "assigned_to_name_input": "Missing product-unit permission",
                "assigned_to_kind_input": "department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 403)

        return_user = User.objects.create_user(username="issue-return", password="test-pass")
        return_user.user_permissions.add(Permission.objects.get(codename="view_issuerecord"))
        return_user.user_permissions.add(Permission.objects.get(codename="change_issuerecord"))
        return_user.groups.clear()
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        self.client.force_login(return_user)
        return_response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Missing product-unit permission"},
            content_type="application/json",
        )
        self.assertEqual(return_response.status_code, 403)

    def test_product_movements_api_includes_issue_movements(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUED,
            from_status=ProductUnit.STATUS_AVAILABLE,
            to_status=ProductUnit.STATUS_ISSUED,
            performed_by=user,
            issue_record=issue,
            reference=issue.issue_number,
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()[0]["movement_type"], StockMovement.TYPE_ISSUED)
        self.assertEqual(response.json()[0]["issue"], issue.pk)
        self.assertEqual(response.json()[0]["issue_number"], issue.issue_number)

    def _client_item_payload(self, **overrides):
        payload = {
            "source": "client_item",
            "source_client_name_input": "Walk-in Client",
            "client_items": [{"product": self.product.pk, "serial_number": "CLIENT-SN-1"}],
            "repair_reason": "Screen not working",
            "vendor": self.supplier.pk,
        }
        payload.update(overrides)
        return payload

    def test_clients_own_item_can_be_repaired_without_being_in_stock(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "change_repairrecord",
            "view_deliveryrecord",
            "change_productunit",
        )
        self.client.force_login(user)
        stock_before = (
            self.product.total_units,
            self.product.available_units,
            self.product.repair_units,
        )
        sold_before = self.product.sold_units

        response = self.client.post(
            "/api/stock/repairs/", self._client_item_payload(), content_type="application/json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(repair.source, RepairRecord.SOURCE_CLIENT_ITEM)
        self.assertEqual(repair.source_client.name, "Walk-in Client")
        unit = ProductUnit.objects.get(serial_number="CLIENT-SN-1")
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(unit.owner_client, repair.source_client)
        self.assertTrue(response.json()["items"][0]["is_client_owned"])
        movement = StockMovement.objects.get(product_unit=unit)
        self.assertEqual(movement.movement_type, StockMovement.TYPE_CLIENT_ITEM_RECEIVED)
        self.assertEqual(movement.from_status, "")
        self.assertEqual(movement.to_status, ProductUnit.STATUS_REPAIR)

        # While we hold it, it counts as stock in Repair.
        self.assertEqual(
            (
                self.product.total_units,
                self.product.available_units,
                self.product.repair_units,
            ),
            (stock_before[0] + 1, stock_before[1], stock_before[2] + 1),
        )
        listing = self.client.get("/api/stock/products/").json()
        listed = next(row for row in listing if row["id"] == self.product.pk)
        self.assertEqual(listed["total_units"], stock_before[0] + 1)

        # The only way to close it is back to the client.
        wrong = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {"resolution": "available", "resolution_notes": "Fixed"},
            content_type="application/json",
        )
        self.assertEqual(wrong.status_code, 400)
        back = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {"resolution": "sold", "resolution_notes": "Fixed"},
            content_type="application/json",
        )
        self.assertEqual(back.status_code, 200, back.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        delivery = DeliveryRecord.objects.get(from_repair=repair)
        self.assertTrue(delivery.is_warranty_return)
        self.assertEqual(delivery.client, repair.source_client)
        # Handed back, so it leaves stock again and is not counted as a sale.
        self.assertEqual(self.product.total_units, stock_before[0])
        self.assertEqual(self.product.repair_units, stock_before[2])
        self.assertEqual(self.product.sold_units, sold_before)

    def test_clients_item_serial_must_be_new_and_entered_correctly(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "change_productunit",
        )
        self.client.force_login(user)

        existing = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        in_system = self.client.post(
            "/api/stock/repairs/",
            self._client_item_payload(
                client_items=[{"product": self.product.pk, "serial_number": existing.serial_number}]
            ),
            content_type="application/json",
        )
        self.assertEqual(in_system.status_code, 400)
        self.assertIn("already in the system", str(in_system.json()))

        twice = self.client.post(
            "/api/stock/repairs/",
            self._client_item_payload(
                client_items=[
                    {"product": self.product.pk, "serial_number": "DUP-1"},
                    {"product": self.product.pk, "serial_number": "dup-1"},
                ]
            ),
            content_type="application/json",
        )
        self.assertEqual(twice.status_code, 400)

        no_items = self.client.post(
            "/api/stock/repairs/",
            self._client_item_payload(client_items=[]),
            content_type="application/json",
        )
        self.assertEqual(no_items.status_code, 400)

        picked_too = self.client.post(
            "/api/stock/repairs/",
            self._client_item_payload(unit_ids=[existing.pk]),
            content_type="application/json",
        )
        self.assertEqual(picked_too.status_code, 400)

        stock_repair_with_items = self.client.post(
            "/api/stock/repairs/",
            {
                "repair_reason": "Mixed",
                "vendor": self.supplier.pk,
                "unit_ids": [existing.pk],
                "client_items": [{"product": self.product.pk, "serial_number": "X-1"}],
            },
            content_type="application/json",
        )
        self.assertEqual(stock_repair_with_items.status_code, 400)
        self.assertFalse(ProductUnit.objects.filter(serial_number__in=["DUP-1", "dup-1", "X-1"]).exists())
        self.assertEqual(RepairRecord.objects.count(), 0)

    def test_clients_own_item_cannot_be_removed_from_inventory(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "add_removalrecord",
            "change_productunit",
        )
        self.client.force_login(user)
        created = self.client.post(
            "/api/stock/repairs/", self._client_item_payload(), content_type="application/json"
        )
        self.assertEqual(created.status_code, 201, created.content)
        unit = ProductUnit.objects.get(serial_number="CLIENT-SN-1")

        response = self.client.post(
            "/api/stock/removals/",
            {"reason": "lost", "unit_ids": [unit.pk]},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)

    def test_repair_api_can_create_and_change_to_a_new_supplier(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "change_repairrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        missing = self.client.post(
            "/api/stock/repairs/",
            {"repair_reason": "No supplier", "unit_ids": [unit.pk]},
            content_type="application/json",
        )
        self.assertEqual(missing.status_code, 400)

        response = self.client.post(
            "/api/stock/repairs/",
            {
                "repair_reason": "Printer head failure",
                "vendor_name_input": "Brand New Supplier",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(repair.vendor.name, "Brand New Supplier")
        self.assertEqual(response.json()["vendor_name"], "Brand New Supplier")

        edit = self.client.patch(
            f"/api/stock/repairs/{repair.pk}/",
            {"vendor_name_input": "Another New Supplier"},
            content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        repair.refresh_from_db()
        self.assertEqual(repair.vendor.name, "Another New Supplier")

    def test_new_internal_party_defaults_to_employee(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "internal",
                "internal_name_input": "Sam Employee",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        party = ReservationRecord.objects.get(pk=response.json()["id"]).reserved_for_internal
        self.assertEqual(party.name, "Sam Employee")
        self.assertEqual(party.kind, "employee")

    def test_repair_api_creates_record_and_marks_units_repair(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        vendor = Supplier.objects.create(name="Repair Vendor")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/repairs/",
            {
                "repair_reason": "Printer head failure",
                "vendor": vendor.pk,
                "repair_date": str(timezone.localdate()),
                "notes": "Diagnose before reuse",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        repair = RepairRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(
            response.json()["repair_number"][:9],
            f"RPR-{timezone.localdate().year}-",
        )
        self.assertEqual(repair.status, RepairRecord.STATUS_ACTIVE)
        self.assertEqual(repair.repair_reason, "Printer head failure")
        self.assertEqual(repair.sent_by, user)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        item = RepairItem.objects.get(repair=repair, product_unit=unit)
        self.assertTrue(item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_SENT_TO_REPAIR,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(movement.reference, repair.repair_number)
        self.assertEqual(movement.repair_record, repair)
        self.assertEqual(movement.performed_by, user)

    def test_repair_api_rejects_unavailable_units(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "add_repairrecord",
            "change_productunit",
        )
        unavailable_units = [
            ProductUnit.objects.get(serial_number="API-RESERVED"),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="RPR-SOLD",
                status=ProductUnit.STATUS_SOLD,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="RPR-ISSUED",
                status=ProductUnit.STATUS_ISSUED,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="RPR-REPAIR",
                status=ProductUnit.STATUS_REPAIR,
                isactive=True,
            ),
            ProductUnit.objects.get(serial_number="API-INACTIVE"),
        ]
        self.client.force_login(user)

        for unit in unavailable_units:
            response = self.client.post(
                "/api/stock/repairs/",
                {
                    "repair_reason": "Blocked repair",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(RepairRecord.objects.count(), 0)
        self.assertFalse(
            StockMovement.objects.filter(
                movement_type=StockMovement.TYPE_SENT_TO_REPAIR,
            ).exists()
        )

    def test_repair_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_repairrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        repair = RepairRecord.objects.create(
            repair_reason="Printer head failure",
            sent_by=user,
        )
        RepairItem.objects.create(
            repair=repair,
            product=self.product,
            product_unit=unit,
            notes="Cable attached",
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/repairs/", {"q": "Printer"})
        detail_response = self.client.get(f"/api/stock/repairs/{repair.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["repair_number"], repair.repair_number)
        self.assertEqual(detail_response.json()["repair_reason"], "Printer head failure")
        self.assertEqual(detail_response.json()["sent_by_name"], user.username)
        self.assertEqual(detail_response.json()["total_units"], 1)
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")

    def test_repair_api_resolves_to_available(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "change_repairrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        repair = RepairRecord.objects.create(
            repair_reason="Printer head failure",
            sent_by=user,
        )
        item = RepairItem.objects.create(
            repair=repair,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "resolved_date": str(timezone.localdate()),
                "resolution_notes": "Tested OK",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        repair.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(repair.status, RepairRecord.STATUS_RESOLVED)
        self.assertEqual(repair.resolution, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(repair.resolution_notes, "Tested OK")
        self.assertEqual(repair.resolved_by, user)
        self.assertIsNotNone(repair.resolved_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertTrue(unit.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_REPAIR_RESOLVED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.repair_record, repair)

    def test_repair_api_resolves_to_inactive(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "change_repairrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        repair = RepairRecord.objects.create(repair_reason="Not repairable")
        RepairItem.objects.create(repair=repair, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {
                "resolution": ProductUnit.STATUS_INACTIVE,
                "resolution_notes": "Scrap after testing",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_INACTIVE)
        self.assertFalse(unit.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_REPAIR_DEACTIVATED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_INACTIVE)

    def test_repair_api_blocks_resolve_when_unit_was_changed(self):
        user = self._user_with_permissions(
            "view_repairrecord",
            "change_repairrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        repair = RepairRecord.objects.create(repair_reason="Printer head failure")
        RepairItem.objects.create(repair=repair, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "resolution_notes": "Try resolve",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        repair.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(repair.status, RepairRecord.STATUS_ACTIVE)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_REPAIR_RESOLVED,
            ).exists()
        )

    def test_repair_api_permissions_are_explicit(self):
        no_view_user = User.objects.create_user(username="repair-no-view", password="test-pass")
        no_view_user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)
        self.assertEqual(self.client.get("/api/stock/repairs/").status_code, 403)

        create_user = User.objects.create_user(username="repair-create", password="test-pass")
        create_user.user_permissions.add(Permission.objects.get(codename="view_repairrecord"))
        create_user.user_permissions.add(Permission.objects.get(codename="add_repairrecord"))
        create_user.groups.clear()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(create_user)
        create_response = self.client.post(
            "/api/stock/repairs/",
            {
                "repair_reason": "Missing product-unit permission",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 403)

        resolve_user = User.objects.create_user(username="repair-resolve", password="test-pass")
        resolve_user.user_permissions.add(Permission.objects.get(codename="view_repairrecord"))
        resolve_user.user_permissions.add(Permission.objects.get(codename="change_repairrecord"))
        resolve_user.groups.clear()
        repair = RepairRecord.objects.create(repair_reason="Printer head failure")
        self.client.force_login(resolve_user)
        resolve_response = self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "resolution_notes": "Missing product-unit permission",
            },
            content_type="application/json",
        )
        self.assertEqual(resolve_response.status_code, 403)

    def test_product_movements_api_includes_repair_movements(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        repair = RepairRecord.objects.create(repair_reason="Printer head failure")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_SENT_TO_REPAIR,
            from_status=ProductUnit.STATUS_AVAILABLE,
            to_status=ProductUnit.STATUS_REPAIR,
            performed_by=user,
            repair_record=repair,
            reference=repair.repair_number,
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()[0]["movement_type"], StockMovement.TYPE_SENT_TO_REPAIR)
        self.assertEqual(response.json()[0]["repair"], repair.pk)
        self.assertEqual(response.json()[0]["repair_number"], repair.repair_number)

    def test_delivery_api_rejects_repair_units_directly(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)

    def test_reference_apis_return_lookup_data(self):
        user = self._user_with_permissions(
            "view_product",
            "view_productunit",
            "view_supplier",
        )
        self.client.force_login(user)

        responses = [
            self.client.get("/api/stock/categories/"),
            self.client.get("/api/stock/brands/"),
            self.client.get("/api/stock/models/"),
            self.client.get("/api/stock/suppliers/"),
        ]

        self.assertTrue(all(response.status_code == 200 for response in responses))
        self.assertIn("Laser", {item["name"] for item in responses[0].json()})
        self.assertIn("Gulf Networks LLC", {item["name"] for item in responses[3].json()})

    def test_reference_apis_create_catalogue_lookups(self):
        user = self._user_with_permissions(
            "view_product",
            "view_supplier",
            "add_category",
            "add_brand",
            "add_supplier",
        )
        self.client.force_login(user)

        category_response = self.client.post(
            "/api/stock/categories/",
            {"name": "Barcode"},
            content_type="application/json",
        )
        brand_response = self.client.post(
            "/api/stock/brands/",
            {"brandname": "Zebra"},
            content_type="application/json",
        )
        supplier_response = self.client.post(
            "/api/stock/suppliers/",
            {"name": "North Star Distribution"},
            content_type="application/json",
        )

        self.assertEqual(category_response.status_code, 201)
        self.assertEqual(category_response.json()["name"], "Barcode")
        self.assertEqual(brand_response.status_code, 201)
        self.assertEqual(brand_response.json()["brandname"], "Zebra")
        self.assertEqual(supplier_response.status_code, 201)
        self.assertEqual(supplier_response.json()["name"], "North Star Distribution")

    def test_reference_apis_search_and_prevent_duplicate_lookup_names(self):
        user = self._user_with_permissions(
            "view_product",
            "view_supplier",
            "add_category",
            "add_brand",
            "add_supplier",
        )
        self.client.force_login(user)

        search_response = self.client.get("/api/stock/suppliers/", {"q": "gulf"})
        duplicate_category = self.client.post(
            "/api/stock/categories/",
            {"name": " laser "},
            content_type="application/json",
        )
        duplicate_brand = self.client.post(
            "/api/stock/brands/",
            {"brandname": "canon"},
            content_type="application/json",
        )
        duplicate_supplier = self.client.post(
            "/api/stock/suppliers/",
            {"name": "gulf networks llc"},
            content_type="application/json",
        )

        self.assertEqual(search_response.status_code, 200)
        self.assertEqual(
            [supplier["name"] for supplier in search_response.json()],
            ["Gulf Networks LLC"],
        )
        self.assertEqual(duplicate_category.status_code, 400)
        self.assertEqual(duplicate_brand.status_code, 400)
        self.assertEqual(duplicate_supplier.status_code, 400)

    def test_reference_api_create_requires_lookup_permission(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/brands/",
            {"brandname": "Zebra"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(Brand.objects.filter(brandname="Zebra").exists())

    def test_summary_api_returns_inventory_counts(self):
        user = self._user_with_permissions("view_product")
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-ISSUED",
            status=ProductUnit.STATUS_ISSUED,
            isactive=True,
        )
        ProductUnit.objects.create(
            product=self.product,
            serial_number="API-REPAIR",
            status=ProductUnit.STATUS_REPAIR,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get("/api/stock/summary/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["total_products"], 1)
        self.assertEqual(response.json()["available_units"], 1)
        self.assertEqual(response.json()["reserved_units"], 1)
        self.assertEqual(response.json()["issued_units"], 1)
        self.assertEqual(response.json()["repair_units"], 1)
        self.assertNotIn("returned_units", response.json())
        self.assertEqual(response.json()["out_of_stock_products"], 0)
        self.assertEqual(response.json()["low_stock_products"], 1)
        self.assertNotIn("critical_stock_products", response.json())

    def test_summary_api_counts_out_of_stock_separately_from_low_stock(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)
        model = ProductModel.objects.create(brand=self.brand, modelname="L200")
        Product.objects.create(
            descript="Canon empty printer",
            category=self.category,
            model=model,
            reorder_stock_level=3,
        )

        response = self.client.get("/api/stock/summary/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["out_of_stock_products"], 1)
        self.assertEqual(response.json()["low_stock_products"], 1)

    def test_delivery_api_creates_record_and_marks_units_sold(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Internal Department",
                "customer_name": "Internal Department",
                "delivery_date": str(timezone.localdate()),
                "notes": "For staff handover",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["delivery_number"][:9], f"DLV-{timezone.localdate().year}-")
        self.assertEqual(response.json()["customer_name"], "Internal Department")
        self.assertEqual(response.json()["total_units"], 1)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(unit.sold_date, timezone.localdate())
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.delivery_record.delivery_number, response.json()["delivery_number"])
        self.assertEqual(movement.performed_by, user)
        self.assertTrue(
            DeliveryRecord.objects.filter(
                delivery_number=response.json()["delivery_number"],
                items__product_unit=unit,
            ).exists()
        )

    def test_delivery_receiver_name_is_set_on_create_and_edits_are_logged(self):
        user = self._user_with_permissions(
            "add_deliveryrecord", "change_deliveryrecord", "view_deliveryrecord", "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        created = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Receiver Client",
                "customer_name": "Receiver Client",
                "receiver_name": "  Hassan  ",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()["receiver_name"], "Hassan")
        delivery = DeliveryRecord.objects.get(pk=created.json()["id"])

        edited = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"receiver_name": "Layla"},
            content_type="application/json",
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(edited.json()["receiver_name"], "Layla")
        change = RecordChange.objects.get(record_type="delivery", record_id=delivery.pk)
        self.assertEqual(
            (change.field_label, change.old_value, change.new_value), ("Receiver", "Hassan", "Layla")
        )
        self.assertEqual(change.changed_by, user)

        # Optional: clearing it is allowed.
        cleared = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/", {"receiver_name": ""}, content_type="application/json"
        )
        self.assertEqual(cleared.status_code, 200)
        delivery.refresh_from_db()
        self.assertEqual(delivery.receiver_name, "")

    def test_delivery_api_creates_record_with_invoice_number_and_sale_price(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Internal Department",
                "customer_name": "Internal Department",
                "invoice_number": "INV-2026-0007",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
                "unit_sale_prices": {str(unit.pk): "125.50"},
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        delivery = DeliveryRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(delivery.invoice_number, "INV-2026-0007")
        item = DeliveryItem.objects.get(delivery=delivery, product_unit=unit)
        self.assertEqual(item.sale_price, 125.50)
        self.assertEqual(response.json()["invoice_number"], "INV-2026-0007")
        self.assertEqual(response.json()["items"][0]["sale_price"], "125.50")

    def test_client_upgrade_api_tracks_needs_upgrade_then_upgraded_then_cancel(self):
        user = self._user_with_permissions(
            "view_clientupgraderecord",
            "add_clientupgraderecord",
            "change_clientupgraderecord",
        )
        self.client.force_login(user)
        u741 = Updater.objects.create(number="741")

        # A brand-new client that still needs an upgrade: no date, no updater yet.
        response = self.client.post(
            "/api/stock/client-upgrades/",
            {"client_name_input": "Waiting Client", "status": "needs_upgrade"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body["status"], "needs_upgrade")
        self.assertIsNone(body["upgrade_date"])
        self.assertEqual(body["client_name"], "Waiting Client")
        self.assertTrue(body["upgrade_number"].startswith("UPG-"))
        record = ClientUpgradeRecord.objects.get(pk=body["id"])
        self.assertTrue(Client.objects.filter(name="Waiting Client").exists())

        # A planned date is optional but allowed.
        planned = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"upgrade_date": "2026-11-01", "updater": u741.pk},
            content_type="application/json",
        )
        self.assertEqual(planned.status_code, 200, planned.content)

        # Marking it upgraded needs the date done and the updater number.
        no_updater = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "updater": None},
            content_type="application/json",
        )
        self.assertEqual(no_updater.status_code, 400)
        no_date = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": None},
            content_type="application/json",
        )
        self.assertEqual(no_date.status_code, 400)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_NEEDS_UPGRADE)

        done = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": "2026-10-12", "updater": u741.pk},
            content_type="application/json",
        )
        self.assertEqual(done.status_code, 200, done.content)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_UPGRADED)
        self.assertEqual(str(record.upgrade_date), "2026-10-12")
        self.assertEqual(record.updater, u741)

        listing = self.client.get("/api/stock/client-upgrades/?q=741")
        self.assertEqual([row["id"] for row in listing.json()], [record.pk])

        cancel = self.client.post(
            f"/api/stock/client-upgrades/{record.pk}/cancel/",
            {"cancel_reason": "Added twice"},
            content_type="application/json",
        )
        self.assertEqual(cancel.status_code, 200, cancel.content)
        record.refresh_from_db()
        self.assertEqual(record.status, ClientUpgradeRecord.STATUS_CANCELLED)
        blocked = self.client.patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"notes": "too late"},
            content_type="application/json",
        )
        self.assertEqual(blocked.status_code, 400)

    def test_client_upgrade_api_can_log_an_already_upgraded_client(self):
        user = self._user_with_permissions(
            "view_clientupgraderecord",
            "add_clientupgraderecord",
        )
        existing_client = Client.objects.create(name="Done Client")
        u740 = Updater.objects.create(number="740")
        self.client.force_login(user)

        missing_date = self.client.post(
            "/api/stock/client-upgrades/",
            {"client": existing_client.pk, "status": "upgraded", "updater": u740.pk},
            content_type="application/json",
        )
        self.assertEqual(missing_date.status_code, 400)

        response = self.client.post(
            "/api/stock/client-upgrades/",
            {
                "client": existing_client.pk,
                "status": "upgraded",
                "upgrade_date": "2026-10-05",
                "updater": u740.pk,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["status_label"], "Upgraded")
        self.assertEqual(response.json()["updater_number"], "740")

    def test_client_upgrade_api_requires_client_and_permissions(self):
        viewer = self._user_with_permissions("view_clientupgraderecord")
        self.client.force_login(viewer)
        denied = self.client.post(
            "/api/stock/client-upgrades/",
            {"client_name_input": "Someone"},
            content_type="application/json",
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(self.client.get("/operations/upgrades/new/").status_code, 403)
        self.assertEqual(self.client.get("/operations/upgrades/").status_code, 200)

        viewer.user_permissions.add(Permission.objects.get(codename="add_clientupgraderecord"))
        self.client.force_login(viewer)
        no_client = self.client.post(
            "/api/stock/client-upgrades/",
            {"status": "needs_upgrade"},
            content_type="application/json",
        )
        self.assertEqual(no_client.status_code, 400)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)

    def test_global_search_finds_client_upgrades(self):
        client_obj = Client.objects.create(name="Searchable Upgrade Client")
        ClientUpgradeRecord.objects.create(
            client=client_obj,
            client_name=client_obj.name,
            updater=Updater.objects.create(number="ZetaUpdater"),
        )
        viewer = self._user_with_permissions("view_clientupgraderecord")
        self.client.force_login(viewer)

        found = self.client.get("/api/stock/search/", {"q": "ZetaUpdater"}).json()
        groups = {group["key"]: group for group in found["groups"]}

        self.assertIn("client_upgrades", groups)
        self.assertEqual(groups["client_upgrades"]["results"][0]["title"][:4], "UPG-")

    def test_edits_are_logged_in_record_history_with_old_and_new_values(self):
        user = self._user_with_permissions(
            "change_deliveryrecord",
            "view_deliveryrecord",
        )
        client_obj = Client.objects.create(name="History Client")
        delivery = DeliveryRecord.objects.create(
            client=client_obj,
            customer_name=client_obj.name,
            invoice_number="75638/244",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224", "notes": "New note"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)

        changes = {change.field_label: change for change in RecordChange.objects.all()}
        self.assertEqual(set(changes), {"Invoice number", "Notes"})
        invoice = changes["Invoice number"]
        self.assertEqual((invoice.old_value, invoice.new_value), ("75638/244", "75638/224"))
        self.assertEqual(invoice.changed_by, user)
        self.assertEqual(invoice.record_type, "delivery")
        self.assertEqual(invoice.record_id, delivery.pk)
        self.assertEqual(invoice.record_number, delivery.delivery_number)

        # Saving again with the same values changes nothing, so logs nothing.
        again = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224"},
            content_type="application/json",
        )
        self.assertEqual(again.status_code, 200)
        self.assertEqual(RecordChange.objects.count(), 2)

        history = self.client.get(
            "/api/stock/record-history/", {"type": "delivery", "id": delivery.pk}
        )
        self.assertEqual(history.status_code, 200)
        rows = history.json()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["changed_by_name"], user.get_username())
        self.assertEqual(
            {(row["field_label"], row["old_value"], row["new_value"]) for row in rows},
            {
                ("Invoice number", "75638/244", "75638/224"),
                ("Notes", "", "New note"),
            },
        )

        # History is per record, and the type is validated.
        other = self.client.get("/api/stock/record-history/", {"type": "delivery", "id": delivery.pk + 99})
        self.assertEqual(other.json(), [])
        self.assertEqual(
            self.client.get("/api/stock/record-history/", {"type": "nonsense", "id": 1}).status_code, 400
        )

    def test_every_record_type_logs_its_edits(self):
        user = self._user_with_permissions(
            "change_receivingrecord",
            "change_reservationrecord",
            "change_issuerecord",
            "change_repairrecord",
            "change_clientreturnrecord",
            "change_clientupgraderecord",
        )
        today = timezone.localdate()
        u740, u741 = Updater.objects.create(number="740"), Updater.objects.create(number="741")
        cases = [
            (
                "receiving",
                "/api/stock/receiving-records/",
                ReceivingRecord.objects.create(po_number="PO-1"),
                {"po_number": "PO-2"},
                ("Purchase Order #", "PO-1", "PO-2"),
            ),
            (
                "reservation",
                "/api/stock/reservations/",
                ReservationRecord.objects.create(reserved_for="Front Desk", reason="old reason"),
                {"reason": "new reason"},
                ("Reason", "old reason", "new reason"),
            ),
            (
                "issue",
                "/api/stock/issues/",
                IssueRecord.objects.create(issued_to="Field Tech", reason="old"),
                {"reason": "new"},
                ("Reason", "old", "new"),
            ),
            (
                "repair",
                "/api/stock/repairs/",
                RepairRecord.objects.create(repair_reason="Screen crack"),
                {"repair_reason": "Cracked glass"},
                ("Reason", "Screen crack", "Cracked glass"),
            ),
            (
                "client_return",
                "/api/stock/client-returns/",
                ClientReturnRecord.objects.create(
                    customer_name="Acme Co",
                    resolution=ClientReturnRecord.RESOLUTION_AVAILABLE,
                    reason="old",
                ),
                {"reason": "new"},
                ("Reason", "old", "new"),
            ),
            (
                "client_upgrade",
                "/api/stock/client-upgrades/",
                ClientUpgradeRecord.objects.create(client_name="Upgrade Co", updater=u740),
                {"updater": u741.pk},
                ("Updater", "740", "741"),
            ),
        ]
        self.client.force_login(user)

        for record_type, base_url, record, payload, expected in cases:
            response = self.client.patch(
                f"{base_url}{record.pk}/", payload, content_type="application/json"
            )
            self.assertEqual(response.status_code, 200, (record_type, response.content))
            change = RecordChange.objects.get(record_type=record_type, record_id=record.pk)
            self.assertEqual(
                (change.field_label, change.old_value, change.new_value), expected, record_type
            )
            self.assertEqual(change.changed_by, user, record_type)

    def test_delivery_api_edits_invoice_number(self):
        user = self._user_with_permissions(
            "change_deliveryrecord",
            "view_deliveryrecord",
        )
        client_obj = Client.objects.create(name="Invoice Client")
        delivery = DeliveryRecord.objects.create(
            client=client_obj,
            customer_name=client_obj.name,
            invoice_number="75638/244",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        self.assertEqual(delivery.invoice_number, "75638/224")
        self.assertEqual(response.json()["invoice_number"], "75638/224")

    def _reserved_unit_for_client(self, user, client_obj):
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for=client_obj.name,
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            reserved_for_client=client_obj,
            reserved_by=user,
        )
        item = ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        return unit, reservation, item

    def test_delivery_api_creates_delivery_from_client_reservation(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        client_obj = Client.objects.create(name="Reservation Client")
        unit, reservation, item = self._reserved_unit_for_client(user, client_obj)
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "customer_name": client_obj.name,
                "invoice_number": "INV-1",
                "delivery_date": str(timezone.localdate()),
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["from_reservation"], reservation.pk)
        self.assertEqual(response.json()["from_reservation_number"], reservation.reservation_number)
        reservation.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_DELIVERED)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.reservation_record, reservation)

        detail = self.client.get(f"/api/stock/reservations/{reservation.pk}/")
        self.assertEqual(detail.json()["status"], "delivered")
        self.assertEqual(
            detail.json()["delivery"]["delivery_number"],
            response.json()["delivery_number"],
        )

        # A delivered reservation can no longer be released.
        release = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Too late"},
            content_type="application/json",
        )
        self.assertEqual(release.status_code, 400)

    def test_delivery_from_reservation_rejects_partial_and_non_client_reservations(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        client_obj = Client.objects.create(name="Reservation Client")
        unit, reservation, _item = self._reserved_unit_for_client(user, client_obj)
        self.client.force_login(user)

        partial = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk, unit.pk + 999],
            },
            content_type="application/json",
        )
        self.assertEqual(partial.status_code, 400)

        reservation.reserved_for_type = ReservationRecord.TYPE_INTERNAL
        reservation.save(update_fields=("reserved_for_type",))
        internal = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(internal.status_code, 400)
        unit.refresh_from_db()
        reservation.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)

    def test_delivery_api_creates_new_client_from_name_input(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Coastal Retail Group",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        new_client = Client.objects.get(name="Coastal Retail Group")
        self.assertEqual(response.json()["client"], new_client.pk)

    def test_delivery_api_requires_add_delivery_permission_to_create(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_requires_view_delivery_permission_to_list(self):
        user = self._user_with_permissions("view_productunit")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/deliveries/")

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_returns_single_record_detail(self):
        user = self._user_with_permissions("view_deliveryrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Internal Department",
            notes="For staff handover",
            created_by=user,
        )
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Delivered with charger",
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/deliveries/{delivery.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], delivery.pk)
        self.assertEqual(response.json()["delivery_number"], delivery.delivery_number)
        self.assertEqual(response.json()["customer_name"], "Internal Department")
        self.assertEqual(response.json()["created_by_name"], user.username)
        self.assertEqual(response.json()["total_units"], 1)
        self.assertEqual(response.json()["items"][0]["product"], self.product.pk)
        self.assertEqual(response.json()["items"][0]["product_name"], "Canon laser printer")
        self.assertEqual(response.json()["items"][0]["product_sku"], "LAS-CAN-L100")
        self.assertEqual(response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(response.json()["items"][0]["product_unit_status"], ProductUnit.STATUS_SOLD)
        self.assertEqual(response.json()["items"][0]["product_unit_status_label"], "Sold")
        self.assertEqual(response.json()["items"][0]["notes"], "Delivered with charger")

    def test_delivery_api_updates_safe_header_fields_and_item_notes(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Old Customer",
            notes="Old notes",
            created_by=user,
        )
        item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Old item note",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {
                "customer_name": "New Customer",
                "delivery_date": "2026-07-05",
                "notes": "Updated notes",
                "delivery_number": "DLV-1999-9999",
                "created_by": None,
                "items": [
                    {
                        "id": item.pk,
                        "product": self.product.pk + 1000,
                        "product_unit": unit.pk + 1000,
                        "notes": "Updated item note",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.customer_name, "New Customer")
        self.assertEqual(str(delivery.delivery_date), "2026-07-05")
        self.assertEqual(delivery.notes, "Updated notes")
        self.assertNotEqual(delivery.delivery_number, "DLV-1999-9999")
        self.assertEqual(delivery.created_by, user)
        self.assertEqual(item.product, self.product)
        self.assertEqual(item.product_unit, unit)
        self.assertEqual(item.notes, "Updated item note")
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(str(unit.sold_date), "2026-07-05")

    def test_delivery_api_cancels_when_linked_units_are_untouched_sold_units(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Cancel Customer",
            created_by=user,
        )
        item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "Wrong unit selected"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_CANCELLED)
        self.assertEqual(delivery.cancel_reason, "Wrong unit selected")
        self.assertEqual(delivery.cancelled_by, user)
        self.assertIsNotNone(delivery.cancelled_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertIsNone(unit.sold_date)
        self.assertTrue(unit.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERY_CANCELLED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reason, "Wrong unit selected")
        self.assertEqual(movement.performed_by, user)

    def test_delivery_api_blocks_cancel_when_linked_unit_is_no_longer_sold(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(customer_name="Cancel Customer")
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "Wrong unit selected"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        delivery.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_DELIVERY_CANCELLED,
            ).exists()
        )

    def test_delivery_api_cancel_requires_product_unit_change_permission(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(customer_name="Cancel Customer")
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "No product unit permission"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_detail_requires_view_delivery_permission(self):
        user = self._user_with_permissions("view_productunit")
        user.groups.clear()
        delivery = DeliveryRecord.objects.create(customer_name="Internal Department")
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/deliveries/{delivery.pk}/")

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_rejects_unavailable_units(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-RESERVED")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)

    def test_delivery_api_rejects_issued_units_directly(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)

    def test_delivery_service_rejects_units_that_are_not_available(self):
        from django.core.exceptions import ValidationError

        from .services import create_delivery_record

        unit = ProductUnit.objects.get(serial_number="API-RESERVED")

        with self.assertRaises(ValidationError):
            create_delivery_record(
                unit_ids=[unit.pk],
                customer_name="Internal Department",
            )

        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertFalse(DeliveryRecord.objects.exists())
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_DELIVERED,
            ).exists()
        )

    def test_client_return_api_moves_sold_delivery_unit_to_available(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "reason": "Returned after replacement",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "notes": "Checked at counter",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        delivery.refresh_from_db()
        delivery_item.refresh_from_db()
        client_return = ClientReturnRecord.objects.get(pk=response.json()["id"])
        item = ClientReturnItem.objects.get(client_return=client_return, product_unit=unit)
        self.assertEqual(response.json()["return_number"][:9], f"RET-{timezone.localdate().year}-")
        self.assertEqual(client_return.delivery, delivery)
        self.assertEqual(client_return.customer_name, "Retail Client")
        self.assertEqual(client_return.client, delivery.client)
        self.assertEqual(client_return.received_by, user)
        self.assertEqual(client_return.total_units, 1)
        self.assertEqual(item.delivery_item, delivery_item)
        self.assertEqual(item.product, self.product)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertIsNone(unit.sold_date)
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertTrue(delivery_item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.delivery_record, delivery)
        self.assertEqual(movement.client_return_record, client_return)
        self.assertEqual(movement.performed_by, user)

    def test_client_return_api_derives_client_and_never_creates_one(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "client_name_input": "Harbor Logistics LLC",
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["client_id"], delivery.client_id)
        self.assertFalse(Client.objects.filter(name="Harbor Logistics LLC").exists())

    # ---- Client Return / warranty repair flow ----

    def _flow_user(self):
        return self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "view_repairrecord",
            "add_repairrecord",
            "change_repairrecord",
            "view_deliveryrecord",
            "add_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )

    def _post_return(self, unit_ids, resolution=ProductUnit.STATUS_AVAILABLE, **extra):
        return self.client.post(
            "/api/stock/client-returns/",
            {"resolution": resolution, "unit_ids": unit_ids, **extra},
            content_type="application/json",
        )

    def _warranty_repair(self):
        """A sold unit returned to repair, with its repair record."""
        unit, delivery, _item = self._sold_unit_with_delivery()
        response = self._post_return(
            [unit.pk], ProductUnit.STATUS_REPAIR, repair_vendor=self.supplier.pk
        )
        self.assertEqual(response.status_code, 201, response.content)
        return unit, delivery, RepairRecord.objects.get(
            client_return_id=response.json()["id"]
        )

    def _resolve_repair(self, repair, resolution):
        return self.client.post(
            f"/api/stock/repairs/{repair.pk}/resolve/",
            {"resolution": resolution, "resolution_notes": "Checked"},
            content_type="application/json",
        )

    def test_delivery_api_requires_a_client_record(self):
        user = self._flow_user()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {"customer_name": "Free text only", "unit_ids": [unit.pk]},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(DeliveryRecord.objects.exists())

    def test_client_return_rejects_non_sold_unit(self):
        self.client.force_login(self._flow_user())
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(ClientReturnRecord.objects.exists())

    def test_client_return_rejects_delivery_without_client(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery(with_client=False)

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn(
            "This delivery has no client. Fix the delivery's client first.",
            str(response.json()),
        )
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_client_return_rejects_units_from_different_clients(self):
        self.client.force_login(self._flow_user())
        ProductUnit.objects.create(product=self.product, serial_number="API-SECOND")
        unit_a, _d1, _i1 = self._sold_unit_with_delivery(customer_name="Client A")
        unit_b, _d2, _i2 = self._sold_unit_with_delivery(
            serial_number="API-SECOND", customer_name="Client B"
        )

        response = self._post_return([unit_a.pk, unit_b.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("different clients", str(response.json()))
        self.assertFalse(ClientReturnRecord.objects.exists())

    def test_client_return_rejects_client_that_does_not_match_latest_delivery(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery(customer_name="Client A")
        other = Client.objects.create(name="Client B")

        response = self._post_return([unit.pk], client=other.pk)

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("must match", str(response.json()))
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_client_return_to_repair_requires_a_vendor(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery()

        response = self._post_return([unit.pk], ProductUnit.STATUS_REPAIR)

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("repair_vendor", response.json())
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(RepairRecord.objects.exists())

    def test_client_return_to_available_does_not_need_a_vendor(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery()

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 201, response.content)

    def test_repair_return_to_original_client_creates_warranty_delivery(self):
        self.client.force_login(self._flow_user())
        unit, original_delivery, repair = self._warranty_repair()
        self.assertEqual(repair.vendor, self.supplier)
        self.assertEqual(repair.source_client, original_delivery.client)

        response = self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)
        self.assertTrue(warranty.is_warranty_return)
        self.assertEqual(warranty.client, original_delivery.client)
        self.assertEqual(warranty.invoice_number, "")
        self.assertEqual(warranty.status, DeliveryRecord.STATUS_COMPLETED)
        line = warranty.items.get()
        self.assertEqual(line.product_unit, unit)
        self.assertEqual(line.sale_price, 0)
        movement = StockMovement.objects.get(
            product_unit=unit, movement_type=StockMovement.TYPE_REPAIR_RETURNED_TO_CLIENT
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.delivery_record, warranty)
        self.assertEqual(movement.repair_record, repair)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit, to_status=ProductUnit.STATUS_AVAILABLE
            ).exists()
        )
        detail = self.client.get(f"/api/stock/repairs/{repair.pk}/").json()
        self.assertEqual(detail["return_delivery_number"], warranty.delivery_number)

    def test_repair_return_to_stock_ends_available_without_a_delivery(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, repair = self._warranty_repair()

        response = self._resolve_repair(repair, ProductUnit.STATUS_AVAILABLE)

        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(DeliveryRecord.objects.filter(from_repair=repair).exists())

    def test_return_to_client_is_only_offered_for_repairs_from_a_client_return(self):
        self.client.force_login(self._flow_user())
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        response = self.client.post(
            "/api/stock/repairs/",
            {"repair_reason": "Bench test", "vendor": self.supplier.pk, "unit_ids": [unit.pk]},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get()

        response = self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(response.status_code, 400, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)

    def test_warranty_return_delivery_cannot_be_cancelled(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)

        response = self.client.post(
            f"/api/stock/deliveries/{warranty.pk}/cancel/",
            {"cancel_reason": "Mistake"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        warranty.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(warranty.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_unit_with_two_delivery_lines_uses_the_latest_for_guards_and_returns(self):
        self.client.force_login(self._flow_user())
        unit, original_delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)

        self.assertEqual(unit.delivery_items.count(), 2)
        # The original sale is now history: it can no longer be cancelled/corrected.
        cancel = self.client.post(
            f"/api/stock/deliveries/{original_delivery.pk}/cancel/",
            {"cancel_reason": "Too late"},
            content_type="application/json",
        )
        self.assertEqual(cancel.status_code, 400, cancel.content)
        correction = self.client.patch(
            f"/api/stock/deliveries/{original_delivery.pk}/",
            {"delivery_date": "2026-01-01"},
            content_type="application/json",
        )
        self.assertEqual(correction.status_code, 400, correction.content)
        # The unit is sold again under the newer line, so it can be returned again.
        listing = self.client.get(
            "/api/stock/client-returns/returnable-units/", {"q": unit.serial_number}
        ).json()
        self.assertEqual(listing[0]["delivery_number"], warranty.delivery_number)
        self.assertEqual(listing[0]["blocked_reason"], "")
        second = self._post_return([unit.pk])
        self.assertEqual(second.status_code, 201, second.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)

    def test_warranty_returns_are_not_counted_as_deliveries(self):
        self.client.force_login(self._flow_user())
        _unit, _delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(DeliveryRecord.objects.count(), 2)
        self.assertEqual(delivery_record_count(), 1)

    def test_client_return_api_does_not_persist_new_client_on_save_failure(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        # An available (never-sold) unit -- client_return_record requires an active
        # sold unit, so this fails inside the service function after the new
        # client would otherwise have been created.
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "client_name_input": "Rollback Client Co",
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(Client.objects.filter(name="Rollback Client Co").exists())

    def test_client_return_api_moves_sold_delivery_unit_to_repair(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "reason": "Needs testing",
                "resolution": ProductUnit.STATUS_REPAIR,
                "repair_vendor": self.supplier.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertIsNone(unit.sold_date)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_REPAIR,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_REPAIR)
        repair = RepairRecord.objects.get(client_return__items__product_unit=unit)
        self.assertEqual(repair.vendor, self.supplier)
        self.assertEqual(repair.source, RepairRecord.SOURCE_CLIENT_RETURN)
        self.assertEqual(repair.source_client, delivery.client)

    def test_client_return_to_repair_can_create_a_new_supplier(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "resolution": ProductUnit.STATUS_REPAIR,
                "repair_vendor_name_input": "Brand New Repair Supplier",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get(client_return__items__product_unit=unit)
        self.assertEqual(repair.vendor.name, "Brand New Repair Supplier")

        # Sending to repair still needs a supplier one way or the other.
        from .serializers import ClientReturnRecordSerializer

        missing = ClientReturnRecordSerializer(
            data={
                "resolution": ProductUnit.STATUS_REPAIR,
                "unit_ids": [unit.pk],
            }
        )
        self.assertFalse(missing.is_valid())
        self.assertIn("repair_vendor", missing.errors)

    def test_client_return_api_rejects_units_without_active_completed_delivery_item(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(ClientReturnRecord.objects.exists())
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            ).exists()
        )

    def test_client_return_api_blocks_duplicate_or_changed_units(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        existing_return = ClientReturnRecord.objects.create(
            delivery=delivery,
            customer_name="Retail Client",
            resolution=ProductUnit.STATUS_AVAILABLE,
        )
        ClientReturnItem.objects.create(
            client_return=existing_return,
            delivery_item=delivery_item,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(ClientReturnRecord.objects.count(), 1)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            ).exists()
        )

    def test_client_return_api_permissions_are_explicit(self):
        no_view_user = self._user_with_permissions("view_productunit")
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)

        list_response = self.client.get("/api/stock/client-returns/")

        self.assertEqual(list_response.status_code, 403)

        create_user = User.objects.create_user(username="client-return-create", password="test-pass")
        create_user.user_permissions.add(
            Permission.objects.get(codename="view_clientreturnrecord"),
            Permission.objects.get(codename="add_clientreturnrecord"),
        )
        create_user.groups.clear()
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(create_user)

        create_response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(create_response.status_code, 403)

    def test_client_return_api_returns_list_detail_and_movement_history(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "view_stockmovement",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        client_return = ClientReturnRecord.objects.create(
            delivery=delivery,
            customer_name="Retail Client",
            received_from="Client Receiver",
            reason="Returned after replacement",
            resolution=ProductUnit.STATUS_AVAILABLE,
            received_by=user,
        )
        ClientReturnItem.objects.create(
            client_return=client_return,
            delivery_item=delivery_item,
            product=self.product,
            product_unit=unit,
        )
        StockMovement.objects.create(
            product=self.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            from_status=ProductUnit.STATUS_SOLD,
            to_status=ProductUnit.STATUS_AVAILABLE,
            performed_by=user,
            delivery_record=delivery,
            client_return_record=client_return,
            reference=client_return.return_number,
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/client-returns/", {"q": "Retail"})
        detail_response = self.client.get(f"/api/stock/client-returns/{client_return.pk}/")
        movements_response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(list_response.json()[0]["return_number"], client_return.return_number)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["delivery"], delivery.pk)
        self.assertEqual(detail_response.json()["delivery_number"], delivery.delivery_number)
        self.assertEqual(detail_response.json()["items"][0]["delivery_item"], delivery_item.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(movements_response.status_code, 200)
        self.assertEqual(
            movements_response.json()[0]["movement_type"],
            StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
        )
        self.assertEqual(movements_response.json()[0]["client_return"], client_return.pk)
        self.assertEqual(
            movements_response.json()[0]["client_return_number"],
            client_return.return_number,
        )

    def test_receiving_api_can_reserve_received_units_for_a_client(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "change_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
            "add_reservationrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "received_date": str(timezone.localdate()),
                "reserve_client_name_input": "Reserve On Receipt Client",
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 2,
                        "serial_numbers": ["RSV-RCV-1", "RSV-RCV-2"],
                        "cost": "55.00",
                    },
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        "serial_numbers": ["RSV-RCV-STOCK"],
                        "cost": "55.00",
                        "reserve": False,
                    },
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        reservation = ReservationRecord.objects.get(
            pk=response.json()["reservation"]["id"]
        )
        self.assertEqual(reservation.reserved_for, "Reserve On Receipt Client")
        self.assertEqual(reservation.reserved_for_type, ReservationRecord.TYPE_CLIENT)
        self.assertEqual(reservation.total_units, 2)
        statuses = dict(
            ProductUnit.objects.filter(
                serial_number__in=["RSV-RCV-1", "RSV-RCV-2", "RSV-RCV-STOCK"]
            ).values_list("serial_number", "status")
        )
        self.assertEqual(
            statuses,
            {
                "RSV-RCV-1": ProductUnit.STATUS_RESERVED,
                "RSV-RCV-2": ProductUnit.STATUS_RESERVED,
                "RSV-RCV-STOCK": ProductUnit.STATUS_AVAILABLE,
            },
        )
        self.assertTrue(
            StockMovement.objects.filter(
                product_unit__serial_number="RSV-RCV-1",
                movement_type=StockMovement.TYPE_RESERVED,
                reservation_record=reservation,
            ).exists()
        )

    def test_receiving_api_reserving_needs_reservation_permission(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "received_date": str(timezone.localdate()),
                "reserve_client_name_input": "No Permission Client",
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        "serial_numbers": ["RSV-NOPERM-1"],
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403, response.content)
        self.assertFalse(ProductUnit.objects.filter(serial_number="RSV-NOPERM-1").exists())

    def test_receiving_api_creates_supplier_record_and_stock_units(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "po_number": "PO-1001",
                "supplier_invoice_number": "INV-5001",
                "received_date": str(timezone.localdate()),
                "notes": "Supplier stock entry",
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 2,
                        "serial_numbers": ["API-RCV-1", "API-RCV-2"],
                        "cost": "55.00",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            response.json()["receiving_number"][:9],
            f"RCV-{timezone.localdate().year}-",
        )
        self.assertEqual(response.json()["supplier"], self.supplier.pk)
        self.assertEqual(response.json()["po_number"], "PO-1001")
        self.assertEqual(response.json()["supplier_invoice_number"], "INV-5001")
        self.assertEqual(response.json()["total_quantity"], 2)
        self.assertEqual(len(response.json()["items"]), 2)
        self.assertEqual(
            ProductUnit.objects.filter(
                serial_number__in=["API-RCV-1", "API-RCV-2"],
            ).count(),
            2,
        )

    def test_receiving_api_creates_new_supplier_from_name_input(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier_name_input": "Metro Hardware Supply",
                "received_date": str(timezone.localdate()),
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        "serial_numbers": ["API-RCV-NEWSUP-1"],
                        "cost": "40.00",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        new_supplier = Supplier.objects.get(name="Metro Hardware Supply")
        self.assertEqual(response.json()["supplier"], new_supplier.pk)

    def test_receiving_api_does_not_persist_new_supplier_on_save_failure(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier_name_input": "Rollback Supplier Co",
                "received_date": str(timezone.localdate()),
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        # Existing serial number -- forces _create_receiving_item to
                        # fail after the new supplier would otherwise be created.
                        "serial_numbers": ["API-AVAILABLE"],
                        "cost": "40.00",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(Supplier.objects.filter(name="Rollback Supplier Co").exists())

    def test_receiving_api_creates_manual_quantity_without_supplier_or_units(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "received_date": str(timezone.localdate()),
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 4,
                        "cost": "0.00",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertIsNone(response.json()["supplier"])
        self.assertEqual(response.json()["total_quantity"], 4)
        self.assertEqual(response.json()["items"][0]["product"], self.product.pk)
        self.assertIsNone(response.json()["items"][0]["product_unit"])

    def test_receiving_api_idempotency_key_prevents_duplicate_on_retry(self):
        # Manual-quantity lines create no ProductUnit rows, so there's no
        # serial-number collision to catch a double-submit the way there is
        # for serialized receiving -- idempotency_key is the only guard.
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)
        payload = {
            "received_date": str(timezone.localdate()),
            "idempotency_key": "retry-key-1",
            "item_inputs": [
                {
                    "product": self.product.pk,
                    "quantity": 4,
                    "cost": "0.00",
                }
            ],
        }

        first_response = self.client.post(
            "/api/stock/receiving-records/", payload, content_type="application/json"
        )
        second_response = self.client.post(
            "/api/stock/receiving-records/", payload, content_type="application/json"
        )

        self.assertEqual(first_response.status_code, 201, first_response.content)
        self.assertEqual(second_response.status_code, 201, second_response.content)
        self.assertEqual(first_response.json()["id"], second_response.json()["id"])
        self.assertEqual(ReceivingRecord.objects.count(), 1)
        self.assertEqual(ReceivingItem.objects.count(), 1)
        self.assertEqual(ReceivingRecord.objects.get().total_quantity, 4)

    def test_receiving_api_idempotency_key_does_not_block_distinct_submissions(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        def submit(key):
            return self.client.post(
                "/api/stock/receiving-records/",
                {
                    "received_date": str(timezone.localdate()),
                    "idempotency_key": key,
                    "item_inputs": [
                        {
                            "product": self.product.pk,
                            "quantity": 2,
                            "cost": "0.00",
                        }
                    ],
                },
                content_type="application/json",
            )

        first_response = submit("form-load-a")
        second_response = submit("form-load-b")

        self.assertEqual(first_response.status_code, 201, first_response.content)
        self.assertEqual(second_response.status_code, 201, second_response.content)
        self.assertNotEqual(first_response.json()["id"], second_response.json()["id"])
        self.assertEqual(ReceivingRecord.objects.count(), 2)

    def test_receiving_api_returns_single_record_detail(self):
        user = self._user_with_permissions("view_receivingrecord")

        receiving = ReceivingRecord.objects.create(
            supplier=self.supplier,
            po_number="PO-DETAIL-1",
            supplier_invoice_number="INV-DETAIL-1",
            notes="Detail note",
            created_by=user,
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            product_unit=unit,
            quantity=1,
            serial_number="API-AVAILABLE",
            cost="50.00",
            notes="Line note",
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/receiving-records/{receiving.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], receiving.pk)
        self.assertEqual(response.json()["receiving_number"], receiving.receiving_number)
        self.assertEqual(response.json()["supplier_name"], self.supplier.name)
        self.assertEqual(response.json()["po_number"], "PO-DETAIL-1")
        self.assertEqual(response.json()["supplier_invoice_number"], "INV-DETAIL-1")
        self.assertEqual(response.json()["notes"], "Detail note")
        self.assertEqual(response.json()["created_by_name"], user.username)
        self.assertEqual(response.json()["total_quantity"], 1)
        self.assertEqual(response.json()["items"][0]["product_name"], str(self.product))
        self.assertEqual(response.json()["items"][0]["product_unit_serial_number"], "API-AVAILABLE")
        self.assertEqual(response.json()["items"][0]["cost"], "50.00")

    def test_receiving_api_updates_safe_header_and_line_metadata_only(self):
        other_supplier = Supplier.objects.create(name="Metro Hardware")
        user = self._user_with_permissions(
            "view_receivingrecord",
            "change_receivingrecord",
        )
        receiving = ReceivingRecord.objects.create(
            supplier=self.supplier,
            po_number="OLD-PO",
            supplier_invoice_number="OLD-INV",
            notes="Old notes",
            created_by=user,
        )
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="EDIT-SAFE-1",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=self.supplier,
            cost="10.00",
            purchase_date=timezone.localdate(),
        )
        item = ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            product_unit=unit,
            quantity=1,
            serial_number="EDIT-SAFE-1",
            cost="10.00",
            notes="Old line note",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/receiving-records/{receiving.pk}/",
            {
                "supplier": other_supplier.pk,
                "po_number": "NEW-PO",
                "supplier_invoice_number": "NEW-INV",
                "received_date": "2026-07-05",
                "notes": "Updated header",
                "receiving_number": "RCV-1999-9999",
                "created_by": None,
                "items": [
                    {
                        "id": item.pk,
                        "product": self.product.pk + 1000,
                        "quantity": 99,
                        "serial_number": "DO-NOT-EDIT",
                        "cost": "25.50",
                        "notes": "Updated line note",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        receiving.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(receiving.supplier, other_supplier)
        self.assertEqual(receiving.po_number, "NEW-PO")
        self.assertEqual(receiving.supplier_invoice_number, "NEW-INV")
        self.assertEqual(str(receiving.received_date), "2026-07-05")
        self.assertEqual(receiving.notes, "Updated header")
        self.assertNotEqual(receiving.receiving_number, "RCV-1999-9999")
        self.assertEqual(receiving.created_by, user)
        self.assertEqual(item.product, self.product)
        self.assertEqual(item.quantity, 1)
        self.assertEqual(item.serial_number, "EDIT-SAFE-1")
        self.assertEqual(item.cost, 25.50)
        self.assertEqual(item.notes, "Updated line note")
        self.assertEqual(unit.supplier, other_supplier)
        self.assertEqual(str(unit.purchase_date), "2026-07-05")
        self.assertEqual(unit.cost, 25.50)

    def test_receiving_api_cancels_when_linked_units_are_available(self):
        user = self._user_with_permissions(
            "view_receivingrecord",
            "change_receivingrecord",
            "change_productunit",
        )
        receiving = ReceivingRecord.objects.create(
            supplier=self.supplier,
            created_by=user,
        )
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="CANCEL-RCV-1",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=self.supplier,
            isactive=True,
        )
        item = ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            product_unit=unit,
            quantity=1,
            serial_number=unit.serial_number,
            cost="11.00",
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/receiving-records/{receiving.pk}/cancel/",
            {"cancel_reason": "Wrong serial entered"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        receiving.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(receiving.status, ReceivingRecord.STATUS_CANCELLED)
        self.assertFalse(receiving.isactive)
        self.assertEqual(receiving.cancel_reason, "Wrong serial entered")
        self.assertEqual(receiving.cancelled_by, user)
        self.assertIsNotNone(receiving.cancelled_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_INACTIVE)
        self.assertFalse(unit.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RECEIVING_CANCELLED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_INACTIVE)
        self.assertEqual(movement.reason, "Wrong serial entered")
        self.assertEqual(movement.performed_by, user)

    def test_receiving_api_blocks_cancel_when_linked_unit_is_used(self):
        user = self._user_with_permissions(
            "view_receivingrecord",
            "change_receivingrecord",
            "change_productunit",
        )
        receiving = ReceivingRecord.objects.create(supplier=self.supplier)
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="USED-RCV-1",
            status=ProductUnit.STATUS_RESERVED,
            supplier=self.supplier,
            isactive=True,
        )
        ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            product_unit=unit,
            quantity=1,
            serial_number=unit.serial_number,
            cost="11.00",
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/receiving-records/{receiving.pk}/cancel/",
            {"cancel_reason": "Wrong serial entered"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        receiving.refresh_from_db()
        unit.refresh_from_db()
        self.assertTrue(receiving.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertTrue(unit.isactive)

    def test_receiving_api_change_requires_change_receiving_permission(self):
        user = self._user_with_permissions("view_receivingrecord")
        receiving = ReceivingRecord.objects.create(supplier=self.supplier)
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/receiving-records/{receiving.pk}/",
            {"notes": "No permission"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_receiving_api_cancel_requires_product_unit_change_permission(self):
        user = self._user_with_permissions(
            "view_receivingrecord",
            "change_receivingrecord",
        )
        receiving = ReceivingRecord.objects.create(supplier=self.supplier)
        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="PERM-CANCEL-1",
            status=ProductUnit.STATUS_AVAILABLE,
            supplier=self.supplier,
            isactive=True,
        )
        ReceivingItem.objects.create(
            receiving=receiving,
            product=self.product,
            product_unit=unit,
            quantity=1,
            serial_number=unit.serial_number,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/receiving-records/{receiving.pk}/cancel/",
            {"cancel_reason": "No unit permission"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_receiving_api_detail_requires_view_permission(self):
        user = self._user_with_permissions()
        user.groups.clear()
        from .models import ReceivingRecord

        receiving = ReceivingRecord.objects.create()
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/receiving-records/{receiving.pk}/")

        self.assertEqual(response.status_code, 403)

    def test_receiving_api_requires_add_permission_to_create(self):
        user = self._user_with_permissions("view_receivingrecord")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "item_inputs": [{"product": self.product.pk, "quantity": 1}],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_receiving_api_rejects_existing_serial_number(self):
        user = self._user_with_permissions(
            "view_productunit",
            "add_productunit",
            "view_receivingrecord",
            "add_receivingrecord",
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        "serial_numbers": ["API-AVAILABLE"],
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)

    def test_global_search_requires_minimum_query_length(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": "c"})

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["groups"], [])

    def test_global_search_matches_product_by_name_sku_and_barcode(self):
        user = self._user_with_permissions("view_product")
        self.client.force_login(user)

        for query in ("Canon", self.product.sku, "BAR-CANON-L100"):
            response = self.client.get("/api/stock/search/", {"q": query})
            self.assertEqual(response.status_code, 200, response.content)
            groups = {group["key"]: group for group in response.json()["groups"]}
            self.assertIn("products", groups, query)
            self.assertEqual(groups["products"]["count"], 1)
            self.assertEqual(groups["products"]["results"][0]["id"], self.product.pk)
            self.assertEqual(
                groups["products"]["results"][0]["href"],
                f"/inventory/products/{self.product.pk}/",
            )

    def test_global_search_omits_groups_the_user_cannot_view(self):
        # _user_with_permissions() only adds explicit permissions, but new
        # users auto-join the "Viewer" group (see accounts.signals) which
        # grants every view_* permission -- clear it here so this user
        # genuinely has only view_product, or the omission being tested
        # would never actually happen.
        user = self._user_with_permissions("view_product")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": "Gulf Networks"})

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["groups"], [])

    def test_global_search_covers_every_record_type_for_a_fully_permissioned_user(self):
        user = self._user_with_permissions(
            "view_supplier",
            "view_client",
            "view_receivingrecord",
            "view_deliveryrecord",
            "view_reservationrecord",
            "view_issuerecord",
            "view_repairrecord",
            "view_removalrecord",
            "view_clientreturnrecord",
        )
        marker = "Zephyr9000"
        client_obj = Client.objects.create(name=f"{marker} Client")
        supplier_obj = Supplier.objects.create(name=f"{marker} Supplier")
        receiving = ReceivingRecord.objects.create(po_number=f"PO-{marker}")
        delivery = DeliveryRecord.objects.create(
            customer_name=f"{marker} Customer",
            invoice_number=f"INV-{marker}",
        )
        reservation = ReservationRecord.objects.create(reserved_for=f"{marker} Team")
        issue = IssueRecord.objects.create(issued_to=f"{marker} Tech")
        repair = RepairRecord.objects.create(repair_reason=f"{marker} diagnosis")
        removal = RemovalRecord.objects.create(
            reason=RemovalRecord.REASON_OTHER,
            notes=f"{marker} notes",
        )
        client_return = ClientReturnRecord.objects.create(
            customer_name=f"{marker} Customer",
            received_from=f"{marker} Person",
        )
        self.client.force_login(user)

        response = self.client.get("/api/stock/search/", {"q": marker})

        self.assertEqual(response.status_code, 200, response.content)
        groups = {group["key"]: group for group in response.json()["groups"]}
        self.assertNotIn("products", groups)
        self.assertEqual(groups["clients"]["results"][0]["id"], client_obj.pk)
        self.assertEqual(groups["suppliers"]["results"][0]["id"], supplier_obj.pk)
        self.assertEqual(groups["receiving_records"]["results"][0]["id"], receiving.pk)
        self.assertEqual(groups["delivery_records"]["results"][0]["id"], delivery.pk)
        self.assertEqual(groups["reservations"]["results"][0]["id"], reservation.pk)
        self.assertEqual(groups["temporary_assignments"]["results"][0]["id"], issue.pk)
        self.assertEqual(groups["repairs"]["results"][0]["id"], repair.pk)
        self.assertEqual(groups["removals"]["results"][0]["id"], removal.pk)
        self.assertEqual(groups["client_returns"]["results"][0]["id"], client_return.pk)

    def test_removal_api_creates_record_and_marks_units_removed(self):
        user = self._user_with_permissions(
            "view_removalrecord",
            "add_removalrecord",
            "change_productunit",
        )
        available_unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        reserved_unit = ProductUnit.objects.get(serial_number="API-RESERVED")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/removals/",
            {
                "reason": "damaged",
                "removal_date": str(timezone.localdate()),
                "notes": "Cracked housing found during audit",
                "unit_ids": [available_unit.pk, reserved_unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            response.json()["removal_number"][:9],
            f"RMV-{timezone.localdate().year}-",
        )
        self.assertEqual(response.json()["reason_label"], "Damaged")
        self.assertEqual(response.json()["total_units"], 2)
        available_unit.refresh_from_db()
        reserved_unit.refresh_from_db()
        self.assertEqual(available_unit.status, ProductUnit.STATUS_REMOVED)
        self.assertEqual(reserved_unit.status, ProductUnit.STATUS_REMOVED)
        movement = StockMovement.objects.get(
            product_unit=available_unit,
            movement_type=StockMovement.TYPE_REMOVED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_REMOVED)
        self.assertEqual(movement.performed_by, user)

    def test_removal_api_rejects_sold_or_already_removed_units(self):
        user = self._user_with_permissions(
            "view_removalrecord",
            "add_removalrecord",
            "change_productunit",
        )
        ineligible_units = [
            ProductUnit.objects.create(
                product=self.product,
                serial_number="RMV-API-SOLD",
                status=ProductUnit.STATUS_SOLD,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="RMV-API-REMOVED",
                status=ProductUnit.STATUS_REMOVED,
                isactive=True,
            ),
        ]
        self.client.force_login(user)

        for unit in ineligible_units:
            response = self.client.post(
                "/api/stock/removals/",
                {
                    "reason": "lost",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(RemovalRecord.objects.count(), 0)

    def test_removal_api_requires_add_removal_permission_to_create(self):
        user = self._user_with_permissions("view_removalrecord", "change_productunit")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/removals/",
            {"reason": "damaged", "unit_ids": [unit.pk]},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_removal_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_removalrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        removal = RemovalRecord.objects.create(
            reason=RemovalRecord.REASON_STOLEN,
            notes="Reported missing from storage",
        )
        RemovalItem.objects.create(removal=removal, product=self.product, product_unit=unit)
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/removals/", {"q": "Stolen"})
        detail_response = self.client.get(f"/api/stock/removals/{removal.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["removal_number"], removal.removal_number)
        self.assertEqual(detail_response.json()["reason_label"], "Stolen")
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)

    def test_removal_api_requires_view_permission(self):
        user = User.objects.create_user(username="no-removal-perm", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/removals/")

        self.assertEqual(response.status_code, 403)

    def test_product_units_api_exclude_status_filters_out_multiple_statuses(self):
        user = self._user_with_permissions("view_productunit")
        removed_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-EXCLUDE-REMOVED",
            status=ProductUnit.STATUS_REMOVED,
            isactive=True,
        )
        sold_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-EXCLUDE-SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        self.client.force_login(user)

        response = self.client.get(
            "/api/stock/product-units/",
            {"exclude_status": "sold,removed"},
        )

        self.assertEqual(response.status_code, 200)
        returned_ids = {unit["id"] for unit in response.json()}
        self.assertNotIn(removed_unit.pk, returned_ids)
        self.assertNotIn(sold_unit.pk, returned_ids)
        self.assertIn(
            ProductUnit.objects.get(serial_number="API-AVAILABLE").pk,
            returned_ids,
        )


class ModuleDashboardTests(TestCase):
    """Command Center module cards and Needs Attention rows (apps/core/dashboard.py)."""

    def _user(self, *codenames):
        user = User.objects.create_user(username=f"dash-{len(codenames)}-{'-'.join(codenames)}"[:150], password="test-pass")
        user.groups.clear()
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        return User.objects.get(pk=user.pk)

    def test_user_without_permissions_sees_nothing(self):
        RepairRecord.objects.create(repair_reason="No supplier yet")

        self.assertEqual(build_dashboard(self._user()), {"attention": [], "sections": []})

    def test_rows_and_numbers_follow_each_record_permission(self):
        today = timezone.localdate()
        RepairRecord.objects.create(repair_reason="No supplier yet", repair_date=today)
        IssueRecord.objects.create(issued_to="Field Tech", expected_return_date=today - timedelta(days=1))

        dashboard = build_dashboard(self._user("view_repairrecord"))

        self.assertEqual([item["key"] for item in dashboard["attention"]], ["repairs_without_supplier"])
        self.assertEqual([section["key"] for section in dashboard["sections"]], ["operations"])
        operations = dashboard["sections"][0]
        self.assertEqual([stat["label"] for stat in operations["stats"]], ["Open repairs"])
        # No Operations page access: the card has no "Open Operations" link.
        self.assertIsNone(operations["href"])

    def test_red_rows_come_first_and_link_to_the_matching_rows(self):
        today = timezone.localdate()
        RepairRecord.objects.create(repair_reason="Old repair", repair_date=today - timedelta(days=45))
        ClientUpgradeRecord.objects.create(
            client_name="Upgrade Co", upgrade_date=today - timedelta(days=1)
        )

        dashboard = build_dashboard(self._user("view_repairrecord", "view_clientupgraderecord"))
        rows = {item["key"]: item for item in dashboard["attention"]}

        self.assertEqual(dashboard["attention"][0]["key"], "overdue_client_upgrades")
        self.assertEqual(rows["overdue_client_upgrades"]["href"], "/operations/upgrades/?filter=overdue")
        self.assertEqual(rows["overdue_client_upgrades"]["label"], "client upgrade is past its planned date")
        self.assertEqual(rows["long_open_repairs"]["href"], "/operations/repairs/")
        self.assertEqual(rows["repairs_without_supplier"]["href"], "/operations/pending/")

    def test_stock_card_keeps_the_old_dashboard_numbers(self):
        category = Category.objects.create(name="Printers")
        brand = Brand.objects.create(brandname="Zebra")
        model = ProductModel.objects.create(brand=brand, modelname="ZD220")
        Product.objects.create(descript="Zebra label printer", category=category, model=model)

        dashboard = build_dashboard(self._user("view_product"))
        stock = dashboard["sections"][0]
        stats = {stat["label"]: stat for stat in stock["stats"]}

        self.assertEqual(stock["key"], "stock")
        self.assertEqual(stats["Products"]["value"], 1)
        self.assertEqual(stats["Out of stock"]["value"], 1)
        self.assertEqual(stats["Out of stock"]["href"], "/inventory/?stock=out")
        self.assertEqual([bar["status"] for bar in stock["bars"]], ["reserved", "issued", "repair"])
        self.assertEqual(dashboard["attention"][0]["key"], "out_of_stock")

    def test_dashboard_is_built_only_for_the_command_center(self):
        self.client.force_login(self._user("view_product"))

        self.assertIsNotNone(self.client.get("/").context["initial_data"]["dashboard"])
        self.assertIsNotNone(self.client.get("/api/command-center/").json()["dashboard"])
        self.assertIsNone(self.client.get("/inventory/").context["initial_data"]["dashboard"])
        # The Operations page shows its own open work and per-workflow counts.
        self.assertIsNotNone(self.client.get("/operations/").context["initial_data"]["dashboard"])

    def test_stats_and_rows_carry_stable_keys_for_other_pages(self):
        RepairRecord.objects.create(repair_reason="No supplier yet")

        dashboard = build_dashboard(self._user("view_repairrecord"))

        self.assertEqual(dashboard["sections"][0]["stats"][0]["key"], "open_repairs")
        self.assertEqual(dashboard["attention"][0]["module"], "operations")

    def test_command_center_renders_the_module_dashboard(self):
        app_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        command_center_source = app_source[
            app_source.index("function CommandCenter"):
            app_source.index("function SettingsPage")
        ]

        self.assertIn("<NeedsAttention", command_center_source)
        self.assertIn("<ModuleSummaryCards", command_center_source)
        self.assertNotIn("<StockStatusChart", command_center_source)
        self.assertNotIn("<Overview", command_center_source)


class InventoryUnitLocationTests(TestCase):
    """Inventory > Stock Units: GET product-units/?with_location=1 says where each unit is."""

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript="Dell Latitude", category=category, model=model)
        user = User.objects.create_user(username="units-viewer", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        self.client.force_login(user)

    def _unit(self, serial, status):
        return ProductUnit.objects.create(product=self.product, serial_number=serial, status=status)

    def test_each_status_says_where_the_unit_is_and_links_to_its_record(self):
        self._unit("IN-STOCK", ProductUnit.STATUS_AVAILABLE)
        reserved = self._unit("HELD", ProductUnit.STATUS_RESERVED)
        reservation = ReservationRecord.objects.create(reserved_for="Acme Bank")
        ReservationItem.objects.create(reservation=reservation, product=self.product, product_unit=reserved)
        at_repair = self._unit("AT-REPAIR", ProductUnit.STATUS_REPAIR)
        repair = RepairRecord.objects.create(repair_reason="Screen", vendor=Supplier.objects.create(name="Fix Co"))
        RepairItem.objects.create(repair=repair, product=self.product, product_unit=at_repair)

        response = self.client.get("/api/stock/product-units/?with_location=1")
        rows = {row["serial_number"]: row for row in response.json()}

        self.assertEqual(rows["IN-STOCK"]["location"], {"text": "In stock", "href": ""})
        self.assertEqual(rows["HELD"]["location"]["text"], "Reserved for Acme Bank")
        self.assertEqual(rows["HELD"]["location"]["href"], f"/operations/reservations/{reservation.pk}/")
        self.assertEqual(rows["AT-REPAIR"]["location"]["text"], "At Fix Co")
        self.assertEqual(rows["AT-REPAIR"]["location"]["href"], f"/operations/repairs/{repair.pk}/")

    def test_plain_unit_list_is_unchanged(self):
        self._unit("IN-STOCK", ProductUnit.STATUS_AVAILABLE)

        row = self.client.get("/api/stock/product-units/").json()[0]

        self.assertNotIn("location", row)


class WriteEndpointPermissionMatrixTests(TestCase):
    """Every write route in api_urls.py refuses Viewer, and the record-permission +
    CHANGE_PRODUCT_UNIT pairing (CLAUDE.md convention 2) holds on unit-mutating routes."""

    WRITE_METHODS = ("post", "put", "patch", "delete")

    # (path, record permission) for routes that also mutate units and so need both.
    PAIRED = [
        ("deliveries/", "add_deliveryrecord"),
        ("deliveries/1/cancel/", "change_deliveryrecord"),
        ("reservations/", "add_reservationrecord"),
        ("reservations/1/release/", "change_reservationrecord"),
        ("reservations/1/cancel/", "change_reservationrecord"),
        ("issues/", "add_issuerecord"),
        ("issues/1/return/", "change_issuerecord"),
        ("repairs/", "add_repairrecord"),
        ("repairs/1/resolve/", "change_repairrecord"),
        ("removals/", "add_removalrecord"),
        ("client-returns/", "add_clientreturnrecord"),
        ("client-returns/1/cancel/", "change_clientreturnrecord"),
    ]

    def _write_routes(self):
        from django.urls import get_resolver
        from rest_framework.views import APIView

        routes = []
        for pattern in get_resolver().url_patterns:
            if "api/stock" not in str(pattern.pattern):
                continue
            for sub in pattern.url_patterns:
                view_class = getattr(sub.callback, "view_class", None) or sub.callback.cls
                assert issubclass(view_class, APIView)
                allowed = [m for m in self.WRITE_METHODS if m in view_class.http_method_names and hasattr(view_class, m)]
                path = str(sub.pattern).replace("<int:pk>", "1")
                for method in allowed:
                    routes.append((method, "/api/stock/" + path))
        return routes

    def _user(self, name, *codenames):
        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        return user

    def test_viewer_is_refused_on_every_write_route(self):
        from apps.stock.roles import prepare_bimpos_groups

        prepare_bimpos_groups()
        viewer = User.objects.create_user(username="matrix-viewer", password="test-pass")
        viewer.groups.set(Group.objects.filter(name="Viewer"))
        self.client.force_login(viewer)

        routes = self._write_routes()
        self.assertGreater(len(routes), 25)
        for method, url in routes:
            response = getattr(self.client, method)(url, {}, content_type="application/json")
            self.assertEqual(response.status_code, 403, f"{method.upper()} {url} -> {response.status_code}")

    def test_unauthenticated_is_refused_on_every_write_route(self):
        for method, url in self._write_routes():
            response = getattr(self.client, method)(url, {}, content_type="application/json")
            self.assertIn(response.status_code, (401, 403), f"{method.upper()} {url}")

    def test_unit_mutating_routes_need_both_permissions(self):
        for index, (path, record_perm) in enumerate(self.PAIRED):
            url = "/api/stock/" + path
            method = "post"
            record_only = self._user(f"rec-only-{index}", record_perm)
            unit_only = self._user(f"unit-only-{index}", "change_productunit")
            for user in (record_only, unit_only):
                self.client.force_login(user)
                response = self.client.post(url, {}, content_type="application/json")
                self.assertEqual(response.status_code, 403, f"{method.upper()} {url} as {user.username}")

    def test_signatures_need_signature_permission_plus_record_view_not_unit_change(self):
        url = "/api/stock/signatures/"
        unit_only = self._user("sig-unit-only", "change_productunit")
        self.client.force_login(unit_only)
        self.assertEqual(self.client.post(url, {}, content_type="application/json").status_code, 403)
        signer = self._user("sig-signer", "add_recordsignature", "view_deliveryrecord")
        self.client.force_login(signer)
        self.assertEqual(self.client.post(url, {}, content_type="application/json").status_code, 400)


class HeaderEditAtomicityTests(TestCase):
    """Header edits and their RecordChange rows are one transaction: if logging the
    change fails, the header edit is rolled back too."""

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript="Dell Latitude", category=category, model=model)

    def _unit(self, serial):
        return ProductUnit.objects.create(
            product=self.product, serial_number=serial, status=ProductUnit.STATUS_AVAILABLE
        )

    def test_failed_change_log_rolls_back_reservation_header_edit(self):
        from apps.stock import services

        reservation = services.create_reservation_record(
            unit_ids=[self._unit("ATOM-R1").pk],
            reserved_for_type="internal",
            internal_name_input="Alex",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_reservation_record_header(reservation, reason="Edited reason")

        reservation.refresh_from_db()
        self.assertEqual(reservation.reason, "Original reason")
        self.assertFalse(RecordChange.objects.exists())

    def test_failed_change_log_rolls_back_issue_header_edit(self):
        from apps.stock import services

        issue = services.create_issue_record(
            unit_ids=[self._unit("ATOM-I1").pk],
            assigned_to_name_input="Alex",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_issue_record_header(issue, reason="Edited reason")

        issue.refresh_from_db()
        self.assertEqual(issue.reason, "Original reason")

    def test_failed_change_log_rolls_back_repair_header_edit(self):
        from apps.stock import services

        repair = services.create_repair_record(
            unit_ids=[self._unit("ATOM-P1").pk],
            repair_reason="Original reason",
            vendor_name_input="First Vendor",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_repair_record_header(
                    repair, repair_reason="Edited reason", vendor_name_input="Second Vendor"
                )

        repair.refresh_from_db()
        self.assertEqual((repair.repair_reason, repair.vendor.name), ("Original reason", "First Vendor"))
        # The vendor typed into the edit is rolled back with it.
        self.assertFalse(Supplier.objects.filter(name="Second Vendor").exists())
        self.assertFalse(RecordChange.objects.exists())

    def test_failed_change_log_rolls_back_client_return_header_edit(self):
        from apps.stock import services

        unit = self._unit("ATOM-C1")
        services.create_delivery_record(unit_ids=[unit.pk], client_name_input="Acme")
        client_return = services.create_client_return_record(
            unit_ids=[unit.pk],
            resolution=ClientReturnRecord.RESOLUTION_AVAILABLE,
            received_from="Original person",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_client_return_record_header(
                    client_return, received_from="Edited person", reason="Edited reason"
                )

        client_return.refresh_from_db()
        self.assertEqual(
            (client_return.received_from, client_return.reason), ("Original person", "Original reason")
        )
        self.assertFalse(RecordChange.objects.exists())

    def test_every_update_service_is_atomic(self):
        import inspect
        from apps.stock import services

        for name, func in inspect.getmembers(services, inspect.isfunction):
            if name.startswith("update_"):
                self.assertTrue(
                    hasattr(func, "__wrapped__"),
                    f"services.{name} must be wrapped in @transaction.atomic",
                )


class LimitedPermissionVisibilityTests(TestCase):
    """Global search and Recent Activity only return the record types the user may view."""

    TERM = "zqxterm"
    RECENT_TYPES = {"Delivery", "Reservation", "Assignment", "Repair"}

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript=f"Dell {self.TERM}", category=category, model=model)
        self.supplier = Supplier.objects.create(name=f"Supplier {self.TERM}")
        Client.objects.create(name=f"Client {self.TERM}")
        DeliveryRecord.objects.create(customer_name=f"Acme {self.TERM}", receiver_name="R", invoice_number=f"INV-{self.TERM}")
        ReservationRecord.objects.create(reserved_for=f"Acme {self.TERM}")
        IssueRecord.objects.create(issued_to=f"Acme {self.TERM}")
        RepairRecord.objects.create(repair_reason=f"Screen {self.TERM}", vendor=self.supplier)

    def _login(self, name, codenames=None, viewer=False, exclude=None):
        from apps.stock.roles import prepare_bimpos_groups

        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        if viewer:
            prepare_bimpos_groups()
            permissions = Permission.objects.filter(group__name="Viewer")
            if exclude:
                permissions = permissions.exclude(codename=exclude)
            user.user_permissions.set(permissions)
        if codenames:
            user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)

    def _search_keys(self):
        response = self.client.get(f"/api/stock/search/?q={self.TERM}")
        self.assertEqual(response.status_code, 200)
        return {group["key"] for group in response.json()["groups"]}

    def _recent_types(self):
        response = self.client.get("/api/stock/recent-activity/")
        self.assertEqual(response.status_code, 200)
        return {row["type"] for row in response.json()["results"]}

    def test_user_in_no_group_sees_nothing(self):
        self._login("nogroup")
        self.assertEqual(self._search_keys(), set())
        self.assertEqual(self._recent_types(), set())

    def test_user_only_sees_the_types_they_may_view(self):
        self._login("deliveries-only", ["view_deliveryrecord"])
        keys = self._search_keys()
        self.assertEqual(self._recent_types(), {"Delivery"})
        self.assertIn("delivery_records", keys)
        for leaked in ("products", "suppliers", "clients", "reservations", "temporary_assignments", "repairs"):
            self.assertNotIn(leaked, keys)

    def test_viewer_without_one_permission_does_not_see_that_type(self):
        self._login("viewer-minus-repair", viewer=True, exclude="view_repairrecord")
        self.assertNotIn("repairs", self._search_keys())
        recent = self._recent_types()
        self.assertNotIn("Repair", recent)
        self.assertIn("Assignment", recent)

    def test_full_viewer_sees_every_type(self):
        self._login("full-viewer", viewer=True)
        self.assertIn("repairs", self._search_keys())
        self.assertEqual(self._recent_types(), self.RECENT_TYPES)


class SearchStockCountTests(TestCase):
    """Product and group search results carry the available / in-stock counts and
    a link to the available units; the unit list can be limited to a group."""

    def setUp(self):
        category = Category.objects.create(name="Drawers")
        brand = Brand.objects.create(brandname="Posiflex")
        self.group = ProductGroup.objects.create(name="Cash drawers")
        self.product = self._product(category, brand, "CR1", self.group)
        self.empty = self._product(category, brand, "CR2", None)
        retired = self._product(category, brand, "CR3", self.group)
        retired.isactive = False
        retired.save()
        statuses = ("available", "available", "reserved", "issued", "repair", "sold", "removed", "inactive")
        for number, status in enumerate(statuses):
            ProductUnit.objects.create(product=self.product, serial_number=f"SSC-{number}", status=status)
        ProductUnit.objects.create(product=self.product, serial_number="SSC-OFF", isactive=False)
        ProductUnit.objects.create(product=retired, serial_number="SSC-RETIRED")

    def _product(self, category, brand, name, group):
        model = ProductModel.objects.create(brand=brand, modelname=name)
        return Product.objects.create(descript=f"Cash drawer {name}", category=category, model=model, group=group)

    def _login(self, *codenames):
        user = User.objects.create_user(username="counter", password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)

    def _search(self):
        response = self.client.get("/api/stock/search/", {"q": "cash"})
        self.assertEqual(response.status_code, 200, response.content)
        return {group["key"]: group["results"] for group in response.json()["groups"]}

    def test_product_and_group_results_carry_counts_and_unit_links(self):
        self._login("view_product", "view_productgroup", "view_productunit")
        groups = self._search()
        products = {result["id"]: result for result in groups["products"]}

        result = products[self.product.pk]
        self.assertEqual((result["available_units"], result["total_units"]), (2, 5))
        self.assertEqual(
            (result["available_units"], result["total_units"]),
            (self.product.available_units, self.product.total_units),
        )
        self.assertEqual(
            result["units_href"], f"/inventory/?view=units&product={self.product.pk}&status=available"
        )
        self.assertEqual(
            (products[self.empty.pk]["available_units"], products[self.empty.pk]["total_units"]), (0, 0)
        )

        group = groups["product_groups"][0]
        # The retired member's unit does not count toward its group.
        self.assertEqual((group["available_units"], group["total_units"]), (2, 5))
        self.assertEqual(group["units_href"], f"/inventory/?view=units&group={self.group.pk}&status=available")

    def test_no_unit_link_without_stock_unit_access(self):
        self._login("view_product", "view_productgroup")
        groups = self._search()
        for result in groups["products"] + groups["product_groups"]:
            self.assertEqual(result["units_href"], "")

    def test_counts_do_not_add_a_query_per_product(self):
        self._login("view_product", "view_productgroup", "view_productunit")
        with CaptureQueriesContext(connection) as before:
            self._search()
        category = self.product.category
        brand = self.product.model.brand
        for number in range(3):
            extra = self._product(category, brand, f"X{number}", None)
            ProductUnit.objects.create(product=extra, serial_number=f"SSC-X{number}")
        with CaptureQueriesContext(connection) as after:
            self._search()
        self.assertEqual(len(after), len(before))

    def test_unit_list_can_be_limited_to_a_groups_active_members(self):
        self._login("view_productunit")
        response = self.client.get("/api/stock/product-units/", {"group": self.group.pk, "status": "available"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual({row["serial_number"] for row in response.json()}, {"SSC-0", "SSC-1"})


class MediaAccessTests(TestCase):
    def test_media_requires_login_and_serves_file_to_a_session(self):
        import importlib
        import bim.urls
        from django.urls import clear_url_caches

        with TemporaryDirectory() as media_root:
            Path(media_root, "products_images").mkdir()
            Path(media_root, "products_images", "pic.txt").write_bytes(b"hello")
            with override_settings(MEDIA_ROOT=media_root):
                # bim.urls captures MEDIA_ROOT at import time, so rebuild it.
                clear_url_caches()
                importlib.reload(bim.urls)
                try:
                    anonymous = self.client.get("/media/products_images/pic.txt")
                    self.assertEqual(anonymous.status_code, 302)
                    self.assertTrue(anonymous.url.startswith("/accounts/login/"))

                    self.client.force_login(User.objects.create_user(username="media-user", password="test-pass"))
                    response = self.client.get("/media/products_images/pic.txt")
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(b"".join(response.streaming_content), b"hello")
                finally:
                    pass
        clear_url_caches()
        importlib.reload(bim.urls)


# ---------------------------------------------------------------------------
# Generic (no-serial) units: see docs/superpowers/specs/2026-11-19-generic-serial-units-design.md
# ---------------------------------------------------------------------------


class GeneratedSerialMigrationTests(TestCase):
    """The 0044 data step marks a unit generated only on an exact match of its
    own product's SKU plus one of the two generated formats."""

    def setUp(self):
        import importlib

        self.migration = importlib.import_module(
            "apps.stock.migrations.0044_productunit_serial_is_generated"
        )
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer", category=category, model=model
        )
        self.other = Product.objects.create(
            descript="Canon other", category=category,
            model=ProductModel.objects.create(brand=brand, modelname="L200"),
        )

    def test_match_exact_receiving_format(self):
        self.assertTrue(self.migration.is_generated_serial("ABC", "ABC-123456-01-003"))

    def test_match_exact_add_unit_format(self):
        self.assertTrue(self.migration.is_generated_serial("ABC", "ABC-123456-003"))

    def test_sku_with_hyphens_matches(self):
        self.assertTrue(
            self.migration.is_generated_serial("LAS-CAN-L10", "LAS-CAN-L10-654321-02-011")
        )

    def test_other_product_sku_is_not_a_match(self):
        self.assertFalse(self.migration.is_generated_serial("ABC", "XYZ-123456-001"))

    def test_real_serial_not_matched(self):
        for serial in ("SN12345", "ABC-1", "ABC-123456-1", "ABC-12345-001", "ABC-123456-001-x", ""):
            with self.subTest(serial=serial):
                self.assertFalse(self.migration.is_generated_serial("ABC", serial))

    def test_forward_marks_only_exact_matches_and_lists_near_misses(self):
        from django.apps import apps as real_apps

        sku = self.product.sku
        match_a = ProductUnit.objects.create(product=self.product, serial_number=f"{sku}-123456-01-001")
        match_b = ProductUnit.objects.create(product=self.product, serial_number=f"{sku}-123456-002")
        real = ProductUnit.objects.create(product=self.product, serial_number="REAL-SERIAL-9")
        # Generated-looking suffix, but another product's SKU prefix.
        wrong_sku = ProductUnit.objects.create(
            product=self.product, serial_number=f"{self.other.sku}-123456-003"
        )
        # Starts with its own SKU but is not a generated format.
        sku_prefixed = ProductUnit.objects.create(product=self.product, serial_number=f"{sku}-CUSTOM")

        matched, near_misses = self.migration.find_generated_units(
            ProductUnit.objects.select_related("product")
        )
        self.assertCountEqual(matched, [match_a.pk, match_b.pk])
        self.assertCountEqual([row[0] for row in near_misses], [wrong_sku.pk, sku_prefixed.pk])

        from io import StringIO
        from contextlib import redirect_stdout

        with redirect_stdout(StringIO()) as out:
            self.migration.mark_generated_serials(real_apps, None)
        for unit in (match_a, match_b):
            unit.refresh_from_db()
            self.assertTrue(unit.serial_is_generated)
        for unit in (real, wrong_sku, sku_prefixed):
            unit.refresh_from_db()
            self.assertFalse(unit.serial_is_generated)
        self.assertIn("marked 2 unit(s)", out.getvalue())
        self.assertIn("2 near-miss", out.getvalue())

    def test_reverse_is_a_noop(self):
        from django.db import migrations

        run_python = [
            op for op in self.migration.Migration.operations
            if isinstance(op, migrations.RunPython)
        ][0]
        self.assertIs(run_python.reverse_code, migrations.RunPython.noop)


class GeneratedSerialFlagTests(TestCase):
    """serial_is_generated is set on every path that auto-makes a serial and
    on none that takes a person's serial."""

    GENERATED = r"^{sku}-\d{{6}}-\d{{2}}-\d{{3}}$"
    GENERATED_ADD_UNIT = r"^{sku}-\d{{6}}-\d{{3}}$"

    def setUp(self):
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer", category=category, model=model
        )
        self.supplier = Supplier.objects.create(name="Gulf Networks LLC")
        self.user = User.objects.create_superuser(
            username="gen-admin", email="gen@example.com", password="test-pass"
        )
        self.client.force_login(self.user)

    def _receive(self, items):
        return self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "received_date": str(timezone.localdate()),
                "item_inputs": items,
            },
            content_type="application/json",
        )

    def test_receiving_flags_only_the_auto_made_serials(self):
        response = self._receive(
            [{"product": self.product.pk, "quantity": 3, "serial_numbers": ["REAL-1"], "auto_serial_count": 2}]
        )
        self.assertEqual(response.status_code, 201, response.content)
        real = ProductUnit.objects.get(serial_number="REAL-1")
        self.assertFalse(real.serial_is_generated)
        generated = ProductUnit.objects.filter(serial_is_generated=True)
        self.assertEqual(generated.count(), 2)
        import re

        pattern = re.compile(self.GENERATED.format(sku=re.escape(self.product.sku)))
        for unit in generated:
            self.assertRegex(unit.serial_number, pattern)
        self.assertEqual(ProductUnit.objects.count(), 3)
        item_flags = {
            item["serial_number"]: item["serial_is_generated"]
            for item in response.json()["items"]
        }
        self.assertFalse(item_flags["REAL-1"])
        self.assertEqual(sorted(item_flags.values()), [False, True, True])

    def test_receiving_with_all_auto_serials(self):
        response = self._receive([{"product": self.product.pk, "quantity": 4, "auto_serial_count": 4}])
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(ProductUnit.objects.filter(serial_is_generated=True).count(), 4)
        self.assertEqual(len({u.serial_number for u in ProductUnit.objects.all()}), 4)

    def test_receiving_with_all_typed_serials_is_never_generated(self):
        response = self._receive(
            [{"product": self.product.pk, "quantity": 2, "serial_numbers": ["T-1", "T-2"]}]
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertFalse(ProductUnit.objects.filter(serial_is_generated=True).exists())

    def test_typed_serial_that_looks_generated_stays_real(self):
        look_alike = f"{self.product.sku}-123456-01-001"
        response = self._receive(
            [{"product": self.product.pk, "quantity": 1, "serial_numbers": [look_alike]}]
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertFalse(ProductUnit.objects.get(serial_number=look_alike).serial_is_generated)

    def test_receiving_count_mismatch_is_rejected(self):
        for payload in (
            {"quantity": 3, "serial_numbers": ["A"], "auto_serial_count": 1},
            {"quantity": 2, "auto_serial_count": 3},
        ):
            with self.subTest(payload=payload):
                response = self._receive([{"product": self.product.pk, **payload}])
                self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(ProductUnit.objects.exists())

    def test_two_lines_of_same_product_get_distinct_serials(self):
        response = self._receive(
            [
                {"product": self.product.pk, "quantity": 2, "auto_serial_count": 2},
                {"product": self.product.pk, "quantity": 2, "auto_serial_count": 2},
            ]
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(ProductUnit.objects.filter(serial_is_generated=True).count(), 4)

    def test_add_unit_without_serial_is_generated(self):
        response = self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "status": "available", "purchase_date": str(timezone.localdate())},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertTrue(body["serial_is_generated"])
        import re

        self.assertRegex(
            body["serial_number"], self.GENERATED_ADD_UNIT.format(sku=re.escape(self.product.sku))
        )
        self.assertTrue(ProductUnit.objects.get(pk=body["id"]).serial_is_generated)

    def test_add_unit_with_blank_serial_is_generated_and_typed_is_real(self):
        blank = self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "serial_number": "  ", "status": "available"},
            content_type="application/json",
        )
        typed = self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "serial_number": "TYPED-1", "status": "available"},
            content_type="application/json",
        )
        self.assertTrue(blank.json()["serial_is_generated"])
        self.assertFalse(typed.json()["serial_is_generated"])

    def test_add_unit_movement_is_the_same_manual_add(self):
        self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "status": "available"},
            content_type="application/json",
        )
        self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "serial_number": "TYPED-2", "status": "available"},
            content_type="application/json",
        )
        shapes = {
            (m.movement_type, m.from_status, m.to_status, m.reference)
            for m in StockMovement.objects.all()
        }
        self.assertEqual(shapes, {("manual_add", "", "available", "Manual Add Unit")})
        self.assertEqual(StockMovement.objects.count(), 2)

    def test_blank_serial_on_update_is_rejected(self):
        unit = ProductUnit.objects.create(product=self.product, serial_number="U-1")
        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/", {"serial_number": ""}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 400, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.serial_number, "U-1")

    def test_client_cannot_set_the_flag(self):
        response = self.client.post(
            "/api/stock/product-units/",
            {"product": self.product.pk, "serial_number": "SNEAKY", "serial_is_generated": True, "status": "available"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertFalse(ProductUnit.objects.get(serial_number="SNEAKY").serial_is_generated)

    def test_client_owned_repair_unit_is_real(self):
        client = Client.objects.create(name="Owner Co")
        response = self.client.post(
            "/api/stock/repairs/",
            {
                "source": "client_item",
                "source_client": client.pk,
                "vendor": self.supplier.pk,
                "repair_reason": "Dead",
                "client_items": [{"product": self.product.pk, "serial_number": "CLIENT-OWN-1"}],
                "unit_ids": [],
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertFalse(ProductUnit.objects.get(serial_number="CLIENT-OWN-1").serial_is_generated)

    def test_model_default_and_admin_style_creation_is_real(self):
        unit = ProductUnit.objects.create(product=self.product, serial_number="ADMIN-1")
        self.assertFalse(unit.serial_is_generated)

    def test_admin_serial_change_makes_unit_real(self):
        from .admin import ProductUnitAdmin

        unit = ProductUnit.objects.create(
            product=self.product, serial_number="GEN-OLD", serial_is_generated=True
        )

        class FakeForm:
            def __init__(self, changed):
                self.changed_data = changed

        model_admin = ProductUnitAdmin(ProductUnit, admin.site)
        unit.notes = "only notes"
        model_admin.save_model(None, unit, FakeForm(["notes"]), True)
        unit.refresh_from_db()
        self.assertTrue(unit.serial_is_generated)

        unit.serial_number = "TYPED-NEW"
        model_admin.save_model(None, unit, FakeForm(["serial_number"]), True)
        unit.refresh_from_db()
        self.assertFalse(unit.serial_is_generated)

    def test_correcting_the_serial_of_a_generated_unit_makes_it_real(self):
        unit = ProductUnit.objects.create(
            product=self.product, serial_number="GEN-OLD", serial_is_generated=True
        )
        url = f"/api/stock/product-units/{unit.pk}/details/"
        notes_only = self.client.patch(url, {"notes": "hello"}, content_type="application/json")
        self.assertEqual(notes_only.status_code, 200, notes_only.content)
        unit.refresh_from_db()
        self.assertTrue(unit.serial_is_generated)

        renamed = self.client.patch(url, {"serial_number": "SN-REAL-1"}, content_type="application/json")
        self.assertEqual(renamed.status_code, 200, renamed.content)
        unit.refresh_from_db()
        self.assertFalse(unit.serial_is_generated)
        self.assertFalse(renamed.json()["serial_is_generated"])

    def test_unit_endpoint_serial_change_makes_it_real(self):
        unit = ProductUnit.objects.create(
            product=self.product, serial_number="GEN-OLD-2", serial_is_generated=True
        )
        response = self.client.patch(
            f"/api/stock/product-units/{unit.pk}/", {"serial_number": "SN-REAL-2"}, content_type="application/json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertFalse(unit.serial_is_generated)

    def test_receiving_movements_match_between_generated_and_typed(self):
        self._receive(
            [{"product": self.product.pk, "quantity": 2, "serial_numbers": ["MV-T"], "auto_serial_count": 1}]
        )
        movements = StockMovement.objects.all()
        self.assertEqual(movements.count(), 2)
        self.assertEqual(
            {(m.movement_type, m.from_status, m.to_status, m.reason) for m in movements},
            {("received", "", "available", "Received stock")},
        )

    def test_item_serializers_expose_the_flag(self):
        from .services import create_reservation_record

        generated = ProductUnit.objects.create(
            product=self.product, serial_number="GEN-X", serial_is_generated=True
        )
        real = ProductUnit.objects.create(product=self.product, serial_number="REAL-X")
        record = create_reservation_record(
            unit_ids=[generated.pk, real.pk],
            reserved_for_type="client",
            client_name_input="Acme",
            reserved_by=self.user,
        )
        response = self.client.get(f"/api/stock/reservations/{record.pk}/")
        self.assertEqual(response.status_code, 200, response.content)
        flags = {i["serial_number"]: i["serial_is_generated"] for i in response.json()["items"]}
        self.assertEqual(flags, {"GEN-X": True, "REAL-X": False})


class ReturnableGenericGroupTests(TestCase):
    """Client Return offers generic sold units per (product, client), oldest
    delivery first, restricted to what the return service accepts."""

    URL = "/api/stock/client-returns/returnable-generic-groups/"

    def setUp(self):
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer", category=category, model=model
        )
        self.other_product = Product.objects.create(
            descript="Canon scanner",
            category=category,
            model=ProductModel.objects.create(brand=brand, modelname="S200"),
        )
        self.acme = Client.objects.create(name="Acme")
        self.beta = Client.objects.create(name="Beta")
        self.user = User.objects.create_superuser(
            username="grp-admin", email="grp@example.com", password="test-pass"
        )
        self.client.force_login(self.user)
        self.counter = 0

    def _sold(self, product=None, client=None, days_ago=0, generic=True, serial=None, status="completed"):
        self.counter += 1
        product = product or self.product
        unit = ProductUnit.objects.create(
            product=product,
            serial_number=serial or f"GEN-{self.counter}",
            serial_is_generated=generic,
            status=ProductUnit.STATUS_SOLD,
        )
        delivery = DeliveryRecord.objects.create(
            client=client,
            customer_name=client.name if client else "Walk-in",
            receiver_name="Receiver",
            delivery_date=timezone.localdate() - timedelta(days=days_ago),
            status=status,
        )
        item = DeliveryItem.objects.create(delivery=delivery, product=product, product_unit=unit)
        return unit, delivery, item

    def _groups(self, **params):
        response = self.client.get(self.URL, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_groups_by_product_and_client_with_oldest_delivery_first(self):
        newest, *_ = self._sold(client=self.acme, days_ago=1)
        oldest, *_ = self._sold(client=self.acme, days_ago=30)
        middle, *_ = self._sold(client=self.acme, days_ago=10)
        beta_unit, *_ = self._sold(client=self.beta, days_ago=5)
        scanner, *_ = self._sold(product=self.other_product, client=self.acme)

        groups = self._groups()
        by_key = {(g["product"], g["client"]["name"]): g for g in groups}
        self.assertEqual(len(groups), 3)
        acme_group = by_key[(self.product.pk, "Acme")]
        self.assertEqual(acme_group["count"], 3)
        self.assertEqual(acme_group["unit_ids"], [oldest.pk, middle.pk, newest.pk])
        self.assertEqual(by_key[(self.product.pk, "Beta")]["unit_ids"], [beta_unit.pk])
        self.assertEqual(by_key[(self.other_product.pk, "Acme")]["unit_ids"], [scanner.pk])
        self.assertEqual(acme_group["product_sku"], self.product.sku)

    def test_same_delivery_date_orders_by_delivery_line(self):
        first, *_ = self._sold(client=self.acme, days_ago=3)
        second, *_ = self._sold(client=self.acme, days_ago=3)
        group = self._groups()[0]
        self.assertEqual(group["unit_ids"], [first.pk, second.pk])

    def test_real_serial_units_are_never_grouped(self):
        self._sold(client=self.acme, generic=False, serial="REAL-SOLD")
        self.assertEqual(self._groups(), [])

    def test_non_sold_units_are_never_grouped(self):
        unit, *_ = self._sold(client=self.acme)
        unit.status = ProductUnit.STATUS_AVAILABLE
        unit.save(update_fields=("status",))
        self.assertEqual(self._groups(), [])

    def test_unit_already_returned_under_its_latest_delivery_is_excluded(self):
        unit, delivery, item = self._sold(client=self.acme)
        ok, *_ = self._sold(client=self.acme)
        record = ClientReturnRecord.objects.create(
            delivery=delivery, client=self.acme, customer_name="Acme",
            return_date=timezone.localdate(), resolution="available",
        )
        ClientReturnItem.objects.create(
            client_return=record, delivery_item=item, product_unit=unit, product=self.product
        )
        group = self._groups()[0]
        self.assertEqual(group["unit_ids"], [ok.pk])

    def test_delivery_without_client_and_cancelled_delivery_are_excluded(self):
        self._sold(client=None)
        self._sold(client=self.acme, status="cancelled")
        self.assertEqual(self._groups(), [])

    def test_delivery_param_restricts_to_that_delivery(self):
        mine, delivery, _item = self._sold(client=self.acme)
        self._sold(client=self.acme)
        group = self._groups(delivery=delivery.pk)[0]
        self.assertEqual(group["unit_ids"], [mine.pk])

    def test_search_matches_product_fields_not_the_serial(self):
        unit, *_ = self._sold(client=self.acme, serial="ZZZ-GEN-SERIAL")
        self.assertEqual(self._groups(q="ZZZ"), [])
        self.assertEqual(len(self._groups(q="laser")), 1)
        self.assertEqual(self._groups(q="scanner"), [])

    def test_picker_ids_are_accepted_by_the_return_service(self):
        from .services import create_client_return_record

        for days_ago in (9, 8, 7, 6):
            self._sold(client=self.acme, days_ago=days_ago)
        group = self._groups()[0]
        picked = group["unit_ids"][:3]
        record = create_client_return_record(
            unit_ids=picked, resolution="available", received_by=self.user
        )
        self.assertEqual(record.client, self.acme)
        self.assertEqual(
            list(ProductUnit.objects.filter(pk__in=picked).values_list("status", flat=True)),
            ["available"] * 3,
        )
        left = self._groups()[0]
        self.assertEqual(left["count"], 1)
        self.assertEqual(left["unit_ids"], group["unit_ids"][3:])

    def test_returnable_units_hides_generic_units_unless_serial_is_exact(self):
        generic, *_ = self._sold(client=self.acme, serial="GEN-EXACT-1")
        real, *_ = self._sold(client=self.acme, generic=False, serial="REAL-1")
        listed = self.client.get("/api/stock/client-returns/returnable-units/").json()
        self.assertEqual([row["id"] for row in listed], [real.pk])
        self.assertFalse(listed[0]["serial_is_generated"])
        self.assertEqual(listed[0]["product"], self.product.pk)
        partial = self.client.get("/api/stock/client-returns/returnable-units/", {"q": "GEN-EXACT"}).json()
        self.assertEqual(partial, [])
        exact = self.client.get(
            "/api/stock/client-returns/returnable-units/", {"q": "gen-exact-1"}
        ).json()
        self.assertEqual([row["id"] for row in exact], [generic.pk])
        self.assertTrue(exact[0]["serial_is_generated"])

    def test_endpoint_needs_client_return_view_permission(self):
        limited = User.objects.create_user(username="nope", password="test-pass")
        limited.groups.clear()  # new users start in the read-only Viewer group
        self.client.force_login(limited)
        self.assertEqual(self.client.get(self.URL).status_code, 403)


class TakenUnitErrorTests(TestCase):
    """A picked unit changed by someone else before submit is a normal 400 with
    a readable message on every picker endpoint, never a 500 (the picker sends
    plain unit_ids, so the existing service validation is what answers)."""

    def setUp(self):
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(
            descript="Canon laser printer", category=category, model=model
        )
        self.supplier = Supplier.objects.create(name="Gulf Networks LLC")
        self.acme = Client.objects.create(name="Acme")
        self.user = User.objects.create_superuser(
            username="taken-admin", email="taken@example.com", password="test-pass"
        )
        self.client.force_login(self.user)
        self.n = 0

    def _generic(self, status=ProductUnit.STATUS_AVAILABLE):
        self.n += 1
        return ProductUnit.objects.create(
            product=self.product,
            serial_number=f"GEN-TAKEN-{self.n}",
            serial_is_generated=True,
            status=status,
        )

    def _delivered(self):
        unit = self._generic(status=ProductUnit.STATUS_SOLD)
        delivery = DeliveryRecord.objects.create(
            client=self.acme, customer_name="Acme", receiver_name="R",
            delivery_date=timezone.localdate(),
        )
        DeliveryItem.objects.create(delivery=delivery, product=self.product, product_unit=unit)
        return unit

    def _post(self, url, payload):
        return self.client.post(url, payload, content_type="application/json")

    def _assert_taken_message(self, response, unit):
        self.assertEqual(response.status_code, 400, response.content)
        # The page shows the first message of the usual DRF error body.
        details = response.json()
        messages = []
        for value in details.values() if isinstance(details, dict) else details:
            messages.extend(value if isinstance(value, list) else [value])
        self.assertTrue(messages and all(isinstance(m, str) and m for m in messages), details)

    def _stale_available_case(self, url, payload):
        fresh = self._generic()
        ok = self._post(url, {**payload, "unit_ids": [fresh.pk]})
        self.assertEqual(ok.status_code, 201, ok.content)
        stale = self._generic()
        # Someone else issues it between the picker loading and the submit.
        stale.status = ProductUnit.STATUS_ISSUED
        stale.save(update_fields=("status",))
        movements_before = StockMovement.objects.count()
        response = self._post(url, {**payload, "unit_ids": [stale.pk]})
        self._assert_taken_message(response, stale)
        stale.refresh_from_db()
        self.assertEqual(stale.status, ProductUnit.STATUS_ISSUED)
        self.assertEqual(StockMovement.objects.count(), movements_before)

    def test_delivery(self):
        self._stale_available_case(
            "/api/stock/deliveries/",
            {"customer_name": "Acme", "client": self.acme.pk, "delivery_date": str(timezone.localdate())},
        )

    def test_reservation(self):
        self._stale_available_case(
            "/api/stock/reservations/",
            {"reserved_for_type": "client", "reserved_for_client": self.acme.pk},
        )

    def test_issue(self):
        self._stale_available_case(
            "/api/stock/issues/",
            {"assigned_to_name_input": "Front desk", "assigned_to_kind_input": "department", "reason": "Event"},
        )

    def test_repair(self):
        self._stale_available_case(
            "/api/stock/repairs/",
            {"repair_reason": "Dead", "vendor": self.supplier.pk},
        )

    def test_removal(self):
        fresh = self._generic()
        ok = self._post("/api/stock/removals/", {"reason": "lost", "unit_ids": [fresh.pk]})
        self.assertEqual(ok.status_code, 201, ok.content)
        stale = self._generic(status=ProductUnit.STATUS_SOLD)  # sold meanwhile
        response = self._post("/api/stock/removals/", {"reason": "lost", "unit_ids": [stale.pk]})
        self._assert_taken_message(response, stale)

    def test_client_return(self):
        fresh = self._delivered()
        ok = self._post(
            "/api/stock/client-returns/",
            {"resolution": "available", "unit_ids": [fresh.pk]},
        )
        self.assertEqual(ok.status_code, 201, ok.content)
        stale = self._delivered()
        stale.status = ProductUnit.STATUS_AVAILABLE  # returned by someone else
        stale.save(update_fields=("status",))
        response = self._post(
            "/api/stock/client-returns/",
            {"resolution": "available", "unit_ids": [stale.pk]},
        )
        self._assert_taken_message(response, stale)

    def test_mixed_selection_with_one_taken_unit_changes_nothing(self):
        real = ProductUnit.objects.create(product=self.product, serial_number="REAL-KEEP")
        taken = self._generic(status=ProductUnit.STATUS_ISSUED)
        response = self._post(
            "/api/stock/reservations/",
            {"reserved_for_type": "client", "reserved_for_client": self.acme.pk, "unit_ids": [real.pk, taken.pk]},
        )
        self.assertEqual(response.status_code, 400, response.content)
        real.refresh_from_db()
        self.assertEqual(real.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(ReservationRecord.objects.exists())


class GenericUnitPickerSourceTests(SimpleTestCase):
    """The six unit pickers share the generic-unit helpers (source-level wiring;
    the behaviour itself is covered by the API tests above)."""

    PICKER_PAGES = (
        ("CreateReservationPage", "IssueRecordsPage"),
        ("CreateIssuePage", "RepairRecordsPage"),
        ("CreateRepairPage", "ClientUpgradeRecordsPage"),
        ("CreateRemovalPage", "ClientReturnRecordsPage"),
        ("CreateClientReturnPage", "clientReturnResolutionLabel"),
        ("CreateDeliveryPage", "AddProductHeader"),
    )

    def _source(self):
        return REACT_APP_SOURCE.read_text(encoding="utf-8")

    def test_receiving_sends_only_typed_serials_and_an_auto_count(self):
        source = self._source()
        entry = source[source.index("function StockEntryPage"):source.index("function CreateDeliveryPage")]
        self.assertIn("auto_serial_count: quantity - typedSerials.length", entry)
        self.assertIn("serial_numbers: typedSerials", entry)
        self.assertNotIn("buildGeneratedSerial", entry)
        self.assertNotIn("serialBatch", entry)
        # Add Unit omits the serial when none was typed; the backend makes it.
        self.assertIn("...(serialNumber ? { serial_number: serialNumber } : {})", entry)

    def test_every_picker_uses_the_shared_generic_helpers(self):
        source = self._source()
        for page, next_symbol in self.PICKER_PAGES:
            with self.subTest(page=page):
                body = source[source.index(f"function {page}("):]
                body = body[:body.index(next_symbol)]
                self.assertIn("buildUnitPickerRows(", body)
                self.assertIn("<UnitPickerResults", body)
                self.assertIn("onAddGeneric={addUnits}", body)
                self.assertIn("findUnitBySerial(", body)  # scanning still picks one unit
                self.assertNotIn("filteredUnits", body)
                self.assertIn("unit_ids:", body)  # payload shape unchanged

    def test_helpers_pick_oldest_first_and_merge_per_product_and_status(self):
        source = self._source()
        self.assertIn("function oldestGenericUnits(units, count)", source)
        self.assertIn('const a = left.purchase_date || "9999-12-31";', source)
        self.assertIn("left.id - right.id", source)
        self.assertIn("function genericGroupKey(unit)", source)
        self.assertIn("function groupSelectedUnits(units)", source)

    def test_client_return_loads_generic_groups_from_the_server(self):
        source = self._source()
        page = source[source.index("function CreateClientReturnPage"):source.index("function clientReturnResolutionLabel")]
        self.assertIn("returnable-generic-groups/", page)
        self.assertIn("rank", page)  # server order = oldest delivery first
        self.assertIn("group.client.id === returnClient.id", page)

    def test_search_does_not_match_a_generic_units_made_up_serial(self):
        source = self._source()
        self.assertIn("const text = isGeneric ? fields : `${fields} ${unit.serial_number}`;", source)


class GenericDisplaySourceTests(SimpleTestCase):
    """Record pages merge generic units; Stock Units keeps every unit."""

    def _source(self):
        return REACT_APP_SOURCE.read_text(encoding="utf-8")

    def test_all_item_tables_merge_generic_lines(self):
        source = self._source()
        for table, next_symbol in (
            ("ReceivingItemsTable", "ReservationRecordsPage"),
            ("DeliveryItemsTable", "deliveryStatusLabel"),
            ("ReservationItemsTable", "CreateReservationPage"),
            ("IssueItemsTable", "CreateIssuePage"),
            ("RepairItemsTable", "CreateRepairPage"),
            ("RemovalItemsTable", "CreateRemovalPage"),
            ("ClientReturnItemsTable", "CreateClientReturnPage"),
        ):
            with self.subTest(table=table):
                body = source[source.index(f"function {table}("):]
                body = body[:body.index(next_symbol)]
                self.assertIn("groupGenericItems(items)", body)
                self.assertIn("<ItemSerialText", body)

    def test_edit_panels_apply_a_merged_line_edit_to_every_item(self):
        source = self._source()
        receiving = source[source.index("function ReceivingCorrectionPanel"):source.index("function ReceivingItemsTable")]
        delivery = source[source.index("function DeliveryCorrectionPanel"):source.index("function DeliveryItemsTable")]
        self.assertIn("group.items.forEach((member) => onItemChange(member.id, field, value))", receiving)
        self.assertIn("group.items.forEach((member) => onItemChange(member.id, value))", delivery)

    def test_generic_item_lines_show_no_serial_and_a_count(self):
        source = self._source()
        self.assertIn("function groupGenericItems(items)", source)
        self.assertIn("No serial", source[source.index("function ItemSerialText"):])

    def test_stock_units_view_and_csv_show_generated_or_real(self):
        source = self._source()
        self.assertIn('const SERIAL_TYPE_LABELS = { generated: "Generated", real: "Real" };', source)
        self.assertIn('<th className="px-4 py-3 font-medium">Serial Type</th>', source)
        self.assertIn(
            '["Serial Number", "Serial Type", "Product", "SKU", "Status", "Where", "Supplier", "Cost", "Purchase Date", "Notes", "Group"]',
            source,
        )
        # Still every unit: the view has no generic merging.
        units_view = source[source.index("function InventoryUnitsView"):source.index("function InventoryHeader")]
        self.assertNotIn("groupGenericItems", units_view)
        self.assertNotIn("groupSelectedUnits", units_view)


class SignatureModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="signer", password="test-pass")
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        self.product = Product.objects.create(descript="Printer", category=category, model=model)
        self.unit = ProductUnit.objects.create(
            product=self.product, serial_number="SIG-1", status=ProductUnit.STATUS_AVAILABLE
        )
        self.delivery = DeliveryRecord.objects.create(customer_name="Acme")

    @staticmethod
    def _png_bytes(size=(200, 80), draw=True, fmt="PNG", mode="RGBA"):
        background = (255, 255, 255, 0) if mode == "RGBA" else (255, 255, 255)
        image = Image.new(mode, size, background)
        if draw:
            for x in range(10, 60):
                image.putpixel((x, 20), (0, 0, 0, 255) if mode == "RGBA" else (0, 0, 0))
        buffer = BytesIO()
        image.save(buffer, format=fmt)
        return buffer.getvalue()

    def _data_url(self, **kwargs):
        return "data:image/png;base64," + base64.b64encode(self._png_bytes(**kwargs)).decode()

    def _add(self, image=None, **kwargs):
        from .signatures import add_record_signature

        params = dict(
            record_type="delivery", record_id=self.delivery.pk, signer_name="Sam",
            image=self._data_url() if image is None else image,
        )
        params.update(kwargs)
        return add_record_signature(**params)

    def test_valid_png_saved_with_history_row(self):
        from .models import RecordSignature

        signature = self._add(signer_name=" Sam ", role_label="Receiver", captured_by=self.user)
        self.assertEqual(RecordSignature.objects.count(), 1)
        self.assertEqual(signature.record_number, self.delivery.delivery_number)
        self.assertEqual(signature.signer_name, "Sam")
        self.assertTrue(bytes(signature.image).startswith(b"\x89PNG"))
        change = RecordChange.objects.get(record_type="delivery", record_id=self.delivery.pk)
        self.assertEqual(change.field_label, "Signature added")
        self.assertEqual(change.old_value, "")
        self.assertEqual(change.new_value, "Sam (Receiver)")
        self.assertEqual(change.changed_by, self.user)

    def test_blank_or_whitespace_signer_name_rejected(self):
        from .models import RecordSignature

        for name in ("", "   "):
            with self.assertRaises(ValidationError):
                self._add(signer_name=name)
        self.assertEqual(RecordSignature.objects.count(), 0)

    def test_oversize_rejected(self):
        big = self._png_bytes() + b"\0" * 205000
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(big).decode())

    def test_non_png_rejected(self):
        jpeg = self._png_bytes(fmt="JPEG", mode="RGB")
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(jpeg).decode())

    def test_corrupt_png_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=base64.b64encode(b"\x89PNG\r\n\x1a\nnot really").decode())
        with self.assertRaises(ValidationError):
            self._add(image="!!!not base64!!!")
        with self.assertRaises(ValidationError):
            self._add(image="")

    def test_blank_png_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(draw=False))

    def test_dimensions_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(size=(1700, 100)))
        with self.assertRaises(ValidationError):
            self._add(image=self._data_url(size=(100, 900)))

    def test_bare_base64_and_data_url_with_whitespace_accepted(self):
        bare = base64.b64encode(self._png_bytes()).decode()
        self._add(image=bare)
        spaced = "data:image/png;base64," + "\n".join(
            bare[i:i + 60] for i in range(0, len(bare), 60)
        )
        self._add(image="  " + spaced + "  ")

    def test_unknown_type_rejected(self):
        with self.assertRaises(ValidationError):
            self._add(record_type="repair")

    def test_missing_record_raises_lookup_error(self):
        with self.assertRaises(LookupError):
            self._add(record_id=999999)

    def test_cancelled_record_can_be_signed(self):
        self.delivery.status = DeliveryRecord.STATUS_CANCELLED
        self.delivery.save()
        signature = self._add()
        self.assertIsNotNone(signature.pk)

    def test_no_stock_side_effects(self):
        number = self.delivery.delivery_number
        status = self.delivery.status
        movements = StockMovement.objects.count()
        self._add()
        self.unit.refresh_from_db()
        self.delivery.refresh_from_db()
        self.assertEqual(self.unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(StockMovement.objects.count(), movements)
        self.assertEqual(self.delivery.status, status)
        self.assertEqual(self.delivery.delivery_number, number)

    def test_history_failure_rolls_back(self):
        from .models import RecordSignature

        with patch("apps.stock.signatures.log_record_changes", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                self._add()
        self.assertEqual(RecordSignature.objects.count(), 0)


class SignatureAPITests(TestCase):
    def setUp(self):
        from apps.stock.roles import prepare_bimpos_groups

        prepare_bimpos_groups()
        self.viewer = User.objects.create_user(username="sig-viewer", password="test-pass")
        self.viewer.groups.set(Group.objects.filter(name="Viewer"))
        self.support = User.objects.create_user(username="sig-support", password="test-pass")
        self.support.groups.set(Group.objects.filter(name="IT Support"))
        category = Category.objects.create(name="Laser")
        brand = Brand.objects.create(brandname="Canon")
        model = ProductModel.objects.create(brand=brand, modelname="L100")
        product = Product.objects.create(descript="Printer", category=category, model=model)
        self.unit = ProductUnit.objects.create(
            product=product, serial_number="SIGAPI-1", status=ProductUnit.STATUS_AVAILABLE
        )
        self.delivery = DeliveryRecord.objects.create(customer_name="Acme")

    def _data_url(self, draw=True):
        image = Image.new("RGBA", (200, 80), (255, 255, 255, 0))
        if draw:
            for x in range(10, 60):
                image.putpixel((x, 20), (0, 0, 0, 255))
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()

    def _body(self, **extra):
        body = {"type": "delivery", "id": self.delivery.pk, "image": self._data_url(), "signer_name": "Sam"}
        body.update(extra)
        return body

    def _post(self, body=None):
        return self.client.post(
            "/api/stock/signatures/", self._body() if body is None else body, content_type="application/json"
        )

    def _list(self, type_="delivery", id_=None):
        return self.client.get("/api/stock/signatures/", {"type": type_, "id": id_ or self.delivery.pk})

    def _as_user(self, name, *codenames):
        user = User.objects.create_user(username=name, password="test-pass")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(user)
        return user

    def test_viewer_can_list_and_fetch_image_but_not_post(self):
        self.client.force_login(self.support)
        created = self._post(self._body(signer_name="Sam", role_label="Receiver"))
        self.assertEqual(created.status_code, 201)
        self.client.force_login(self.viewer)
        listing = self._list()
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()), 1)
        image = self.client.get(f"/api/stock/signatures/{created.json()['id']}/image/")
        self.assertEqual(image.status_code, 200)
        self.assertEqual(self._post({}).status_code, 403)
        self.assertEqual(self._post().status_code, 403)

    def test_delivery_detail_payload_carries_receiver_name_for_the_note(self):
        self.delivery.receiver_name = "Hassan"
        self.delivery.save(update_fields=["receiver_name"])
        self.client.force_login(self.viewer)
        response = self.client.get(f"/api/stock/deliveries/{self.delivery.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["receiver_name"], "Hassan")

    def test_it_support_post_returns_shape_without_image_bytes(self):
        self.client.force_login(self.support)
        response = self._post(self._body(signer_name=" Sam ", role_label="Receiver"))
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(
            set(data),
            {"id", "record_type", "record_id", "record_number", "signer_name", "role_label",
             "signed_at", "captured_by", "image_url"},
        )
        self.assertEqual(data["signer_name"], "Sam")
        self.assertEqual(data["record_number"], self.delivery.delivery_number)
        self.assertEqual(data["captured_by"], "sig-support")
        self.assertEqual(data["image_url"], f"/api/stock/signatures/{data['id']}/image/")
        self.assertNotIn("base64", response.content.decode())

    def test_anonymous_is_refused(self):
        self.assertIn(self._list().status_code, (401, 403))
        self.assertIn(self._post().status_code, (401, 403))
        self.assertIn(self.client.get("/api/stock/signatures/1/image/").status_code, (401, 403))

    def test_missing_type_view_permission_is_refused_everywhere(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        self._as_user("no-delivery-view", "view_recordsignature", "add_recordsignature")
        self.assertEqual(self._list().status_code, 403)
        self.assertEqual(self.client.get(f"/api/stock/signatures/{pk}/image/").status_code, 403)
        self.assertEqual(self._post().status_code, 403)

    def test_missing_signature_permission_is_refused(self):
        self._as_user("only-delivery-view", "view_deliveryrecord")
        self.assertEqual(self._list().status_code, 403)
        self.assertEqual(self._post({}).status_code, 403)

    def test_update_and_delete_are_not_allowed(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        for url in ("/api/stock/signatures/", f"/api/stock/signatures/{pk}/image/"):
            for method in ("put", "patch", "delete"):
                response = getattr(self.client, method)(url, {}, content_type="application/json")
                self.assertEqual(response.status_code, 405, f"{method} {url}")

    def test_validation_errors_are_400(self):
        self.client.force_login(self.support)
        self.assertEqual(self._post({}).status_code, 400)
        self.assertEqual(self._post(self._body(type="repair")).status_code, 400)
        self.assertEqual(self._post(self._body(type="")).status_code, 400)
        self.assertEqual(self._post(self._body(id="abc")).status_code, 400)
        self.assertEqual(self._post(self._body(image="")).status_code, 400)
        self.assertEqual(self._post(self._body(image="!!!")).status_code, 400)
        self.assertEqual(self._post(self._body(image=self._data_url(draw=False))).status_code, 400)
        self.assertEqual(self._post(self._body(signer_name="x" * 151)).status_code, 400)
        for blank in ("", "   ", None):
            self.assertEqual(self._post(self._body(signer_name=blank)).status_code, 400)
        body = self._body()
        del body["signer_name"]
        self.assertEqual(self._post(body).status_code, 400)
        self.assertEqual(self._post(self._body(role_label="x" * 51)).status_code, 400)
        self.assertEqual(self._list(type_="repair").status_code, 400)
        self.assertEqual(self.client.get("/api/stock/signatures/").status_code, 400)

    def test_missing_record_is_404_before_bad_image(self):
        self.client.force_login(self.support)
        self.assertEqual(self._post(self._body(id=999999)).status_code, 404)
        self.assertEqual(self._post(self._body(id=999999, image="")).status_code, 404)
        self.assertEqual(self.client.get("/api/stock/signatures/999999/image/").status_code, 404)

    def test_listed_oldest_first(self):
        self.client.force_login(self.support)
        first = self._post(self._body(signer_name="First")).json()["id"]
        second = self._post(self._body(signer_name="Second")).json()["id"]
        self.assertEqual([row["id"] for row in self._list().json()], [first, second])

    def test_image_response_headers(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        response = self.client.get(f"/api/stock/signatures/{pk}/image/")
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertTrue(response.content.startswith(b"\x89PNG"))

    def test_role_permissions(self):
        viewer_perms = {p.split(".")[-1] for p in self.viewer.get_all_permissions()}
        support_perms = {p.split(".")[-1] for p in self.support.get_all_permissions()}
        self.assertIn("view_recordsignature", viewer_perms)
        self.assertNotIn("add_recordsignature", viewer_perms)
        self.assertIn("add_recordsignature", support_perms)
        self.assertNotIn("delete_recordsignature", support_perms)

    def test_cancelled_delivery_can_still_be_signed_and_listed(self):
        from apps.stock import services

        delivery = services.create_delivery_record(unit_ids=[self.unit.pk], client_name_input="Acme")
        services.cancel_delivery_record(delivery, cancel_reason="Test")
        self.client.force_login(self.support)
        response = self._post(self._body(id=delivery.pk))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(self._list(id_=delivery.pk).json()), 1)

    def test_no_stock_side_effects_through_api(self):
        self.client.force_login(self.support)
        movements = StockMovement.objects.count()
        self._post()
        self.unit.refresh_from_db()
        self.assertEqual(self.unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(StockMovement.objects.count(), movements)

    def test_history_row_visible_through_record_history(self):
        self.client.force_login(self.support)
        self._post(self._body(signer_name="Sam", role_label="Receiver"))
        self.client.force_login(self.viewer)
        rows = self.client.get(
            "/api/stock/record-history/", {"type": "delivery", "id": self.delivery.pk}
        ).json()
        self.assertEqual(rows[0]["field_label"], "Signature added")
        self.assertEqual(rows[0]["new_value"], "Sam (Receiver)")

    @override_settings(
        STORAGES={
            "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
            "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
        }
    )
    def test_initial_data_permissions_and_api_url(self):
        self.client.force_login(self.viewer)
        data = self.client.get("/").context["initial_data"]
        self.assertTrue(data["permissions"]["canViewSignature"])
        self.assertFalse(data["permissions"]["canAddSignature"])
        self.assertEqual(data["api"]["signatures"], "/api/stock/signatures/")
        self.client.force_login(self.support)
        data = self.client.get("/").context["initial_data"]
        self.assertTrue(data["permissions"]["canAddSignature"])


    def test_admin_is_read_only(self):
        model_admin = admin.site._registry[RecordSignature]
        request = RequestFactory().get("/")
        request.user = User.objects.create_superuser("sig-root", "r@example.com", "pw")
        self.assertFalse(model_admin.has_add_permission(request))
        self.assertFalse(model_admin.has_change_permission(request))
        self.assertFalse(model_admin.has_delete_permission(request))

    def test_each_signable_type_creates_and_lists_with_its_number(self):
        records = {
            "receiving": (ReceivingRecord.objects.create(), "receiving_number"),
            "issue": (IssueRecord.objects.create(issued_to="Alex"), "issue_number"),
            "client_return": (ClientReturnRecord.objects.create(), "return_number"),
        }
        self.client.force_login(self.support)
        for record_type, (record, attr) in records.items():
            response = self._post(self._body(type=record_type, id=record.pk))
            self.assertEqual(response.status_code, 201, record_type)
            self.assertEqual(response.json()["record_number"], getattr(record, attr))
            rows = self._list(type_=record_type, id_=record.pk).json()
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["record_type"], record_type)

    def test_boundary_dimensions_accepted(self):
        image = Image.new("RGBA", (1600, 800), (255, 255, 255, 0))
        image.putpixel((5, 5), (0, 0, 0, 255))
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        self.client.force_login(self.support)
        body = self._body(image=base64.b64encode(buffer.getvalue()).decode())
        self.assertEqual(self._post(body).status_code, 201)

    def test_payload_at_size_cap_accepted_and_one_over_rejected(self):
        from .signatures import MAX_IMAGE_BYTES

        base = base64.b64decode(self._data_url().split(",", 1)[1])
        self.client.force_login(self.support)
        at_cap = base + b"\0" * (MAX_IMAGE_BYTES - len(base))
        over = at_cap + b"\0"
        self.assertEqual(self._post(self._body(image=base64.b64encode(at_cap).decode())).status_code, 201)
        self.assertEqual(self._post(self._body(image=base64.b64encode(over).decode())).status_code, 400)

    def test_malformed_json_from_viewer_is_403(self):
        self.client.force_login(self.viewer)
        response = self.client.post("/api/stock/signatures/", "{not json", content_type="application/json")
        self.assertEqual(response.status_code, 403)

    def test_image_route_hides_existence_from_unauthorised_user(self):
        self.client.force_login(self.support)
        pk = self._post().json()["id"]
        self._as_user("no-sig-perms")
        self.assertEqual(self.client.get(f"/api/stock/signatures/{pk}/image/").status_code, 403)
        self.assertEqual(self.client.get("/api/stock/signatures/999999/image/").status_code, 403)


class StaffStockTestMixin:
    """Shared data for stock meant for an office employee."""

    def setUp(self):
        category = Category.objects.create(name="Scanners")
        brand = Brand.objects.create(brandname="Zebra")
        model = ProductModel.objects.create(brand=brand, modelname="DS22")
        self.product = Product.objects.create(descript="Zebra scanner", category=category, model=model)
        self.employee = InternalParty.objects.create(kind=InternalParty.KIND_EMPLOYEE, name="Rami")
        self.user = User.objects.create_user(username="stock-staff", password="test-pass")

    def _unit(self, serial, status=ProductUnit.STATUS_AVAILABLE):
        return ProductUnit.objects.create(product=self.product, serial_number=serial, status=status)

    def _movements(self, unit):
        """The unit's movement types, oldest first."""
        rows = StockMovement.objects.filter(product_unit=unit).order_by("movement_date", "crdate", "pk")
        return [row.movement_type for row in rows]

    def _login(self, *codenames):
        """A user holding exactly these permissions; call again to change them."""
        user, _created = User.objects.get_or_create(username="limited-staff")
        user.groups.clear()
        user.user_permissions.set(Permission.objects.filter(codename__in=codenames))
        self.client.force_login(User.objects.get(pk=user.pk))


class AssignFromReservationTests(StaffStockTestMixin, TestCase):
    NOT_STAFF = "Only reservations for an employee can be assigned. Client reservations are delivered."

    def setUp(self):
        super().setUp()
        self.units = [self._unit("AFR-1"), self._unit("AFR-2")]
        self.reservation = create_reservation_record(
            unit_ids=[unit.pk for unit in self.units],
            reserved_for_type=ReservationRecord.TYPE_INTERNAL,
            reserved_for_internal=self.employee,
            reserved_by=self.user,
        )

    def _assign(self, reservation=None, unit_ids=None, **kwargs):
        return create_issue_record(
            unit_ids=unit_ids or [unit.pk for unit in self.units],
            from_reservation=reservation or self.reservation,
            issued_by=self.user,
            **kwargs,
        )

    def _assert_refused(self, message, **kwargs):
        before = StockMovement.objects.count()
        issues = IssueRecord.objects.count()
        with self.assertRaisesMessage(ValidationError, message):
            self._assign(**kwargs)
        self.assertEqual(StockMovement.objects.count(), before)
        self.assertEqual(IssueRecord.objects.count(), issues)

    def test_assigning_a_reservation_releases_then_assigns(self):
        issue = self._assign()

        self.reservation.refresh_from_db()
        self.assertEqual(self.reservation.status, ReservationRecord.STATUS_RELEASED)
        self.assertEqual(self.reservation.release_reason, "Assigned to Rami")
        self.assertFalse(self.reservation.items.filter(isactive=True).exists())
        self.assertEqual(issue.from_reservation, self.reservation)
        self.assertEqual(issue.assigned_to, self.employee)
        for unit in self.units:
            unit.refresh_from_db()
            self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)
            self.assertEqual(self._movements(unit), ["reserved", "reservation_released", "issued"])
            dates = StockMovement.objects.filter(product_unit=unit).exclude(movement_type="reserved")
            self.assertEqual({row.movement_date for row in dates}, {issue.issue_date})

    def test_client_supplier_and_closed_reservations_are_refused(self):
        client_reservation = create_reservation_record(
            unit_ids=[self._unit("AFR-C").pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Acme",
        )
        supplier_reservation = create_reservation_record(
            unit_ids=[self._unit("AFR-S").pk],
            reserved_for_type=ReservationRecord.TYPE_SUPPLIER,
            supplier_name_input="Parts Co",
        )
        for reservation in (client_reservation, supplier_reservation):
            self._assert_refused(
                self.NOT_STAFF,
                reservation=reservation,
                unit_ids=[item.product_unit_id for item in reservation.items.all()],
                assigned_to=self.employee,
            )
        release_reservation_record(self.reservation, release_reason="Not needed")
        self._assert_refused("Only active reservations can be assigned.")

    def test_partial_unit_list_is_refused(self):
        self._assert_refused(
            "An assignment from a reservation must include all of that reservation's units.",
            unit_ids=[self.units[0].pk],
        )

    def test_date_before_reservation_is_refused(self):
        self._assert_refused(
            "Assignment date cannot be before the reservation date.",
            issue_date=timezone.localdate() - timedelta(days=1),
        )

    def test_second_assign_is_refused(self):
        self._assign()
        self._assert_refused("Only active reservations can be assigned.")

    def test_failed_assignment_leaves_the_reservation_active(self):
        self._assert_refused(
            "Expected return date cannot be before the assignment date.",
            issue_date=timezone.localdate(),
            expected_return_date=timezone.localdate() - timedelta(days=1),
        )
        self.reservation.refresh_from_db()
        self.assertEqual(self.reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(
            {unit.status for unit in ProductUnit.objects.filter(pk__in=[u.pk for u in self.units])},
            {ProductUnit.STATUS_RESERVED},
        )

    def test_api_needs_assignment_and_reservation_permissions(self):
        needed = ("add_issuerecord", "change_reservationrecord", "change_productunit")
        payload = {
            "from_reservation": self.reservation.pk,
            "unit_ids": [unit.pk for unit in self.units],
        }
        for missing in needed:
            self._login(*[code for code in needed if code != missing])
            response = self.client.post("/api/stock/issues/", payload, content_type="application/json")
            self.assertEqual(response.status_code, 403, missing)
        self.assertFalse(IssueRecord.objects.exists())

        self._login(*needed, "view_issuerecord", "view_reservationrecord")
        response = self.client.post("/api/stock/issues/", payload, content_type="application/json")
        self.assertEqual(response.status_code, 201, response.content)
        issue = response.json()
        self.assertEqual(issue["from_reservation"], self.reservation.pk)
        self.assertEqual(issue["from_reservation_number"], self.reservation.reservation_number)
        detail = self.client.get(f"/api/stock/issues/{issue['id']}/").json()
        self.assertEqual(detail["from_reservation_number"], self.reservation.reservation_number)
        reservation = self.client.get(f"/api/stock/reservations/{self.reservation.pk}/").json()
        self.assertEqual(reservation["assignment"]["issue_number"], issue["issue_number"])
        listed = self.client.get("/api/stock/reservations/").json()
        self.assertEqual(listed[0]["assignment"]["id"], issue["id"])


class ReceivingDestinationTests(StaffStockTestMixin, TestCase):
    """Receive Stock can leave stock available, reserve it, or assign it."""

    def _items(self, *serial_lines, reserve=True):
        return [
            {"product": self.product, "quantity": len(serials), "serial_numbers": list(serials), "reserve": reserve}
            for serials in serial_lines
        ]

    def _receive(self, items=None, **kwargs):
        return create_receiving_record(
            items=items or self._items(["RCD-1", "RCD-2"]), created_by=self.user, **kwargs
        )

    def _assert_nothing_saved(self, message, **kwargs):
        with self.assertRaisesMessage(ValidationError, message):
            self._receive(**kwargs)
        self.assertFalse(ReceivingRecord.objects.exists())
        self.assertFalse(ProductUnit.objects.exists())
        self.assertFalse(IssueRecord.objects.exists())
        self.assertFalse(ReservationRecord.objects.exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_receive_and_assign_writes_received_then_issued(self):
        received = timezone.localdate() - timedelta(days=3)
        receiving = self._receive(
            items=self._items(["RCD-1", "RCD-2"]) + self._items(["RCD-3"], reserve=False),
            assign_to=self.employee,
            received_date=received,
        )

        issue = IssueRecord.objects.get()
        self.assertEqual(receiving.created_assignment, issue)
        self.assertIsNone(receiving.created_reservation)
        self.assertEqual(issue.assigned_to, self.employee)
        self.assertEqual(issue.issue_date, received)
        self.assertIsNone(issue.expected_return_date)
        self.assertEqual(issue.reason, f"Assigned on receipt {receiving.receiving_number}")
        for serial in ("RCD-1", "RCD-2"):
            unit = ProductUnit.objects.get(serial_number=serial)
            self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)
            self.assertEqual(self._movements(unit), ["received", "issued"])
        kept = ProductUnit.objects.get(serial_number="RCD-3")
        self.assertEqual(kept.status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(self._movements(kept), ["received"])

    def test_receive_and_reserve_for_employee_writes_received_then_reserved(self):
        receiving = self._receive(reserve_internal_name_input="Nour")

        reservation = ReservationRecord.objects.get()
        self.assertEqual(receiving.created_reservation, reservation)
        self.assertIsNone(receiving.created_assignment)
        self.assertEqual(reservation.reserved_for_type, ReservationRecord.TYPE_INTERNAL)
        self.assertEqual(reservation.reserved_for_internal.name, "Nour")
        self.assertEqual(reservation.reason, f"Reserved on receipt {receiving.receiving_number}")
        unit = ProductUnit.objects.get(serial_number="RCD-1")
        self.assertEqual(self._movements(unit), ["received", "reserved"])

    def test_two_destinations_are_refused(self):
        for kwargs in (
            {"assign_to": self.employee, "reserve_client_name_input": "Acme"},
            {"reserve_for_internal": self.employee, "reserve_client_name_input": "Acme"},
            {"assign_to": self.employee, "reserve_for_internal": self.employee},
        ):
            with self.subTest(kwargs=sorted(kwargs)):
                self._assert_nothing_saved("Choose only one destination for the received stock.", **kwargs)

    def test_no_ticked_line_is_refused(self):
        for kwargs, message in (
            ({"assign_to": self.employee}, "assign it to the employee."),
            ({"reserve_for_internal": self.employee}, "reserve it for the employee."),
            ({"reserve_client_name_input": "Acme"}, "reserve it for the client."),
        ):
            with self.subTest(message=message):
                self._assert_nothing_saved(
                    f"Tick at least one received line to {message}",
                    items=self._items(["RCD-1"], reserve=False),
                    **kwargs,
                )

    def test_failed_assignment_saves_nothing(self):
        self._assert_nothing_saved(
            "Employee name must be 150 characters or fewer.", assign_to_name_input="x" * 151
        )
        self.assertEqual(list(InternalParty.objects.values_list("name", flat=True)), ["Rami"])

    def test_repeated_submit_assigns_once(self):
        first = self._receive(assign_to=self.employee, idempotency_key="twice")
        second = self._receive(assign_to=self.employee, idempotency_key="twice")

        self.assertEqual(first.pk, second.pk)
        self.assertEqual(IssueRecord.objects.count(), 1)
        self.assertEqual(self._movements(ProductUnit.objects.get(serial_number="RCD-1")), ["received", "issued"])

    def _post(self, **extra):
        return self.client.post(
            "/api/stock/receiving-records/",
            {
                "supplier_name_input": "Parts Co",
                "item_inputs": [{"product": self.product.pk, "quantity": 2, "auto_serial_count": 2}],
                **extra,
            },
            content_type="application/json",
        )

    def test_api_assigns_generic_units_and_returns_the_assignment(self):
        self._login("add_receivingrecord", "add_productunit", "add_issuerecord", "change_productunit")

        response = self._post(assign_to_name_input="Maya", assign_to_kind_input="employee")

        self.assertEqual(response.status_code, 201, response.content)
        issue = IssueRecord.objects.get()
        self.assertEqual(
            response.json()["assignment"],
            {"id": issue.pk, "issue_number": issue.issue_number, "issued_to": "Maya"},
        )
        self.assertIsNone(response.json()["reservation"])
        units = ProductUnit.objects.all()
        self.assertEqual({(u.status, u.serial_is_generated) for u in units}, {("issued", True)})

    def test_api_permission_pairs(self):
        base = ("add_receivingrecord", "add_productunit")
        destinations = (
            ({"assign_to": self.employee.pk}, ("add_issuerecord", "change_productunit")),
            ({"reserve_for_internal": self.employee.pk}, ("add_reservationrecord", "change_productunit")),
            ({"reserve_internal_name_input": "Maya"}, ("add_reservationrecord", "change_productunit")),
            ({"assign_to_name_input": "Maya"}, ("add_issuerecord", "change_productunit")),
        )
        for payload, pair in destinations:
            for missing in pair:
                with self.subTest(payload=sorted(payload), missing=missing):
                    self._login(*base, *[code for code in pair if code != missing])
                    self.assertEqual(self._post(**payload).status_code, 403)
                    self.assertFalse(ReceivingRecord.objects.exists())
        self._login(*base)
        self.assertEqual(self._post().status_code, 201)


class AssignedWordingTests(StaffStockTestMixin, TestCase):
    """An assignment with no expected return date reads "Assigned"; a dated one
    stays temporary."""

    def setUp(self):
        super().setUp()
        self.kept = self._unit("AWT-KEPT")
        self.lent = self._unit("AWT-LENT")
        self.assignment = create_issue_record(unit_ids=[self.kept.pk], assigned_to=self.employee)
        self.loan = create_issue_record(
            unit_ids=[self.lent.pk],
            assigned_to=self.employee,
            expected_return_date=timezone.localdate() + timedelta(days=5),
        )
        self.viewer = User.objects.create_superuser(
            username="wording", email="wording@example.com", password="test-pass"
        )
        self.client.force_login(self.viewer)

    def _units(self):
        response = self.client.get("/api/stock/product-units/", {"with_location": "1"})
        return {row["serial_number"]: row for row in response.json()}

    def test_unit_status_label(self):
        rows = self._units()

        self.assertEqual(rows["AWT-KEPT"]["status_label"], "Assigned")
        self.assertEqual(rows["AWT-KEPT"]["status"], "issued")
        self.assertEqual(rows["AWT-KEPT"]["location"]["text"], "With Rami")
        self.assertEqual(rows["AWT-LENT"]["status_label"], "Issued")

    def test_record_item_lines_use_the_same_label(self):
        for issue, label in ((self.assignment, "Assigned"), (self.loan, "Issued")):
            record = self.client.get(f"/api/stock/issues/{issue.pk}/").json()
            self.assertEqual(record["items"][0]["product_unit_status_label"], label)

    def test_a_returned_unit_reads_available_again(self):
        return_issue_record(self.assignment, return_reason="Back")

        self.assertEqual(self._units()["AWT-KEPT"]["status_label"], "Available")

    def test_movement_and_journey_labels(self):
        movements = self.client.get(f"/api/stock/products/{self.product.pk}/movements/").json()
        labels = {row["serial_number"]: row["movement_type_label"] for row in movements}
        self.assertEqual(labels, {"AWT-KEPT": "Assigned", "AWT-LENT": "Issued"})
        journey = self.client.get(f"/api/stock/product-units/{self.kept.pk}/journey/").json()
        self.assertIn(f"Assigned to Rami ({self.assignment.issue_number})", str(journey))

    def test_journey_steps_link_to_their_records(self):
        receiving = create_receiving_record(
            items=[{"product": self.product, "quantity": 1, "serial_numbers": ["AWT-LINK"]}],
            reserve_for_internal=self.employee,
        )
        reservation = receiving.created_reservation
        issue = create_issue_record(
            unit_ids=[item.product_unit_id for item in reservation.items.all()],
            from_reservation=reservation,
        )
        unit = ProductUnit.objects.get(serial_number="AWT-LINK")

        journey = self.client.get(f"/api/stock/product-units/{unit.pk}/journey/").json()

        self.assertEqual(
            [step["href"] for step in journey],
            [
                f"/operations/receiving/{receiving.pk}/",
                f"/operations/reservations/{reservation.pk}/",
                f"/operations/reservations/{reservation.pk}/",
                f"/operations/issues/{issue.pk}/",
            ],
        )

    def test_search_and_recent_activity(self):
        groups = self.client.get("/api/stock/search/", {"q": "AWT-KEPT"}).json()["groups"]
        units = next(group for group in groups if group["key"] == "stock_units")
        self.assertEqual(units["results"][0]["subtitle"], "Zebra scanner - Assigned - Rami")
        groups = self.client.get("/api/stock/search/", {"q": self.assignment.issue_number}).json()["groups"]
        self.assertEqual([group["label"] for group in groups], ["Assignments"])

        activity = self.client.get("/api/stock/recent-activity/").json()["results"]
        rows = {row["reference"]: (row["type"], row["status"]) for row in activity}
        self.assertEqual(rows[self.assignment.issue_number], ("Assignment", "Assigned"))
        self.assertEqual(rows[self.loan.issue_number], ("Assignment", "Temporary"))

    def test_command_center_wording(self):
        self.loan.expected_return_date = timezone.localdate() - timedelta(days=1)
        self.loan.save(update_fields=("expected_return_date",))

        dashboard = build_dashboard(self.viewer)

        operations = next(s for s in dashboard["sections"] if s["key"] == "operations")
        stat = next(s for s in operations["stats"] if s["key"] == "active_assignments")
        # Only the dated assignment is counted; the kept one is not pending work.
        self.assertEqual((stat["label"], stat["value"]), ("Temporary assignments", 1))
        self.assertEqual(stat["href"], "/operations/pending/")
        overdue = next(r for r in dashboard["attention"] if r["key"] == "overdue_assignments")
        self.assertEqual(overdue["label"], "temporary assignment is overdue")

    def test_a_permanent_assignment_is_not_pending_work(self):
        return_issue_record(self.loan, return_reason="Back")

        dashboard = build_dashboard(self.viewer)
        operations = next(s for s in dashboard["sections"] if s["key"] == "operations")
        stat = next(s for s in operations["stats"] if s["key"] == "active_assignments")
        kpi = next(
            item
            for item in self.client.get("/").context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(stat["value"], 0)
        self.assertNotIn("overdue_assignments", [row["key"] for row in dashboard["attention"]])
        self.assertEqual((kpi["value"], kpi["detail"]), ("0", "Nothing awaiting action"))
        # It still shows as Assigned on the unit lists and the product page.
        self.assertEqual(self._units()["AWT-KEPT"]["status_label"], "Assigned")

    def test_pending_page_and_assignment_card_count_only_dated_assignments(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        pending = source[source.index("function PendingActionsPage"):source.index("function ReservationRecordsTable")]
        listing = source[source.index("function IssueRecordsPage"):source.index("function IssueRecordsTable")]

        self.assertIn('["issues", data.api.issues, "assignment records", isTemporaryAssignment]', pending)
        self.assertIn("records.filter(isTemporaryAssignment).length", listing)

    def test_unit_list_queries_do_not_grow_with_assigned_units(self):
        with CaptureQueriesContext(connection) as before:
            self.client.get("/api/stock/product-units/")
        units = [self._unit(f"AWT-X{number}") for number in range(4)]
        create_issue_record(unit_ids=[unit.pk for unit in units], assigned_to=self.employee)
        with CaptureQueriesContext(connection) as after:
            self.client.get("/api/stock/product-units/")
        self.assertEqual(len(after), len(before))


class UnitPartyTests(StaffStockTestMixin, TestCase):
    """Unit lists, movements, the journey and search name the client, employee or
    supplier involved."""

    def setUp(self):
        super().setUp()
        self.supplier = Supplier.objects.create(name="Parts Co")
        self.receiving = create_receiving_record(
            supplier=self.supplier,
            items=[{"product": self.product, "quantity": 4, "serial_numbers": ["UPT-1", "UPT-2", "UPT-3", "UPT-4"]}],
        )
        self.sold, self.assigned, self.reserved, self.repair = (
            ProductUnit.objects.get(serial_number=f"UPT-{number}") for number in range(1, 5)
        )
        create_delivery_record(unit_ids=[self.sold.pk], client_name_input="Acme Bank")
        create_issue_record(unit_ids=[self.assigned.pk], assigned_to=self.employee)
        create_reservation_record(
            unit_ids=[self.reserved.pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Cedar Cafe",
        )
        create_repair_record(
            unit_ids=[self.repair.pk],
            repair_reason="Broken",
            vendor_name_input="Fix Co",
            source=RepairRecord.SOURCE_INTERNAL_PARTY,
            source_internal_name_input="Maya",
        )
        admin_user = User.objects.create_superuser(
            username="party-admin", email="party@example.com", password="test-pass"
        )
        self.client.force_login(admin_user)

    def _units(self, **params):
        response = self.client.get("/api/stock/product-units/", {"with_location": "1", **params})
        self.assertEqual(response.status_code, 200, response.content)
        return {row["serial_number"]: row for row in response.json()}

    def test_each_unit_says_who_has_it(self):
        rows = self._units(product=self.product.pk)

        self.assertEqual(
            {serial: (row["location"]["text"], row["location"].get("holder")) for serial, row in rows.items()},
            {
                "UPT-1": ("Delivered to Acme Bank", "Acme Bank"),
                "UPT-2": ("With Rami", "Rami"),
                "UPT-3": ("Reserved for Cedar Cafe", "Cedar Cafe"),
                "UPT-4": ("At Fix Co, for Maya", "Fix Co"),
            },
        )

    def test_search_finds_units_by_the_party_holding_them(self):
        for query, serial in (("acme", "UPT-1"), ("rami", "UPT-2"), ("cedar", "UPT-3"), ("maya", "UPT-4"), ("fix co", "UPT-4")):
            with self.subTest(query=query):
                self.assertEqual(set(self._units(q=query)), {serial})
        # "With" and "Delivered" are wording, not names.
        self.assertEqual(self._units(q="delivered"), {})

    def test_search_without_locations_is_unchanged(self):
        response = self.client.get("/api/stock/product-units/", {"q": "rami"})
        self.assertEqual(response.json(), [])

    def test_a_former_holder_is_not_matched(self):
        issue = IssueRecord.objects.get()
        return_issue_record(issue, return_reason="Back")

        self.assertEqual(self._units(q="rami"), {})

    def test_movements_name_the_party(self):
        movements = self.client.get(f"/api/stock/products/{self.product.pk}/movements/").json()
        parties = {
            (row["serial_number"], row["movement_type"]): row["party"] and (row["party"]["type"], row["party"]["name"])
            for row in movements
        }

        self.assertEqual(parties[("UPT-1", "received")], ("supplier", "Parts Co"))
        self.assertEqual(parties[("UPT-1", "delivered")], ("client", "Acme Bank"))
        self.assertEqual(parties[("UPT-2", "issued")], ("internal", "Rami"))
        self.assertEqual(parties[("UPT-3", "reserved")], ("client", "Cedar Cafe"))
        self.assertEqual(parties[("UPT-4", "sent_to_repair")], ("supplier", "Fix Co"))
        delivered = next(row for row in movements if row["movement_type"] == "delivered")
        self.assertEqual(delivered["party"]["id"], Client.objects.get(name="Acme Bank").pk)

    def test_journey_steps_name_the_party(self):
        def labels(unit):
            steps = self.client.get(f"/api/stock/product-units/{unit.pk}/journey/").json()
            return [step["label"] for step in steps]

        number = self.receiving.receiving_number
        issue = IssueRecord.objects.get()
        self.assertEqual(
            labels(self.assigned),
            [f"Received from Parts Co ({number})", f"Assigned to Rami ({issue.issue_number})"],
        )
        return_issue_record(issue, return_reason="Back")
        self.assertEqual(labels(self.assigned)[-1], f"Issue Returned by Rami ({issue.issue_number})")
        reservation = ReservationRecord.objects.get()
        self.assertEqual(labels(self.reserved)[-1], f"Reserved for Cedar Cafe ({reservation.reservation_number})")

    def test_global_search_says_who_has_the_unit(self):
        groups = self.client.get("/api/stock/search/", {"q": "UPT-1"}).json()["groups"]
        units = next(group for group in groups if group["key"] == "stock_units")
        self.assertEqual(units["results"][0]["subtitle"], "Zebra scanner - Sold - Acme Bank")


# ---------------------------------------------------------------------------
# Client upgrade tracking: see docs/superpowers/specs/2026-11-30-client-upgrade-tracking-design.md
# ---------------------------------------------------------------------------


class UpdaterMigrationTests(TransactionTestCase):
    """0047-0049 move the free-text updater of client upgrades into the catalogue."""

    BEFORE = [("bim_stock", "0046_issuerecord_from_reservation")]
    AFTER = [("bim_stock", "0049_replace_updater_text")]
    TEXTS = (" 741 ", "741", "v741", "V741", "", "   ", "7४1", "740")

    def _migrate(self, target):
        executor = MigrationExecutor(connection)
        executor.migrate(target)
        executor.loader.build_graph()
        return executor.loader.project_state(target).apps

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_lookalike_key_groups_the_same_updater_written_differently(self):
        import importlib

        key = importlib.import_module(
            "apps.stock.migrations.0048_link_upgrade_updaters"
        ).lookalike_key
        for variant in ("v741", "V 741", "ver.741", "Updater 741", "0741", "#741", "741."):
            with self.subTest(variant=variant):
                self.assertEqual(key(variant), key("741"))
        self.assertNotEqual(key("742"), key("741"))
        self.assertNotEqual(key("7410"), key("741"))

    def test_text_values_become_updaters_and_reverse_restores_the_text(self):
        from contextlib import redirect_stdout
        from io import StringIO

        old = self._migrate(self.BEFORE)
        Record = old.get_model("bim_stock", "ClientUpgradeRecord")
        for index, text in enumerate(self.TEXTS, start=1):
            Record.objects.create(
                upgrade_number=f"UPG-2026-{index:04d}", client_name=f"Client {index}", updater=text
            )

        with redirect_stdout(StringIO()) as out:
            new = self._migrate(self.AFTER)

        Updater = new.get_model("bim_stock", "Updater")
        Record = new.get_model("bim_stock", "ClientUpgradeRecord")
        self.assertEqual(
            sorted(Updater.objects.values_list("number", flat=True)),
            sorted({"741", "v741", "V741", "7४1", "740"}),
        )
        linked = {
            row.upgrade_number: row.updater.number if row.updater else None
            for row in Record.objects.select_related("updater")
        }
        self.assertEqual(
            [linked[f"UPG-2026-{index:04d}"] for index in range(1, 9)],
            ["741", "741", "v741", "V741", None, None, "7४1", "740"],
        )
        report = out.getvalue()
        # Printable on a Windows console whatever the old text held.
        self.assertTrue(report.isascii(), report)
        self.assertIn("Look-alike values, NOT merged", report)
        lookalikes = report[report.index("Look-alike values, NOT merged"):]
        self.assertIn("'741', 'v741', 'V741'", lookalikes)
        self.assertNotIn("'740'", lookalikes)
        self.assertIn("UPG-2026-0005", report)  # listed as having no updater

        old = self._migrate(self.BEFORE)
        texts = list(
            old.get_model("bim_stock", "ClientUpgradeRecord")
            .objects.order_by("upgrade_number")
            .values_list("updater", flat=True)
        )
        self.assertEqual(texts, [text.strip() for text in self.TEXTS])


class UpgradeTrackingTestCase(TestCase):
    """Users and helpers shared by the upgrade tracking tests."""

    def setUp(self):
        self.viewer = self._member("up-viewer", "Viewer")
        self.support = self._member("up-support", "IT Support")
        self.acme = Client.objects.create(name="Acme")
        self.u741 = Updater.objects.create(number="741")

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        return user

    def _user(self, username, *codenames):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.clear()
        for codename in codenames:
            user.user_permissions.add(Permission.objects.get(codename=codename))
        return user

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _patch(self, url, data):
        return self.client.patch(url, data, content_type="application/json")

    def _upgrade(self, client=None, **fields):
        client = client or self.acme
        fields.setdefault("updater", self.u741)
        return ClientUpgradeRecord.objects.create(client=client, client_name=client.name, **fields)


class UpdaterApiTests(UpgradeTrackingTestCase):
    def test_viewer_reads_but_cannot_write(self):
        self.client.force_login(self.viewer)

        self.assertEqual(self.client.get("/api/stock/updaters/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/stock/updaters/{self.u741.pk}/").status_code, 200)
        self.assertEqual(self._post("/api/stock/updaters/", {"number": "742"}).status_code, 403)
        self.assertEqual(
            self._patch(f"/api/stock/updaters/{self.u741.pk}/", {"notes": "x"}).status_code, 403
        )
        self.assertEqual(Updater.objects.count(), 1)

    def test_a_user_without_updater_permission_sees_nothing(self):
        self.client.force_login(self._user("up-nobody"))

        self.assertEqual(self.client.get("/api/stock/updaters/").status_code, 403)
        self.assertEqual(self.client.get(f"/api/stock/updaters/{self.u741.pk}/").status_code, 403)

    def test_it_support_creates_and_edits_with_history(self):
        self.client.force_login(self.support)

        created = self._post(
            "/api/stock/updaters/", {"number": " 742 ", "release_date": "2026-11-20", "notes": "Autumn"}
        )
        self.assertEqual(created.status_code, 201, created.content)
        body = created.json()
        self.assertEqual((body["number"], body["release_date"], body["isactive"]), ("742", "2026-11-20", True))
        self.assertEqual(body["created_by_name"], "up-support")

        edited = self._patch(
            f"/api/stock/updaters/{body['id']}/",
            {"release_date": None, "isactive": False, "number": "742A"},
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        updater = Updater.objects.get(pk=body["id"])
        self.assertEqual((updater.number, updater.release_date, updater.isactive), ("742A", None, False))
        history = self.client.get("/api/stock/record-history/", {"type": "updater", "id": updater.pk}).json()
        self.assertEqual(
            {(row["field_label"], row["old_value"], row["new_value"]) for row in history},
            {
                ("Release date", "2026-11-20", ""),
                ("Updater number", "742", "742A"),
                ("Active", "Yes", "No"),
            },
        )
        self.assertEqual(history[0]["changed_by_name"], "up-support")

    def test_number_is_required_trimmed_and_unique_ignoring_case(self):
        self.client.force_login(self.support)
        Updater.objects.create(number="741a")

        for number in ("", "   ", "741", " 741 ", "741A", "x" * 51):
            with self.subTest(number=number):
                self.assertEqual(
                    self._post("/api/stock/updaters/", {"number": number}).status_code, 400
                )
        duplicate = self._post("/api/stock/updaters/", {"number": "741A"})
        self.assertIn("already exists", duplicate.content.decode())
        rename = self._patch(f"/api/stock/updaters/{self.u741.pk}/", {"number": "741A"})
        self.assertEqual(rename.status_code, 400)
        self.u741.refresh_from_db()
        self.assertEqual(self.u741.number, "741")
        self.assertEqual(Updater.objects.count(), 2)

    def test_a_legacy_lookalike_pair_stays_editable(self):
        lower = Updater.objects.create(number="v741")
        Updater.objects.create(number="V741")
        self.client.force_login(self.support)

        response = self._patch(f"/api/stock/updaters/{lower.pk}/", {"number": "v741", "isactive": False})

        self.assertEqual(response.status_code, 200, response.content)

    def test_nobody_deletes(self):
        for group in ("Administrator", "IT Support", "Viewer"):
            with self.subTest(group=group):
                codenames = set(
                    Group.objects.get(name=group).permissions.values_list("codename", flat=True)
                )
                self.assertIn("view_updater", codenames)
                self.assertFalse(codenames & {"delete_updater", "delete_clientupgraderecord"})
                self.assertEqual("add_updater" in codenames, group != "Viewer")
                self.assertEqual("change_updater" in codenames, group != "Viewer")
        superuser = User.objects.create_superuser("up-root", "root@example.com", "test-pass")
        request = RequestFactory().get("/")
        request.user = superuser
        for model in (Updater, ClientUpgradeRecord):
            self.assertFalse(admin.site._registry[model].has_delete_permission(request))
        self.client.force_login(superuser)
        self.assertEqual(self.client.delete(f"/api/stock/updaters/{self.u741.pk}/").status_code, 405)
        record = self._upgrade()
        self.assertEqual(self.client.delete(f"/api/stock/client-upgrades/{record.pk}/").status_code, 405)

    def test_list_counts_search_and_counts_need_the_upgrade_permission(self):
        today = timezone.localdate()
        self._upgrade(upgrade_date=today - timedelta(days=1))
        self._upgrade(upgrade_date=today)
        self._upgrade()
        self._upgrade(status="upgraded", upgrade_date=today)
        self._upgrade(status="cancelled")
        Updater.objects.create(number="740", notes="spring release")
        self.client.force_login(self.viewer)

        rows = {row["number"]: row for row in self.client.get("/api/stock/updaters/").json()}
        self.assertEqual(
            [rows["741"][key] for key in ("overdue_count", "planned_count", "upgraded_count")], [1, 2, 1]
        )
        self.assertEqual(rows["740"]["upgraded_count"], 0)
        found = self.client.get("/api/stock/updaters/", {"q": "spring"}).json()
        self.assertEqual([row["number"] for row in found], ["740"])

        self.client.force_login(self._user("up-updaters-only", "view_updater"))
        only = self.client.get(f"/api/stock/updaters/{self.u741.pk}/").json()
        self.assertIsNone(only["upgraded_count"])
        self.assertIsNone(only["overdue_count"])

    def test_global_search_finds_updaters_including_inactive_ones(self):
        Updater.objects.create(number="739", isactive=False, release_date=date(2025, 3, 2))
        self.client.force_login(self.viewer)

        groups = self.client.get("/api/stock/search/", {"q": "739"}).json()["groups"]
        group = next(group for group in groups if group["key"] == "updaters")
        result = group["results"][0]
        self.assertEqual(group["label"], "Updaters")
        self.assertEqual(result["title"], "739")
        self.assertEqual(result["subtitle"], "Released 02 Mar 2025 - Inactive")
        self.assertEqual(result["href"], f"/operations/updaters/{result['id']}/")

        self.client.force_login(self._user("up-search-none", "view_client"))
        keys = [g["key"] for g in self.client.get("/api/stock/search/", {"q": "739"}).json()["groups"]]
        self.assertNotIn("updaters", keys)


class ClientUpgradeScheduleTests(UpgradeTrackingTestCase):
    """Planned time, assignee and the updater link on an upgrade record."""

    def setUp(self):
        super().setUp()
        self.tech = User.objects.create_user(
            username="rami", password="test-pass", first_name="Rami", last_name="Haddad",
            email="rami@example.com",
        )
        self.client.force_login(self.support)

    def _create(self, **data):
        data.setdefault("client", self.acme.pk)
        return self._post("/api/stock/client-upgrades/", data)

    def test_create_with_updater_time_and_assignee(self):
        response = self._create(
            upgrade_date="2026-12-03", upgrade_time="14:30", updater=self.u741.pk, assigned_to=self.tech.pk
        )

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            (body["updater"], body["updater_number"], body["upgrade_time"]),
            (self.u741.pk, "741", "14:30:00"),
        )
        self.assertEqual((body["assigned_to"], body["assigned_to_name"]), (self.tech.pk, "Rami Haddad"))
        self.assertFalse(body["assigned_to_me"])

    def test_all_scheduling_fields_are_optional(self):
        response = self._create()

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(
            (body["updater"], body["updater_number"], body["upgrade_time"], body["assigned_to_name"]),
            (None, "", None, ""),
        )

    def test_a_time_needs_a_date(self):
        response = self._create(upgrade_time="09:00")

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("planned date", response.content.decode())
        record = self._upgrade()
        patched = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"upgrade_time": "09:00"})
        self.assertEqual(patched.status_code, 400)

    def test_clearing_the_date_clears_the_time(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(9, 0))

        response = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"upgrade_date": None})

        self.assertEqual(response.status_code, 200, response.content)
        record.refresh_from_db()
        self.assertEqual((record.upgrade_date, record.upgrade_time), (None, None))

    def test_becoming_upgraded_clears_the_planned_time_and_keeps_the_assignee(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(9, 0), assigned_to=self.tech)

        response = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"status": "upgraded", "upgrade_date": "2026-12-01", "upgrade_time": "09:00"},
        )

        self.assertEqual(response.status_code, 200, response.content)
        record.refresh_from_db()
        self.assertEqual((record.upgrade_time, record.assigned_to), (None, self.tech))

    def test_upgraded_needs_an_updater(self):
        response = self._create(status="upgraded", upgrade_date="2026-12-01")
        self.assertEqual(response.status_code, 400)
        record = self._upgrade(status="upgraded", upgrade_date=date(2026, 12, 1))
        cleared = self._patch(f"/api/stock/client-upgrades/{record.pk}/", {"updater": None})
        self.assertEqual(cleared.status_code, 400)

    def test_inactive_choices_are_refused_when_new_and_kept_when_unchanged(self):
        old = Updater.objects.create(number="739", isactive=False)
        gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        self.assertEqual(self._create(updater=old.pk).status_code, 400)
        self.assertEqual(self._create(assigned_to=gone.pk).status_code, 400)
        record = self._upgrade(updater=old, assigned_to=gone)

        kept = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"updater": old.pk, "assigned_to": gone.pk, "notes": "still editable"},
        )
        self.assertEqual(kept.status_code, 200, kept.content)

        other = self._upgrade()
        for payload in ({"updater": old.pk}, {"assigned_to": gone.pk}):
            with self.subTest(payload=payload):
                self.assertEqual(
                    self._patch(f"/api/stock/client-upgrades/{other.pk}/", payload).status_code, 400
                )
        cleared = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/", {"updater": None, "assigned_to": None}
        )
        self.assertEqual(cleared.status_code, 200, cleared.content)
        record.refresh_from_db()
        self.assertEqual((record.updater, record.assigned_to), (None, None))

    def test_scheduling_edits_are_logged(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3))
        u742 = Updater.objects.create(number="742")

        response = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/",
            {"upgrade_time": "14:30", "assigned_to": self.tech.pk, "updater": u742.pk},
        )

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(
            {
                (change.field_label, change.old_value, change.new_value)
                for change in RecordChange.objects.filter(record_type="client_upgrade", record_id=record.pk)
            },
            {("Planned time", "", "14:30"), ("Assigned to", "", "rami"), ("Updater", "741", "742")},
        )

    def test_list_filters_by_updater_and_client_and_marks_mine(self):
        beta = Client.objects.create(name="Beta")
        u742 = Updater.objects.create(number="742")
        mine = self._upgrade(assigned_to=self.support)
        theirs = self._upgrade(client=beta, updater=u742)

        def ids(**params):
            return [row["id"] for row in self.client.get("/api/stock/client-upgrades/", params).json()]

        self.assertEqual(ids(updater=u742.pk), [theirs.pk])
        self.assertEqual(ids(client=self.acme.pk), [mine.pk])
        self.assertEqual(ids(updater="abc"), [])
        # Too large for the database: nothing matches, no server error.
        self.assertEqual(ids(client="9" * 30), [])
        self.assertEqual(ids(q="742"), [theirs.pk])
        rows = {row["id"]: row for row in self.client.get("/api/stock/client-upgrades/").json()}
        self.assertTrue(rows[mine.pk]["assigned_to_me"])
        self.assertFalse(rows[theirs.pk]["assigned_to_me"])

    def test_assignable_users_need_write_access_and_show_only_names(self):
        User.objects.create_user(username="gone", password="test-pass", is_active=False)
        url = "/api/stock/client-upgrades/assignees/"

        rows = self.client.get(url).json()
        self.assertTrue(all(set(row) == {"id", "name"} for row in rows))
        names = [row["name"] for row in rows]
        self.assertIn("Rami Haddad", names)
        self.assertNotIn("gone", names)

        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self._user("up-adder", "add_clientupgraderecord"))
        self.assertEqual(self.client.get(url).status_code, 200)


class RolloutTests(UpgradeTrackingTestCase):
    """Planning an updater for many clients in one atomic call."""

    def setUp(self):
        super().setUp()
        self.beta = Client.objects.create(name="Beta")
        self.cedar = Client.objects.create(name="Cedar")
        self.delta = Client.objects.create(name="Delta")
        self.url = f"/api/stock/updaters/{self.u741.pk}/rollout/"
        self.client.force_login(self.support)

    def _entries(self, *clients, upgrade_date="2026-12-03"):
        return {"entries": [{"client": c.pk, "upgrade_date": upgrade_date} for c in clients]}

    def test_creates_needs_upgrade_records_with_one_date_per_client(self):
        response = self._post(
            self.url,
            {"entries": [
                {"client": self.beta.pk, "upgrade_date": "2026-12-04"},
                {"client": self.acme.pk, "upgrade_date": "2026-12-03"},
                {"client": self.cedar.pk, "upgrade_date": None},
            ]},
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["skipped"], [])
        rows = {row["client_name"]: row for row in response.json()["created"]}
        self.assertEqual(
            {name: row["upgrade_date"] for name, row in rows.items()},
            {"Acme": "2026-12-03", "Beta": "2026-12-04", "Cedar": None},
        )
        for record in ClientUpgradeRecord.objects.all():
            self.assertEqual(
                (record.status, record.updater, record.created_by),
                ("needs_upgrade", self.u741, self.support),
            )
            self.assertTrue(record.upgrade_number.startswith("UPG-"))
        self.assertEqual(ClientUpgradeRecord.objects.values("upgrade_number").distinct().count(), 3)

    def test_skips_open_and_upgraded_clients_and_reports_them(self):
        planned = self._upgrade(client=self.acme)
        done = self._upgrade(client=self.beta, status="upgraded", upgrade_date=date(2026, 11, 1))
        self._upgrade(client=self.cedar, status="cancelled")
        self._upgrade(client=self.delta, updater=Updater.objects.create(number="740"))

        response = self._post(self.url, self._entries(self.acme, self.beta, self.cedar, self.delta))

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(sorted(row["client_name"] for row in body["created"]), ["Cedar", "Delta"])
        self.assertEqual(
            [(row["client_name"], row["status"], row["upgrade_number"]) for row in body["skipped"]],
            [
                ("Acme", "needs_upgrade", planned.upgrade_number),
                ("Beta", "upgraded", done.upgrade_number),
            ],
        )

    def test_a_second_identical_rollout_creates_nothing(self):
        self._post(self.url, self._entries(self.acme, self.beta))

        again = self._post(self.url, self._entries(self.acme, self.beta))

        self.assertEqual(again.status_code, 200, again.content)
        self.assertEqual(again.json()["created"], [])
        self.assertEqual(len(again.json()["skipped"]), 2)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 2)

    def test_refused_calls_create_nothing(self):
        inactive = Client.objects.create(name="Closed", isactive=False)
        cases = {
            "empty": {"entries": []},
            "missing": {},
            "twice": self._entries(self.acme, self.acme),
            "inactive client": self._entries(self.acme, inactive),
            "unknown client": {"entries": [{"client": self.acme.pk}, {"client": 999999}]},
            "bad date": {"entries": [{"client": self.acme.pk, "upgrade_date": "soon"}]},
        }
        for name, payload in cases.items():
            with self.subTest(name=name):
                self.assertEqual(self._post(self.url, payload).status_code, 400)
        self.u741.isactive = False
        self.u741.save(update_fields=("isactive",))
        self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, 400)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)

    def test_a_failure_part_way_rolls_everything_back(self):
        from apps.stock import services

        real_create = services.create_client_upgrade_record
        calls = []

        def fail_on_second(**kwargs):
            calls.append(kwargs)
            if len(calls) == 2:
                raise RuntimeError("disk full")
            return real_create(**kwargs)

        entries = [{"client": self.acme, "upgrade_date": None}, {"client": self.beta, "upgrade_date": None}]
        with patch.object(services, "create_client_upgrade_record", side_effect=fail_on_second):
            with self.assertRaises(RuntimeError):
                services.plan_client_upgrade_rollout(self.u741, entries, created_by=self.support)

        self.assertEqual(len(calls), 2)
        self.assertEqual(ClientUpgradeRecord.objects.count(), 0)

    def test_candidates_list_active_clients_with_their_state(self):
        Client.objects.create(name="Closed", isactive=False)
        u740 = Updater.objects.create(number="740")
        self._upgrade(client=self.beta, updater=u740, status="upgraded", upgrade_date=date(2026, 10, 1))
        planned = self._upgrade(client=self.beta)
        self._upgrade(client=self.cedar, status="cancelled")

        rows = self.client.get(self.url).json()

        self.assertEqual([row["name"] for row in rows], ["Acme", "Beta", "Cedar", "Delta"])
        by_name = {row["name"]: row for row in rows}
        self.assertEqual(by_name["Beta"]["current_version"], "740")
        self.assertEqual(
            by_name["Beta"]["existing"],
            {"id": planned.pk, "upgrade_number": planned.upgrade_number, "status": "needs_upgrade"},
        )
        self.assertIsNone(by_name["Cedar"]["existing"])
        self.assertIsNone(by_name["Acme"]["current_version"])

    def test_permissions(self):
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, 403)
        for name, codenames, get_status, post_status in (
            ("add-only", ["add_clientupgraderecord"], 403, 403),
            ("no-client-view", ["add_clientupgraderecord", "view_updater"], 403, 201),
            ("all", ["add_clientupgraderecord", "view_updater", "view_client"], 200, 200),
        ):
            with self.subTest(name=name):
                self.client.force_login(self._user(f"up-{name}", *codenames))
                self.assertEqual(self.client.get(self.url).status_code, get_status)
                self.assertEqual(self._post(self.url, self._entries(self.acme)).status_code, post_status)
        missing = "/api/stock/updaters/999999/rollout/"
        self.client.force_login(self.support)
        self.assertEqual(self.client.get(missing).status_code, 404)


class UserPickerTests(UpgradeTrackingTestCase):
    """Accounts waiting for password setup and inactive users are never offered."""

    def setUp(self):
        super().setUp()
        self.ready = User.objects.create_user(username="rami", password="test-pass", first_name="Rami")
        self.waiting = User.objects.create_user(username="pending-new.hire", email="new.hire@example.com")
        self.gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        self.client.force_login(self.support)

    def test_the_assignee_list_offers_only_ready_active_users(self):
        names = [row["name"] for row in self.client.get("/api/stock/client-upgrades/assignees/").json()]

        self.assertIn("Rami", names)
        self.assertNotIn("pending-new.hire", names)
        self.assertNotIn("gone", names)

    def test_a_waiting_account_cannot_be_newly_assigned_but_is_kept(self):
        data = {"client": self.acme.pk, "assigned_to": self.waiting.pk}
        refused = self._post("/api/stock/client-upgrades/", data)
        self.assertEqual(refused.status_code, 400, refused.content)

        record = self._upgrade(assigned_to=self.waiting)
        kept = self._patch(
            f"/api/stock/client-upgrades/{record.pk}/", {"assigned_to": self.waiting.pk, "notes": "ok"}
        )
        self.assertEqual(kept.status_code, 200, kept.content)

    def test_admin_user_pickers_offer_only_ready_active_users(self):
        self.client.force_login(
            User.objects.create_superuser("picker-root", "picker@example.com", "test-pass")
        )
        for model_name, field_name in (
            ("clientupgraderecord", "assigned_to"),
            ("deliveryrecord", "created_by"),
            ("issuerecord", "returned_by"),
        ):
            with self.subTest(field=field_name):
                response = self.client.get(
                    "/admin/autocomplete/",
                    {"app_label": "bim_stock", "model_name": model_name, "field_name": field_name},
                )
                self.assertEqual(response.status_code, 200)
                ids = {row["id"] for row in response.json()["results"]}
                self.assertIn(str(self.ready.pk), ids)
                self.assertFalse(ids & {str(self.waiting.pk), str(self.gone.pk)})

    def test_the_admin_user_list_still_shows_everyone(self):
        self.client.force_login(
            User.objects.create_superuser("picker-root", "picker@example.com", "test-pass")
        )

        page = self.client.get("/admin/auth/user/", {"q": "new.hire"})

        self.assertContains(page, "pending-new.hire")


class UpgradeDuplicateTests(UpgradeTrackingTestCase):
    """One open or completed upgrade per client and updater, as in the rollout."""

    def setUp(self):
        super().setUp()
        self.client.force_login(self.support)

    def _create(self, **data):
        data.setdefault("client", self.acme.pk)
        data.setdefault("updater", self.u741.pk)
        return self._post("/api/stock/client-upgrades/", data)

    def test_a_second_record_is_refused_while_one_is_open_or_upgraded(self):
        for fields in ({}, {"status": "upgraded", "upgrade_date": date(2026, 11, 1)}):
            with self.subTest(fields=fields):
                ClientUpgradeRecord.objects.all().delete()
                existing = self._upgrade(**fields)

                response = self._create()

                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(
                    response.json(),
                    [
                        f"Acme already has an upgrade for updater 741: {existing.upgrade_number} "
                        f"({existing.get_status_display()}). Edit that record, or cancel it first."
                    ],
                )
                self.assertEqual(ClientUpgradeRecord.objects.count(), 1)

    def test_a_cancelled_record_does_not_block(self):
        self._upgrade(status="cancelled")

        self.assertEqual(self._create().status_code, 201)

    def test_other_updaters_other_clients_and_no_updater_are_allowed(self):
        self._upgrade()
        u742 = Updater.objects.create(number="742")
        beta = Client.objects.create(name="Beta")

        for data in ({"updater": u742.pk}, {"client": beta.pk}, {"updater": None}, {"updater": None}):
            with self.subTest(data=data):
                self.assertEqual(self._create(**data).status_code, 201)

    def test_a_typed_client_name_that_exists_is_checked_too(self):
        self._upgrade()

        response = self._post(
            "/api/stock/client-upgrades/", {"client_name_input": "Acme", "updater": self.u741.pk}
        )

        self.assertEqual(response.status_code, 400, response.content)

    def test_an_edit_cannot_move_a_record_onto_a_taken_client_and_updater(self):
        self._upgrade()
        u742 = Updater.objects.create(number="742")
        beta = Client.objects.create(name="Beta")
        other_updater = self._upgrade(updater=u742)
        other_client = self._upgrade(client=beta)

        for record, payload in ((other_updater, {"updater": self.u741.pk}), (other_client, {"client": self.acme.pk})):
            with self.subTest(payload=payload):
                response = self._patch(f"/api/stock/client-upgrades/{record.pk}/", payload)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn("already has an upgrade", response.content.decode())
        other_client.refresh_from_db()
        self.assertEqual((other_client.client, other_client.client_name), (beta, "Beta"))

    def test_existing_duplicates_stay_editable(self):
        self._upgrade()
        second = self._upgrade()

        response = self._patch(
            f"/api/stock/client-upgrades/{second.pk}/",
            {"client": self.acme.pk, "updater": self.u741.pk, "status": "upgraded", "upgrade_date": "2026-12-01"},
        )

        self.assertEqual(response.status_code, 200, response.content)


class UpgradeReminderTests(UpgradeTrackingTestCase):
    """Due groups, the Command Center rows and a client's current version.
    2026-12-02 is a Wednesday; its week ends Sunday 2026-12-06."""

    WEDNESDAY = date(2026, 12, 2)
    SUNDAY = date(2026, 12, 6)
    DATES = (
        ("overdue", date(2026, 12, 1)),
        ("today", date(2026, 12, 2)),
        ("week", date(2026, 12, 3)),
        ("week", date(2026, 12, 6)),
        ("later", date(2026, 12, 7)),
        ("later", None),
    )

    def _on(self, day):
        return patch("django.utils.timezone.localdate", return_value=day)

    def _records(self):
        return [(group, self._upgrade(upgrade_date=day)) for group, day in self.DATES]

    def test_due_groups_follow_the_server_date(self):
        records = self._records()
        done = self._upgrade(status="upgraded", upgrade_date=self.WEDNESDAY)
        cancelled = self._upgrade(status="cancelled", upgrade_date=self.WEDNESDAY)
        self.client.force_login(self.viewer)

        with self._on(self.WEDNESDAY):
            rows = {row["id"]: row["due_group"] for row in self.client.get("/api/stock/client-upgrades/").json()}

        self.assertEqual([rows[record.pk] for _group, record in records], [group for group, _record in records])
        self.assertEqual((rows[done.pk], rows[cancelled.pk]), ("upgraded", "cancelled"))

    def test_on_sunday_nothing_is_left_for_this_week(self):
        from apps.stock.selectors import upgrade_due_group

        groups = [upgrade_due_group("needs_upgrade", day, self.SUNDAY) for _group, day in self.DATES]

        self.assertEqual(groups, ["overdue", "overdue", "overdue", "today", "later", "later"])

    def test_command_center_rows_count_and_link_to_the_filtered_list(self):
        self._records()
        self._upgrade(upgrade_date=date(2026, 12, 4), assigned_to=self.viewer)
        self._upgrade(status="upgraded", upgrade_date=self.WEDNESDAY, assigned_to=self.viewer)
        self._upgrade(status="cancelled", upgrade_date=self.WEDNESDAY)

        with self._on(self.WEDNESDAY):
            dashboard = build_dashboard(self.viewer)

        rows = {item["key"]: item for item in dashboard["attention"] if item["module"] == "clients"}
        self.assertEqual(
            {key: (row["count"], row["href"], row["tone"], row["label"]) for key, row in rows.items()},
            {
                "overdue_client_upgrades": (
                    1, "/operations/upgrades/?filter=overdue", "danger",
                    "client upgrade is past its planned date",
                ),
                "client_upgrades_due_today": (
                    1, "/operations/upgrades/?filter=today", "warning", "client upgrade is due today",
                ),
                "client_upgrades_due_this_week": (
                    3, "/operations/upgrades/?filter=week", "warning",
                    "client upgrades are due later this week",
                ),
            },
        )
        clients = next(section for section in dashboard["sections"] if section["key"] == "clients")
        stats = {stat["key"]: stat for stat in clients["stats"]}
        self.assertEqual(
            (stats["my_upgrades"]["value"], stats["my_upgrades"]["href"]),
            (1, "/operations/upgrades/?mine=1&filter=needs_upgrade"),
        )
        self.assertEqual(
            (stats["updaters"]["value"], stats["updaters"]["href"]), (1, "/operations/updaters/")
        )
        with self._on(self.WEDNESDAY):
            other = build_dashboard(self.support)
        section = next(section for section in other["sections"] if section["key"] == "clients")
        self.assertEqual(
            next(stat for stat in section["stats"] if stat["key"] == "my_upgrades")["value"], 0
        )

    def test_command_center_shows_nothing_without_the_permissions(self):
        self._records()

        with self._on(self.WEDNESDAY):
            dashboard = build_dashboard(self._user("up-clients-only", "view_client"))

        self.assertEqual(dashboard["attention"], [])
        keys = [stat["key"] for section in dashboard["sections"] for stat in section["stats"]]
        self.assertEqual(keys, ["clients"])

    def test_current_version_is_the_latest_upgraded_record(self):
        u740 = Updater.objects.create(number="740")
        u742 = Updater.objects.create(number="742")
        # Created first but done last, so the upgrade date wins over the id.
        latest = self._upgrade(updater=self.u741, status="upgraded", upgrade_date=date(2026, 11, 20))
        self._upgrade(updater=u740, status="upgraded", upgrade_date=date(2026, 5, 1))
        self._upgrade(updater=u742, upgrade_date=date(2026, 12, 20))
        self._upgrade(updater=u742, status="cancelled", upgrade_date=date(2026, 11, 30))
        self._upgrade(client=Client.objects.create(name="Other"), updater=u742, status="upgraded", upgrade_date=date(2026, 11, 29))
        self.client.force_login(self.viewer)
        url = f"/api/stock/clients/{self.acme.pk}/upgrades/"

        body = self.client.get(url).json()

        self.assertEqual(
            (body["current_version"]["id"], body["current_version"]["updater_number"]),
            (latest.pk, "741"),
        )
        self.assertEqual(
            [row["upgrade_date"] for row in body["upgrades"]],
            ["2026-12-20", "2026-11-30", "2026-11-20", "2026-05-01"],
        )
        # Same day: the newer record wins.
        newer = self._upgrade(updater=u742, status="upgraded", upgrade_date=date(2026, 11, 20))
        self.assertEqual(self.client.get(url).json()["current_version"]["id"], newer.pk)

    def test_a_client_never_upgraded_has_no_current_version(self):
        self._upgrade()
        self.client.force_login(self.viewer)

        body = self.client.get(f"/api/stock/clients/{self.acme.pk}/upgrades/").json()

        self.assertIsNone(body["current_version"])
        self.assertEqual(len(body["upgrades"]), 1)

    def test_client_history_needs_client_and_upgrade_view(self):
        url = f"/api/stock/clients/{self.acme.pk}/upgrades/"
        for name, codenames in (("c", ["view_client"]), ("u", ["view_clientupgraderecord"])):
            with self.subTest(name=name):
                self.client.force_login(self._user(f"up-history-{name}", *codenames))
                self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get("/api/stock/clients/999999/upgrades/").status_code, 404)


class UpgradeCountWordingTests(UpgradeTrackingTestCase):
    """The upgrade counts are records, so they are worded as upgrades."""

    def test_counts_are_worded_as_upgrades(self):
        self._upgrade()
        self._upgrade(updater=Updater.objects.create(number="742"))

        dashboard = build_dashboard(self.viewer)
        clients = next(s for s in dashboard["sections"] if s["key"] == "clients")
        stat = next(s for s in clients["stats"] if s["key"] == "upgrades_needed")
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        page = source[source.index("function ClientUpgradeRecordsPage"):source.index("function clientUpgradeClientPayload")]

        # One client, two upgrades.
        self.assertEqual((stat["label"], stat["value"]), ("Open upgrades", 2))
        for detail in ("upgrades still to do", "completed upgrades", "open upgrades with a planned date"):
            self.assertIn(f'detail: "{detail}"', page)
        self.assertNotIn("clients already upgraded", source)


class UpgradeCalendarTests(UpgradeTrackingTestCase):
    """The .ics download for one open upgrade."""

    def _url(self, record):
        return f"/api/stock/client-upgrades/{record.pk}/calendar/"

    def _lines(self, response):
        """Unfolded content lines."""
        return response.content.decode("utf-8").replace("\r\n ", "").split("\r\n")

    def test_timed_event_in_utc_with_two_alarms_and_a_link_back(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3), upgrade_time=time(14, 30))
        self.client.force_login(self.viewer)

        response = self.client.get(self._url(record))

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response["Content-Type"], "text/calendar; charset=utf-8")
        self.assertEqual(
            response["Content-Disposition"], f'attachment; filename="{record.upgrade_number}.ics"'
        )
        self.assertEqual(response["Cache-Control"], "private, no-store")
        lines = self._lines(response)
        link = f"http://testserver/operations/upgrades/{record.pk}/"
        self.assertEqual((lines[0], lines[-2], lines[-1]), ("BEGIN:VCALENDAR", "END:VCALENDAR", ""))
        # 14:30 in Beirut (UTC+2 in December), one hour long.
        self.assertIn("DTSTART:20261203T123000Z", lines)
        self.assertIn("DTEND:20261203T133000Z", lines)
        self.assertIn(f"UID:client-upgrade-{record.pk}@bim-nexus", lines)
        self.assertIn("SUMMARY:Client upgrade: Acme - updater 741", lines)
        self.assertIn(f"URL:{link}", lines)
        description = next(line for line in lines if line.startswith("DESCRIPTION:Client"))
        for part in ("Client: Acme", "Updater: 741", "Planned: 2026-12-03 14:30", record.upgrade_number, link):
            self.assertIn(part, description)
        self.assertEqual(lines.count("BEGIN:VALARM"), 2)
        self.assertEqual(
            [line for line in lines if line.startswith("TRIGGER")], ["TRIGGER:-P1D", "TRIGGER:-PT1H"]
        )
        self.assertEqual(lines.count("ACTION:DISPLAY"), 2)

    def test_summer_time_is_converted_too(self):
        record = self._upgrade(upgrade_date=date(2027, 7, 1), upgrade_time=time(9, 0))
        self.client.force_login(self.viewer)

        self.assertIn("DTSTART:20270701T060000Z", self._lines(self.client.get(self._url(record))))

    def test_a_date_without_a_time_is_an_all_day_event(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 31), updater=None)
        self.client.force_login(self.viewer)

        lines = self._lines(self.client.get(self._url(record)))

        self.assertIn("DTSTART;VALUE=DATE:20261231", lines)
        self.assertIn("DTEND;VALUE=DATE:20270101", lines)
        self.assertIn("SUMMARY:Client upgrade: Acme - updater not set", lines)
        self.assertEqual(lines.count("BEGIN:VALARM"), 2)

    def test_text_is_escaped_and_folded_without_splitting_characters(self):
        name = "Caf\u00e9; \u0634\u0631\u0643\u0629 \u0627\u0644\u0623\u0631\u0632, Beirut\\North\r\nBranch " + "\u00e9" * 60
        client = Client.objects.create(name=name)
        record = self._upgrade(client=client, upgrade_date=date(2026, 12, 3))
        self.client.force_login(self.viewer)

        content = self.client.get(self._url(record)).content

        for line in content.split(b"\r\n"):
            self.assertLessEqual(len(line), 75, line)
            line.decode("utf-8")  # no character was cut in half
        self.assertNotIn(b"\n", content.replace(b"\r\n", b""))
        unfolded = content.decode("utf-8").replace("\r\n ", "")
        escaped = name.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r\n", "\\n")
        self.assertIn(f"SUMMARY:Client upgrade: {escaped} - updater 741\r\n", unfolded)

    def test_access(self):
        record = self._upgrade(upgrade_date=date(2026, 12, 3))
        self.assertIn(self.client.get(self._url(record)).status_code, (401, 403))
        self.client.force_login(self._user("up-cal-none", "view_client", "view_updater"))
        self.assertEqual(self.client.get(self._url(record)).status_code, 403)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get(self._url(record)).status_code, 200)
        self.assertEqual(self.client.get("/api/stock/client-upgrades/999999/calendar/").status_code, 404)
        self.assertEqual(self.client.post(self._url(record)).status_code, 405)

    def test_only_an_open_dated_upgrade_has_a_calendar_file(self):
        self.client.force_login(self.viewer)
        for record in (
            self._upgrade(),
            self._upgrade(status="upgraded", upgrade_date=date(2026, 12, 3)),
            self._upgrade(status="cancelled", upgrade_date=date(2026, 12, 3)),
        ):
            with self.subTest(status=record.status, date=record.upgrade_date):
                self.assertEqual(self.client.get(self._url(record)).status_code, 400)


class UpdaterPageTests(UpgradeTrackingTestCase):
    """Shell routes, permissions and the data the updater pages need."""

    def test_pages_follow_permissions(self):
        pages = ("/operations/updaters/", f"/operations/updaters/{self.u741.pk}/")
        write_pages = (
            "/operations/updaters/new/",
            f"/operations/updaters/{self.u741.pk}/rollout/",
        )
        self.client.force_login(self.viewer)
        for url in pages:
            self.assertEqual(self.client.get(url).status_code, 200, url)
        for url in write_pages:
            self.assertEqual(self.client.get(url).status_code, 403, url)
        self.client.force_login(self.support)
        for url in pages + write_pages:
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_initial_data_for_viewer_and_it_support(self):
        flags = ("canViewClientUpgrade", "canViewUpdater", "canCreateUpdater", "canEditUpdater", "canPlanRollout")
        self.client.force_login(self.viewer)
        data = self.client.get("/").context["initial_data"]
        self.assertEqual([data["permissions"][flag] for flag in flags], [True, True, False, False, False])
        self.client.force_login(self.support)
        data = self.client.get("/").context["initial_data"]
        self.assertEqual([data["permissions"][flag] for flag in flags], [True] * 5)
        self.assertEqual(data["routes"]["updaters"], "/operations/updaters/")
        self.assertEqual(data["routes"]["createUpdater"], "/operations/updaters/new/")
        self.assertEqual(
            {key: data["api"][key] for key in (
                "updaters", "updaterDetail", "updaterRollout", "clientUpgradeAssignees",
                "clientUpgradeCalendar", "clientUpgradeHistory",
            )},
            {
                "updaters": "/api/stock/updaters/",
                "updaterDetail": "/api/stock/updaters/{id}/",
                "updaterRollout": "/api/stock/updaters/{id}/rollout/",
                "clientUpgradeAssignees": "/api/stock/client-upgrades/assignees/",
                "clientUpgradeCalendar": "/api/stock/client-upgrades/{id}/calendar/",
                "clientUpgradeHistory": "/api/stock/clients/{id}/upgrades/",
            },
        )
        action = next(item for item in data["quickActions"] if item["label"] == "Add Updater")
        self.assertEqual((action["enabled"], action["href"]), (True, "/operations/updaters/new/"))
        self.assertEqual((action["icon"], action["tone"]), ("layers", "indigo"))
        self.assertIn(
            'create_updater: { icon: "layers", tone: "indigo" }',
            REACT_REGISTRY_SOURCE.read_text(encoding="utf-8"),
        )

    def test_react_routes_render_the_updater_pages(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        routes = source[source.index("const appRoutes = ["):]
        for page in ("UpdaterRecordsPage", "CreateUpdaterPage", "UpdaterDetailPage", "UpdaterRolloutPage"):
            with self.subTest(page=page):
                self.assertIn(f"<{page} data={{data}} />", routes)


class PartyNameSearchTests(StaffStockTestMixin, TestCase):
    """Record list search and global search match the names of the people and
    companies on a record, including a party renamed after the record was made."""

    def setUp(self):
        super().setUp()
        self.supplier = Supplier.objects.create(name="Northwind Supply")
        receiving = create_receiving_record(
            supplier=self.supplier,
            items=[{"product": self.product, "quantity": 4, "serial_numbers": ["PNS-1", "PNS-2", "PNS-3", "PNS-4"]}],
        )
        units = [ProductUnit.objects.get(serial_number=f"PNS-{number}") for number in range(1, 5)]
        self.delivery = create_delivery_record(
            unit_ids=[units[0].pk], client_name_input="Cedar Cafe", receiver_name="Walid Receiver"
        )
        self.reservation = create_reservation_record(
            unit_ids=[units[1].pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Harbor Hotel",
        )
        self.issue = create_issue_record(unit_ids=[units[2].pk], assigned_to=self.employee)
        self.repair = create_repair_record(
            unit_ids=[units[3].pk],
            repair_reason="Broken",
            vendor_name_input="Fix Co",
            source=RepairRecord.SOURCE_INTERNAL_PARTY,
            source_internal_name_input="Maya",
        )
        self.client_repair = create_repair_record(
            client_items=[{"product": self.product, "serial_number": "PNS-OWNED"}],
            source=RepairRecord.SOURCE_CLIENT_ITEM,
            source_client_name_input="Olive Bakery",
            repair_reason="Screen",
            vendor_name_input="Fix Co",
        )
        self.receiving = receiving
        self.client.force_login(
            User.objects.create_superuser(username="pns-admin", email="pns@example.com", password="test-pass")
        )

    def _cases(self):
        """(query, list url, global search group, record) for every party name."""
        return (
            ("northwind", "receiving-records", "receiving_records", self.receiving),
            ("cedar", "deliveries", "delivery_records", self.delivery),
            ("walid", "deliveries", "delivery_records", self.delivery),
            ("harbor", "reservations", "reservations", self.reservation),
            ("rami", "issues", "temporary_assignments", self.issue),
            ("fix co", "repairs", "repairs", self.repair),
            ("maya", "repairs", "repairs", self.repair),
            ("olive", "repairs", "repairs", self.client_repair),
        )

    def _assert_found(self, query, url, group_key, record):
        listed = self.client.get(f"/api/stock/{url}/", {"q": query}).json()
        self.assertIn(record.pk, [row["id"] for row in listed], f"{url} list search: {query}")
        self.assertEqual(len(listed), len({row["id"] for row in listed}), "no duplicate rows")
        groups = {g["key"]: g for g in self.client.get("/api/stock/search/", {"q": query}).json()["groups"]}
        self.assertIn(group_key, groups, f"global search: {query}")
        self.assertIn(record.pk, [row["id"] for row in groups[group_key]["results"]], f"global search: {query}")

    def test_list_and_global_search_match_party_names(self):
        for case in self._cases():
            with self.subTest(query=case[0]):
                self._assert_found(*case)

    def test_a_renamed_party_is_found_by_its_new_name(self):
        Client.objects.filter(name="Harbor Hotel").update(name="Lagoon Resort")
        self.employee.name = "Ramona"
        self.employee.save(update_fields=("name",))

        self._assert_found("lagoon", "reservations", "reservations", self.reservation)
        self._assert_found("ramona", "issues", "temporary_assignments", self.issue)


class GenericUnitHistoryDisplayTests(StaffStockTestMixin, TestCase):
    """Movement History, the Unit Journey picker and unit search show "No serial"
    for a generic unit while links keep its stored serial."""

    def setUp(self):
        super().setUp()
        self.generic = self._unit("GEN-MADE-UP-001")
        self.generic.serial_is_generated = True
        self.generic.save(update_fields=("serial_is_generated",))
        self.real = self._unit("REAL-001")
        create_issue_record(unit_ids=[self.generic.pk, self.real.pk], assigned_to=self.employee)
        self.client.force_login(
            User.objects.create_superuser(username="guh-admin", email="guh@example.com", password="test-pass")
        )

    def test_movements_say_which_serials_were_made_up(self):
        rows = self.client.get(f"/api/stock/products/{self.product.pk}/movements/").json()

        flags = {row["serial_number"]: row["serial_is_generated"] for row in rows}
        self.assertEqual(flags, {"GEN-MADE-UP-001": True, "REAL-001": False})

    def test_global_search_titles_a_generic_unit_no_serial_and_links_to_it(self):
        groups = self.client.get("/api/stock/search/", {"q": "GEN-MADE-UP-001"}).json()["groups"]

        result = next(g for g in groups if g["key"] == "stock_units")["results"][0]
        self.assertEqual(result["title"], "No serial")
        self.assertEqual(result["subtitle"], "Zebra scanner - Assigned - Rami")
        self.assertIn("unit=GEN-MADE-UP-001", result["href"])

    def test_product_page_never_prints_a_made_up_serial(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        journey = source[source.index("function UnitJourneyPanel"):source.index("const MOVEMENT_RECORD_LINKS")]
        history = source[source.index("function ProductMovementHistory"):source.index("const PRODUCT_DETAIL_ACTION_LABELS")]
        page = source[source.index("function ProductDetailsPage"):source.index("function UnitJourneyPanel")]

        self.assertIn("units.map((unit) => [String(unit.id), journeyUnitLabel(unit)])", journey)
        self.assertIn("movement.serial_is_generated", history)
        self.assertIn("movement.serial_is_generated", page)
        self.assertNotIn("movement.reference || movement.serial_number", page)


class ProductPageRecordTabsTests(StaffStockTestMixin, TestCase):
    """The product page's Receiving and Deliveries tabs list that product's records."""

    def setUp(self):
        super().setUp()
        brand = Brand.objects.create(brandname="Other brand")
        model = ProductModel.objects.create(brand=brand, modelname="O-1")
        self.other = Product.objects.create(
            descript="Other product", category=self.product.category, model=model
        )
        self.mixed = create_receiving_record(
            items=[
                {"product": self.product, "quantity": 2, "serial_numbers": ["PRT-1", "PRT-2"]},
                {"product": self.other, "quantity": 1, "serial_numbers": ["PRT-O1"]},
            ]
        )
        self.other_only = create_receiving_record(
            items=[{"product": self.other, "quantity": 1, "serial_numbers": ["PRT-O2"]}]
        )
        self.delivery = create_delivery_record(
            unit_ids=list(
                ProductUnit.objects.filter(serial_number__in=["PRT-1", "PRT-2"]).values_list("pk", flat=True)
            ),
            client_name_input="Tab Client",
        )
        self.other_delivery = create_delivery_record(
            unit_ids=[ProductUnit.objects.get(serial_number="PRT-O1").pk], client_name_input="Tab Client"
        )
        self.client.force_login(
            User.objects.create_superuser(username="prt-admin", email="prt@example.com", password="test-pass")
        )

    def _ids(self, url, **params):
        response = self.client.get(f"/api/stock/{url}/", params)
        self.assertEqual(response.status_code, 200, response.content)
        return [row["id"] for row in response.json()]

    def test_lists_filter_by_product_without_repeating_records(self):
        self.assertEqual(self._ids("receiving-records", product=self.product.pk), [self.mixed.pk])
        self.assertEqual(self._ids("deliveries", product=self.product.pk), [self.delivery.pk])
        self.assertCountEqual(
            self._ids("receiving-records", product=self.other.pk), [self.mixed.pk, self.other_only.pk]
        )
        self.assertEqual(len(self._ids("receiving-records")), 2)

    def test_product_filter_combines_with_search_and_refuses_bad_ids(self):
        self.assertEqual(self._ids("deliveries", product=self.product.pk, q="tab client"), [self.delivery.pk])
        for url in ("receiving-records", "deliveries"):
            with self.subTest(url=url):
                self.assertEqual(self._ids(url, product="abc"), [])
                self.assertEqual(self._ids(url, product="9" * 30), [])

    def test_a_cancelled_record_is_still_listed_with_its_lines(self):
        cancel_delivery_record(self.delivery, cancel_reason="Wrong client")

        row = self.client.get("/api/stock/deliveries/", {"product": self.product.pk}).json()[0]

        self.assertEqual(row["status"], "cancelled")
        self.assertEqual(len([i for i in row["items"] if i["product"] == self.product.pk]), 2)

    def test_the_record_view_permission_is_still_required(self):
        user = User.objects.create_user(username="prt-none", password="test-pass")
        user.groups.clear()
        self.client.force_login(user)

        for url in ("receiving-records", "deliveries"):
            with self.subTest(url=url):
                response = self.client.get(f"/api/stock/{url}/", {"product": self.product.pk})
                self.assertEqual(response.status_code, 403)

    def test_product_page_tabs_are_real(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        page = source[source.index("function ProductDetailsPage"):source.index("function ProductDetailMetric")]

        self.assertIn('["Receiving", receivingRecords.count]', page)
        self.assertIn('["Deliveries", deliveryRecords.count]', page)
        self.assertNotIn('["Receiving", 0]', page)
        self.assertNotIn('["Deliveries", 0]', page)
        self.assertIn("<ProductRecordsPanel", page)


class SearchBarSourceTests(SimpleTestCase):
    def test_the_shared_search_bar_keeps_its_height_in_stacked_rows(self):
        source = (REACT_APP_SOURCE.parent.parent / "components" / "ui" / "SearchBar.jsx").read_text(
            encoding="utf-8"
        )

        self.assertIn("flex h-10 min-h-10 ", source)


class ClientRequestTestCase(StaffStockTestMixin, TestCase):
    """Two clients, two products and a supplier for the client request tests.
    self.product is the "Zebra scanner" of the mixin; self.pos is the second one."""

    def setUp(self):
        super().setUp()
        self.acme = Client.objects.create(name="Acme")
        self.beta = Client.objects.create(name="Beta")
        category = Category.objects.create(name="Terminals")
        brand = Brand.objects.create(brandname="Sunmi")
        model = ProductModel.objects.create(brand=brand, modelname="T2")
        self.pos = Product.objects.create(descript="Sunmi POS", category=category, model=model)
        self.supplier = Supplier.objects.create(name="Parts Co")
        self.today = timezone.localdate()

    def _request(self, client=None, lines=None, **fields):
        if lines is None:
            lines = [(self.product, 1)]
        return create_client_request(
            client=client or self.acme,
            lines=[{"product": product, "quantity": quantity} for product, quantity in lines],
            created_by=self.user,
            **fields,
        )

    def _line(self, request, product=None):
        return request.lines.get(isactive=True, product=product or self.product)

    def _advance(self, request, to_stage, **fields):
        return advance_client_request(request, to_stage=to_stage, changed_by=self.user, **fields)

    def _order(self, request):
        day = request.request_date
        self._advance(request, "waiting_po", po_sent_date=day)
        self._advance(request, "po_approved", po_approved_date=day, po_number="PO-1")
        return self._advance(
            request, "ordered", order_date=day, supplier=self.supplier, expected_date=day
        )

    def _reserve(self, request, units, line=None):
        return reserve_client_request_stock(
            request,
            selections=[{"line": line or self._line(request), "unit_ids": [u.pk for u in units]}],
            reserved_by=self.user,
        )

    def _receive(self, *lines, **fields):
        """lines: (request line, [serials])."""
        return create_receiving_record(
            items=[
                {
                    "product": line.product,
                    "quantity": len(serials),
                    "serial_numbers": list(serials),
                    "request_line": line,
                }
                for line, serials in lines
            ],
            supplier=self.supplier,
            created_by=self.user,
            **fields,
        )

    def _deliver(self, reservation, client=None):
        return create_delivery_record(
            unit_ids=[item.product_unit_id for item in reservation.items.all()],
            from_reservation=reservation,
            client=client,
            created_by=self.user,
        )

    def _status(self, request):
        request.refresh_from_db()
        return request.status

    def _progress(self, line):
        return client_request_line_progress([line])[line.pk]

    def _history(self, request):
        return {
            (row.field_label, row.old_value, row.new_value)
            for row in RecordChange.objects.filter(
                record_type="client_request", record_id=request.pk
            )
        }

    def _unit_by_serial(self, serial):
        return ProductUnit.objects.get(serial_number=serial)


class ClientRequestStageTests(ClientRequestTestCase):
    def test_create_numbers_and_logs_who_created_it(self):
        first = self._request(reference="Email: one scanner")
        second = self._request()

        year = self.today.year
        self.assertEqual(
            [first.request_number, second.request_number],
            [f"REQ-{year}-0001", f"REQ-{year}-0002"],
        )
        self.assertEqual((first.status, first.client, first.reference), ("requested", self.acme, "Email: one scanner"))
        self.assertIn(("Stage", "", "Requested"), self._history(first))
        self.assertIn(("Line (Zebra scanner)", "", "1"), self._history(first))
        self.assertEqual(
            {row.changed_by for row in RecordChange.objects.filter(record_id=first.pk, record_type="client_request")},
            {self.user},
        )
        self.assertFalse(StockMovement.objects.exists())

    def test_number_uses_the_year_of_the_request_date(self):
        request = self._request(request_date=date(2025, 12, 30))

        self.assertEqual(request.request_number, "REQ-2025-0001")

    def test_a_typed_client_is_created_with_the_request(self):
        request = create_client_request(
            client_name_input=" Gamma ", lines=[{"product": self.product, "quantity": 2}]
        )

        self.assertEqual(request.client.name, "Gamma")

    def test_create_refusals_save_nothing(self):
        one = [{"product": self.product, "quantity": 1}]
        for kwargs, message in (
            ({"client": self.acme, "lines": []}, "Add at least one product."),
            ({"client": self.acme, "lines": [{"product": self.product, "quantity": 0}]}, "at least 1"),
            ({"client": self.acme, "lines": one * 2}, "Add each product once"),
            ({"lines": one}, "Choose the client"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    create_client_request(**kwargs)
        self.assertFalse(ClientRequest.objects.exists())

    def test_handled_by_offers_only_finished_active_accounts(self):
        pending = User.objects.create_user(username="pending-new.hire", password="test-pass")
        gone = User.objects.create_user(username="gone", password="test-pass", is_active=False)
        for user in (pending, gone):
            with self.assertRaisesMessage(ValidationError, "finished account setup"):
                self._request(handled_by=user)

        # A request keeps the person it already has.
        request = self._request(handled_by=self.user)
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        update_client_request(request, handled_by=User.objects.get(pk=self.user.pk), notes="still mine")

    def test_stages_move_one_at_a_time(self):
        request = self._request()
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")

        request = self._advance(request, "waiting_po", po_sent_date=self.today)
        self.assertEqual((request.status, request.po_sent_date), ("waiting_po", self.today))
        # A repeated submit of the same button does not move it twice.
        with self.assertRaisesMessage(ValidationError, "not the next stage"):
            self._advance(request, "waiting_po", po_sent_date=self.today)

        request = self._advance(request, "po_approved", po_approved_date=self.today, po_number=" PO-7 ")
        self.assertEqual((request.status, request.po_number), ("po_approved", "PO-7"))
        request = self._advance(
            request, "ordered", order_date=self.today, supplier=self.supplier, expected_date=self.today
        )
        self.assertEqual((request.status, request.supplier), ("ordered", self.supplier))
        for stage in ("received", "delivered", "cancelled", "requested", "nonsense"):
            with self.subTest(stage=stage):
                with self.assertRaisesMessage(ValidationError, "not the next stage"):
                    self._advance(request, stage)
        self.assertIn(("Stage", "PO approved", "Ordered"), self._history(request))
        self.assertIn(("PO number", "", "PO-7"), self._history(request))
        self.assertFalse(StockMovement.objects.exists())

    def test_each_stage_requires_its_fields_in_date_order(self):
        yesterday = self.today - timedelta(days=1)
        request = self._request()
        for fields, message in (
            ({}, "PO sent date is required."),
            ({"po_sent_date": yesterday}, "PO sent date cannot be before the request date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "waiting_po", **fields)
        self._advance(request, "waiting_po", po_sent_date=self.today)

        for fields, message in (
            ({"po_number": "PO-1"}, "PO approved date is required."),
            ({"po_approved_date": self.today, "po_number": "  "}, "PO number is required."),
            ({"po_approved_date": yesterday, "po_number": "PO-1"}, "PO approved date cannot be before the PO sent date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "po_approved", **fields)
        self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")

        full = {"order_date": self.today, "supplier": self.supplier, "expected_date": self.today}
        for fields, message in (
            ({**full, "order_date": None}, "Order date is required."),
            ({**full, "supplier": None}, "Supplier is required."),
            ({**full, "expected_date": None}, "Expected date is required."),
            ({**full, "order_date": yesterday}, "Order date cannot be before the PO approved date."),
            ({**full, "expected_date": yesterday}, "Expected date cannot be before the order date."),
        ):
            with self.assertRaisesMessage(ValidationError, message):
                self._advance(request, "ordered", **fields)
        self.assertEqual(self._status(request), "po_approved")

    def test_step_back_clears_the_stage_it_leaves(self):
        request = self._order(self._request())

        with self.assertRaisesMessage(ValidationError, "reason"):
            step_back_client_request(request, reason="  ")
        request = step_back_client_request(request, reason="Wrong supplier", changed_by=self.user)

        self.assertEqual(request.status, "po_approved")
        self.assertEqual((request.supplier, request.order_date, request.expected_date), (None, None, None))
        self.assertEqual(request.po_number, "PO-1")
        self.assertIn(("Step back reason", "", "Wrong supplier"), self._history(request))
        self.assertIn(("Stage", "Ordered", "PO approved"), self._history(request))
        request = step_back_client_request(request, reason="Again")
        self.assertEqual((request.status, request.po_number, request.po_approved_date), ("waiting_po", "", None))
        request = step_back_client_request(request, reason="Again")
        self.assertEqual((request.status, request.po_sent_date), ("requested", None))
        with self.assertRaisesMessage(ValidationError, "cannot be stepped back"):
            step_back_client_request(request, reason="Further")

    def test_received_and_cancelled_cannot_be_stepped_back(self):
        received = self._request()
        self._reserve(received, [self._unit("SB-1")])
        cancelled = self._request()
        cancel_client_request(cancelled, cancel_reason="Client changed their mind")

        for request in (received, cancelled):
            with self.assertRaisesMessage(ValidationError, "cannot be stepped back"):
                step_back_client_request(request, reason="No")


class ClientRequestStockTests(ClientRequestTestCase):
    def test_reserving_from_stock_links_the_units_and_fills_the_request(self):
        units = [self._unit("RS-1"), self._unit("RS-2")]
        request = self._request(lines=[(self.product, 2)])

        first = self._reserve(request, units[:1])

        self.assertEqual(self._status(request), "requested")
        self.assertEqual(self._progress(self._line(request))["filled"], 1)
        self.assertEqual(first.reserved_for_client, self.acme)
        self.assertEqual(first.reason, f"Client request {request.request_number}")

        second = self._reserve(request, units[1:])

        self.assertEqual(self._status(request), "received")
        self.assertEqual((request.received_date, request.filled_from_stock), (self.today, True))
        for unit in units:
            unit.refresh_from_db()
            self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
            self.assertEqual(self._movements(unit), ["reserved"])
        self.assertEqual(
            set(ReservationItem.objects.values_list("reservation", "request_line")),
            {(first.pk, self._line(request).pk), (second.pk, self._line(request).pk)},
        )
        self.assertIn(("Stage", "Requested", "Received"), self._history(request))
        self.assertIn(("Filled from stock", "No", "Yes"), self._history(request))
        self.assertIn(
            ("Reserved from stock", "", f"{first.reservation_number}: 1 x Zebra scanner"),
            self._history(request),
        )

    def test_reserving_is_refused_for_the_wrong_product_or_too_many(self):
        scanner = self._unit("RS-1")
        extra = self._unit("RS-2")
        pos = ProductUnit.objects.create(product=self.pos, serial_number="POS-1")
        request = self._request()

        for units, message in (
            ([pos], "is not Zebra scanner"),
            ([scanner, extra], "needs only 1 more"),
            ([], "Choose at least one stock unit."),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    self._reserve(request, units)
        other = self._request(client=self.beta)
        with self.assertRaisesMessage(ValidationError, "does not belong"):
            self._reserve(request, [scanner], line=self._line(other))
        self.assertFalse(ReservationRecord.objects.exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_a_unit_taken_by_someone_else_is_refused(self):
        unit = self._unit("RS-1")
        create_reservation_record(
            unit_ids=[unit.pk], reserved_for_type="client", reserved_for_client=self.beta
        )
        request = self._request()

        with self.assertRaisesMessage(ValidationError, "Only active available stock units"):
            self._reserve(request, [unit])
        self.assertEqual(self._status(request), "requested")

    def test_releasing_the_reservation_returns_the_request_to_its_manual_stage(self):
        request = self._request()
        self._advance(request, "waiting_po", po_sent_date=self.today)
        reservation = self._reserve(request, [self._unit("RS-1")])
        self.assertEqual(self._status(request), "received")

        release_reservation_record(reservation, release_reason="Not needed", released_by=self.user)

        self.assertEqual(self._status(request), "waiting_po")
        self.assertEqual((request.received_date, request.filled_from_stock), (None, False))
        self.assertIn(("Stage", "Received", "Waiting for PO"), self._history(request))

    def test_one_receiving_fills_two_requests(self):
        first = self._order(self._request())
        second = self._order(self._request(client=self.beta, lines=[(self.pos, 2)]))
        received = timezone.localdate()

        receiving = self._receive(
            (self._line(first), ["ONE-1"]),
            (self._line(second, self.pos), ["TWO-1", "TWO-2"]),
            received_date=received,
        )

        reservations = {r.reserved_for_client: r for r in ReservationRecord.objects.all()}
        self.assertEqual(set(reservations), {self.acme, self.beta})
        self.assertEqual(reservations[self.acme].total_units, 1)
        self.assertEqual(reservations[self.beta].total_units, 2)
        self.assertEqual(
            [(request.pk, reservation.pk) for request, reservation in receiving.request_reservations],
            [(first.pk, reservations[self.acme].pk), (second.pk, reservations[self.beta].pk)],
        )
        for serial in ("ONE-1", "TWO-1", "TWO-2"):
            unit = self._unit_by_serial(serial)
            self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
            self.assertEqual(self._movements(unit), ["received", "reserved"])
        self.assertEqual(StockMovement.objects.count(), 6)
        for request in (first, second):
            self.assertEqual(self._status(request), "received")
            self.assertEqual((request.received_date, request.filled_from_stock), (received, False))
        self.assertEqual(ReceivingItem.objects.filter(request_line__isnull=False).count(), 3)

    def test_partial_receipt_shows_per_line_progress(self):
        request = self._order(self._request(lines=[(self.product, 2)]))

        self._receive((self._line(request), ["PART-1"]))

        progress = self._progress(self._line(request))
        self.assertEqual(self._status(request), "ordered")
        self.assertEqual((progress["filled"], progress["received"]), (1, 1))
        self.assertEqual(client_request_progress_label(2, progress), "1 of 2 received")

        self._receive((self._line(request), ["PART-2"]))

        self.assertEqual(self._status(request), "received")

    def test_progress_labels(self):
        def label(quantity, received=0, from_stock=0, delivered=0):
            return client_request_progress_label(
                quantity,
                {
                    "filled": received + from_stock,
                    "received": received,
                    "from_stock": from_stock,
                    "delivered": delivered,
                },
            )

        self.assertEqual(label(2), "0 of 2 received")
        self.assertEqual(label(2, from_stock=2), "2 of 2 reserved from stock")
        self.assertEqual(label(3, received=1, from_stock=1), "2 of 3 received or reserved")
        self.assertEqual(label(2, received=2, delivered=1), "2 of 2 received, 1 delivered")
        self.assertEqual(label(2, received=2, delivered=2), "2 of 2 delivered")

    def test_stock_and_receiving_together_fill_a_request(self):
        request = self._order(self._request(lines=[(self.product, 2)]))
        self._reserve(request, [self._unit("MIX-S")])

        self._receive((self._line(request), ["MIX-R"]))

        self.assertEqual(self._status(request), "received")
        self.assertFalse(request.filled_from_stock)

    def test_a_receiving_can_mix_request_lines_and_ordinary_destinations(self):
        request = self._order(self._request())

        receiving = create_receiving_record(
            items=[
                {"product": self.product, "quantity": 1, "serial_numbers": ["REQ-U"], "request_line": self._line(request)},
                {"product": self.product, "quantity": 1, "serial_numbers": ["EMP-U"]},
                {"product": self.product, "quantity": 1, "serial_numbers": ["FREE-U"], "reserve": False},
            ],
            assign_to=self.employee,
        )

        self.assertEqual(self._movements(self._unit_by_serial("REQ-U")), ["received", "reserved"])
        self.assertEqual(self._movements(self._unit_by_serial("EMP-U")), ["received", "issued"])
        self.assertEqual(self._movements(self._unit_by_serial("FREE-U")), ["received"])
        self.assertEqual(receiving.created_assignment.total_units, 1)

    def test_receiving_refusals_save_nothing(self):
        ordered = self._order(self._request())
        line = self._line(ordered)
        early = self._request()
        item = {"product": self.product, "quantity": 1, "serial_numbers": ["NO-1"], "request_line": line}

        for items, message in (
            ([{**item, "request_line": self._line(early)}], "is not waiting for stock"),
            ([{**item, "product": self.pos}], "is for Zebra scanner"),
            ([{**item, "quantity": 2, "serial_numbers": ["NO-1", "NO-2"]}], "needs only 1 more"),
            ([item, {**item, "serial_numbers": ["NO-2"]}], "needs only 1 more"),
            ([{"product": self.product, "quantity": 1, "request_line": line}], "needs serial numbers"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    create_receiving_record(items=items)
        self.assertFalse(ReceivingRecord.objects.exists())
        self.assertFalse(ProductUnit.objects.exists())
        self.assertFalse(StockMovement.objects.exists())
        self.assertEqual(self._status(ordered), "ordered")

    def test_cancelling_a_released_receiving_leaves_the_request_ordered(self):
        request = self._order(self._request())
        receiving = self._receive((self._line(request), ["CAN-1"]))
        release_reservation_record(ReservationRecord.objects.get(), release_reason="Wrong item")

        cancel_receiving_record(receiving, cancel_reason="Wrong item")

        self.assertEqual(self._status(request), "ordered")
        self.assertEqual(self._progress(self._line(request))["filled"], 0)
        self.assertEqual(
            self._movements(self._unit_by_serial("CAN-1")),
            ["received", "reserved", "reservation_released", "receiving_cancelled"],
        )

    def test_delivered_only_when_every_unit_is_delivered(self):
        stocked = self._unit("DEL-S")
        request = self._order(self._request(lines=[(self.product, 1), (self.pos, 1)]))
        from_stock = self._reserve(request, [stocked])
        self._receive((self._line(request, self.pos), ["DEL-R"]))
        from_receiving = ReservationRecord.objects.exclude(pk=from_stock.pk).get()

        self._deliver(from_stock)

        self.assertEqual(self._status(request), "received")
        self.assertIsNone(request.delivered_date)

        delivery = self._deliver(from_receiving)

        self.assertEqual(self._status(request), "delivered")
        self.assertEqual(request.delivered_date, delivery.delivery_date)
        self.assertEqual(self._movements(stocked), ["reserved", "delivered"])
        self.assertEqual(self._movements(self._unit_by_serial("DEL-R")), ["received", "reserved", "delivered"])
        self.assertIn(("Stage", "Received", "Delivered"), self._history(request))

        cancel_delivery_record(delivery, cancel_reason="Wrong day")

        self.assertEqual(self._status(request), "ordered")
        self.assertEqual((request.delivered_date, request.received_date), (None, None))
        self.assertEqual(
            self._movements(self._unit_by_serial("DEL-R")),
            ["received", "reserved", "delivered", "delivery_cancelled"],
        )

    def test_a_later_client_return_does_not_undo_delivered(self):
        unit = self._unit("RET-1")
        request = self._request()
        self._deliver(self._reserve(request, [unit]))

        create_client_return_record(
            unit_ids=[unit.pk], resolution="available", received_from="Rami", reason="Wrong model"
        )

        self.assertEqual(self._status(request), "delivered")
        self.assertEqual(self._progress(self._line(request))["delivered"], 1)

    def test_a_repeated_receipt_submit_fills_the_request_once(self):
        request = self._order(self._request())
        line = self._line(request)

        first = self._receive((line, ["TWICE-1"]), idempotency_key="twice")
        second = self._receive((line, ["TWICE-1"]), idempotency_key="twice")

        self.assertEqual(first.pk, second.pk)
        self.assertEqual(ReservationRecord.objects.count(), 1)
        self.assertEqual(self._movements(self._unit_by_serial("TWICE-1")), ["received", "reserved"])

    def test_clearing_demo_data_removes_requests_made_against_it(self):
        category = Category.objects.create(name=SEED_CATEGORY_NAMES[0])
        model = ProductModel.objects.create(
            brand=Brand.objects.create(brandname="Own brand"), modelname="Demo"
        )
        demo = Product.objects.create(descript="Demo product", category=category, model=model)
        unit = ProductUnit.objects.create(product=demo, serial_number="DEMO-1")
        against_demo = self._request(lines=[(demo, 1)])
        self._reserve(against_demo, [unit], line=self._line(against_demo, demo))
        unrelated = self._request(client=self.beta)

        call_command("seed_demo_data", "--clear", stdout=StringIO())

        self.assertEqual(list(ClientRequest.objects.all()), [unrelated])

    def test_editing_the_delivery_date_moves_the_delivered_date(self):
        request = self._request()
        delivery = self._deliver(self._reserve(request, [self._unit("DATE-1")]))

        update_delivery_record_header(delivery, delivery_date=self.today - timedelta(days=2))

        request.refresh_from_db()
        self.assertEqual(request.delivered_date, self.today - timedelta(days=2))

    def test_a_delivery_to_another_client_does_not_count(self):
        request = self._request()
        reservation = self._reserve(request, [self._unit("OTH-1")])

        self._deliver(reservation, client=self.beta)

        self.assertEqual(self._status(request), "requested")

    def test_a_reservation_moved_to_another_client_stops_counting(self):
        request = self._request()
        reservation = self._reserve(request, [self._unit("MOV-1")])

        update_reservation_record_header(
            reservation, reserved_for_type="client", reserved_for_client=self.beta
        )

        self.assertEqual(self._status(request), "requested")
        self._deliver(reservation)
        self.assertEqual(self._status(request), "requested")

    def test_cancel_releases_the_requests_reservations(self):
        unit = self._unit("CXL-1")
        request = self._order(self._request(lines=[(self.product, 2)]))
        self._reserve(request, [unit])
        self._receive((self._line(request), ["CXL-2"]))

        with self.assertRaisesMessage(ValidationError, "reason"):
            cancel_client_request(request, cancel_reason=" ")
        request = cancel_client_request(request, cancel_reason="Client cancelled", cancelled_by=self.user)

        self.assertEqual((request.status, request.cancel_reason, request.cancelled_by), ("cancelled", "Client cancelled", self.user))
        self.assertEqual(self._movements(unit), ["reserved", "reservation_released"])
        self.assertEqual(
            self._movements(self._unit_by_serial("CXL-2")),
            ["received", "reserved", "reservation_released"],
        )
        self.assertEqual(
            set(ReservationRecord.objects.values_list("status", flat=True)), {"released"}
        )
        self.assertEqual(
            set(ProductUnit.objects.values_list("status", flat=True)), {"available"}
        )
        self.assertIn(("Cancel reason", "", "Client cancelled"), self._history(request))
        with self.assertRaisesMessage(ValidationError, "already cancelled"):
            cancel_client_request(request, cancel_reason="Twice")

    def test_cancel_leaves_a_reservation_that_now_belongs_to_another_client(self):
        request = self._request()
        reservation = self._reserve(request, [self._unit("CXL-3")])
        update_reservation_record_header(
            reservation, reserved_for_type="client", reserved_for_client=self.beta
        )

        cancel_client_request(request, cancel_reason="Not wanted")

        reservation.refresh_from_db()
        self.assertEqual(reservation.status, "active")

    def test_a_refused_release_cancels_nothing(self):
        units = [self._unit("REF-1"), self._unit("REF-2")]
        request = self._request(lines=[(self.product, 2)])
        self._reserve(request, units[:1])
        self._reserve(request, units[1:])
        ProductUnit.objects.filter(pk=units[0].pk).update(isactive=False)
        movements = StockMovement.objects.count()

        with self.assertRaisesMessage(ValidationError, "no longer untouched reserved units"):
            cancel_client_request(request, cancel_reason="No")

        self.assertEqual(self._status(request), "received")
        self.assertEqual(StockMovement.objects.count(), movements)
        self.assertEqual(set(ReservationRecord.objects.values_list("status", flat=True)), {"active"})

    def test_a_delivered_request_cannot_be_cancelled(self):
        request = self._request()
        self._deliver(self._reserve(request, [self._unit("DONE-1")]))

        with self.assertRaisesMessage(ValidationError, "delivered request cannot be cancelled"):
            cancel_client_request(request, cancel_reason="No")

    def test_edits_are_logged_and_follow_the_stock_records(self):
        request = self._request()
        self._reserve(request, [self._unit("ED-1")])
        self.assertEqual(self._status(request), "received")

        update_client_request(
            request,
            reference="Re: quote",
            handled_by=self.user,
            lines=[{"product": self.product, "quantity": 1}, {"product": self.pos, "quantity": 2}],
            changed_by=self.user,
        )

        self.assertEqual(self._status(request), "requested")
        self.assertIn(("Reference", "", "Re: quote"), self._history(request))
        self.assertIn(("Handled by", "", "stock-staff"), self._history(request))
        self.assertIn(("Line (Sunmi POS)", "", "2"), self._history(request))

        update_client_request(request, lines=[{"product": self.product, "quantity": 1}])

        self.assertEqual(self._status(request), "received")
        self.assertIn(("Line (Sunmi POS)", "2", ""), self._history(request))
        self.assertEqual(request.lines.filter(isactive=False).count(), 1)

    def test_edit_refusals(self):
        request = self._request(lines=[(self.product, 2)])
        self._reserve(request, [self._unit("EDR-1"), self._unit("EDR-2")])

        for kwargs, message in (
            ({"client": self.beta}, "Release this request's reservations"),
            ({"lines": [{"product": self.product, "quantity": 1}]}, "already has 2"),
            ({"lines": [{"product": self.pos, "quantity": 1}]}, "cannot be removed"),
            ({"po_number": "PO-9"}, "not reached"),
        ):
            with self.subTest(message=message):
                with self.assertRaisesMessage(ValidationError, message):
                    update_client_request(request, **kwargs)
        delivered = self._request()
        self._deliver(self._reserve(delivered, [self._unit("EDR-3")]))
        with self.assertRaisesMessage(ValidationError, "delivered request"):
            update_client_request(delivered, lines=[{"product": self.product, "quantity": 3}])
        update_client_request(delivered, notes="Signed copy filed")
        cancelled = self._request()
        cancel_client_request(cancelled, cancel_reason="x")
        with self.assertRaisesMessage(ValidationError, "Cancelled"):
            update_client_request(cancelled, notes="y")

    def test_reached_stage_fields_can_be_corrected_but_not_cleared(self):
        request = self._order(self._request())

        update_client_request(request, po_number="PO-2", expected_date=self.today + timedelta(days=5))

        request.refresh_from_db()
        self.assertEqual((request.po_number, request.status), ("PO-2", "ordered"))
        with self.assertRaisesMessage(ValidationError, "PO number is required."):
            update_client_request(request, po_number="")
        with self.assertRaisesMessage(ValidationError, "Expected date cannot be before the order date."):
            update_client_request(request, expected_date=self.today - timedelta(days=1))


class ClientRequestApiTests(ClientRequestTestCase):
    BASE = "/api/stock/client-requests/"

    def _member(self, username, group):
        user = User.objects.create_user(username=username, password="test-pass")
        user.groups.set([Group.objects.get(name=group)])
        self.client.force_login(user)
        return user

    def _post(self, url, data):
        return self.client.post(url, data, content_type="application/json")

    def _patch(self, url, data):
        return self.client.patch(url, data, content_type="application/json")

    def _url(self, request, action=""):
        return f"{self.BASE}{request.pk}/{action + '/' if action else ''}"

    def _payload(self, **extra):
        return {"client": self.acme.pk, "line_inputs": [{"product": self.product.pk, "quantity": 1}], **extra}

    def test_viewer_reads_but_cannot_write(self):
        request = self._request()
        self._member("rq-viewer", "Viewer")

        self.assertEqual(self.client.get(self.BASE).status_code, 200)
        self.assertEqual(self.client.get(self._url(request)).status_code, 200)
        history = self.client.get("/api/stock/record-history/", {"type": "client_request", "id": request.pk})
        self.assertEqual(history.status_code, 200)
        for response in (
            self._post(self.BASE, self._payload()),
            self._patch(self._url(request), {"notes": "x"}),
            self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)}),
            self._post(self._url(request, "step-back"), {"reason": "x"}),
            self._post(self._url(request, "cancel"), {"cancel_reason": "x"}),
            self._post(self._url(request, "reserve"), {"lines": []}),
            self.client.get(f"{self.BASE}handlers/"),
        ):
            self.assertEqual(response.status_code, 403)
        self.assertEqual(ClientRequest.objects.count(), 1)

    def test_it_support_works_a_request_and_only_an_administrator_steps_back(self):
        support = self._member("rq-support", "IT Support")

        created = self._post(self.BASE, self._payload(reference="Email: POS", handled_by=support.pk))
        self.assertEqual(created.status_code, 201, created.content)
        request = ClientRequest.objects.get()
        self.assertEqual((request.created_by, request.handled_by), (support, support))
        edited = self._patch(self._url(request), {"notes": "Urgent", "handled_by": None})
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual((edited.json()["notes"], edited.json()["handled_by"]), ("Urgent", None))
        self.assertEqual(edited.json()["reference"], "Email: POS")
        moved = self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)})
        self.assertEqual(moved.status_code, 200, moved.content)
        self.assertEqual(moved.json()["status"], "waiting_po")
        repeated = self._post(self._url(request, "advance"), {"to_stage": "waiting_po", "po_sent_date": str(self.today)})
        self.assertEqual(repeated.status_code, 400)
        self.assertEqual(self._post(self._url(request, "step-back"), {"reason": "x"}).status_code, 403)

        self._member("rq-admin", "Administrator")
        self.assertEqual(self._post(self._url(request, "step-back"), {"reason": ""}).status_code, 400)
        stepped = self._post(self._url(request, "step-back"), {"reason": "Not sent yet"})
        self.assertEqual(stepped.status_code, 200, stepped.content)
        self.assertEqual(stepped.json()["status"], "requested")

        self.client.force_login(support)
        cancelled = self._post(self._url(request, "cancel"), {"cancel_reason": "Dropped"})
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.assertEqual(cancelled.json()["status"], "cancelled")

    def test_nobody_deletes_and_only_administrators_may_step_back(self):
        for group in ("Administrator", "IT Support", "Viewer"):
            codenames = set(Group.objects.get(name=group).permissions.values_list("codename", flat=True))
            with self.subTest(group=group):
                self.assertIn("view_clientrequest", codenames)
                self.assertFalse(codenames & {"delete_clientrequest", "delete_clientrequestline"})
                self.assertEqual("add_clientrequest" in codenames, group != "Viewer")
                self.assertEqual("change_clientrequest" in codenames, group != "Viewer")
                self.assertEqual("step_back_clientrequest" in codenames, group == "Administrator")
        request = self._request()
        superuser = User.objects.create_superuser("rq-root", "root@example.com", "test-pass")
        self.client.force_login(superuser)
        self.assertEqual(self.client.delete(self._url(request)).status_code, 405)
        admin_request = RequestFactory().get("/")
        admin_request.user = superuser
        model_admin = admin.site._registry[ClientRequest]
        self.assertFalse(model_admin.has_delete_permission(admin_request))
        self.assertFalse(model_admin.has_change_permission(admin_request))

    def test_reserving_needs_request_reservation_and_unit_permissions(self):
        unit = self._unit("API-1")
        request = self._request()
        payload = {"lines": [{"line": self._line(request).pk, "unit_ids": [unit.pk]}]}
        needed = ("change_clientrequest", "add_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*[code for code in needed if code != missing])
                self.assertEqual(self._post(self._url(request, "reserve"), payload).status_code, 403)
        self.assertFalse(ReservationRecord.objects.exists())

        self._login(*needed, "view_reservationrecord")
        response = self._post(self._url(request, "reserve"), payload)

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["status"], "received")
        self.assertEqual(len(response.json()["reservations"]), 1)
        self.assertEqual(self._movements(unit), ["reserved"])

    def test_cancelling_needs_release_permissions_only_when_it_releases(self):
        empty = self._request()
        held = self._request()
        self._reserve(held, [self._unit("API-2")])
        self._login("change_clientrequest")
        self.assertEqual(self._post(self._url(empty, "cancel"), {"cancel_reason": "x"}).status_code, 200)
        needed = ("change_clientrequest", "change_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*[code for code in needed if code != missing])
                response = self._post(self._url(held, "cancel"), {"cancel_reason": "x"})
                self.assertEqual(response.status_code, 403)
        self.assertEqual(self._status(held), "received")

        self._login(*needed)
        self.assertEqual(self._post(self._url(held, "cancel"), {"cancel_reason": "x"}).status_code, 200)
        self.assertEqual(self._status(held), "cancelled")

    def test_receiving_from_requests_needs_its_permissions_and_fills_them(self):
        first = self._order(self._request())
        second = self._order(self._request(client=self.beta, lines=[(self.pos, 1)]))
        payload = {
            "supplier": self.supplier.pk,
            "po_number": "PO-1",
            "item_inputs": [
                {"product": self.product.pk, "quantity": 1, "auto_serial_count": 1, "request_line": self._line(first).pk},
                {"product": self.pos.pk, "quantity": 1, "serial_numbers": ["API-POS"], "request_line": self._line(second, self.pos).pk},
            ],
        }
        base = ("add_receivingrecord", "add_productunit")
        needed = ("change_clientrequest", "add_reservationrecord", "change_productunit")
        for missing in needed:
            with self.subTest(missing=missing):
                self._login(*base, *[code for code in needed if code != missing])
                self.assertEqual(self._post("/api/stock/receiving-records/", payload).status_code, 403)
        self.assertFalse(ReceivingRecord.objects.exists())

        self._login(*base, *needed)
        response = self._post("/api/stock/receiving-records/", payload)

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            [row["request_number"] for row in response.json()["request_reservations"]],
            [first.request_number, second.request_number],
        )
        self.assertEqual((self._status(first), self._status(second)), ("received", "received"))
        generic = ProductUnit.objects.get(product=self.product)
        self.assertTrue(generic.serial_is_generated)
        self.assertEqual(self._movements(generic), ["received", "reserved"])

    def test_payload_has_progress_availability_and_linked_records(self):
        stocked = self._unit("PAY-1")
        self._unit("PAY-2")
        request = self._order(self._request(lines=[(self.product, 1), (self.pos, 2)], handled_by=self.user))
        reservation = self._reserve(request, [stocked])
        receiving = self._receive((self._line(request, self.pos), ["PAY-R"]))
        delivery = self._deliver(reservation)
        self._member("rq-reader", "Viewer")

        body = self.client.get(self._url(request)).json()

        self.assertEqual((body["status"], body["status_label"], body["client_name"]), ("ordered", "Ordered", "Acme"))
        self.assertEqual((body["supplier_name"], body["po_number"], body["handled_by_name"]), ("Parts Co", "PO-1", "stock-staff"))
        self.assertFalse(body["handled_by_me"])
        lines = {line["product_name"]: line for line in body["lines"]}
        self.assertEqual(
            [lines["Zebra scanner"][key] for key in ("quantity", "available_units", "delivered_count", "outstanding", "progress")],
            [1, 1, 1, 0, "1 of 1 delivered"],
        )
        self.assertEqual(
            [lines["Sunmi POS"][key] for key in ("quantity", "available_units", "received_count", "outstanding", "progress")],
            [2, 0, 1, 1, "1 of 2 received"],
        )
        self.assertEqual(body["total_quantity"], 3)
        self.assertEqual(len(body["reservations"]), 2)
        self.assertEqual(
            [(row["receiving_number"], row["units"]) for row in body["receivings"]],
            [(receiving.receiving_number, 1)],
        )
        self.assertEqual(
            [(row["delivery_number"], row["units"], row["status"]) for row in body["deliveries"]],
            [(delivery.delivery_number, 1, "completed")],
        )

        self._login("view_clientrequest")
        limited = self.client.get(self._url(request)).json()
        self.assertEqual((limited["reservations"], limited["receivings"], limited["deliveries"]), (None, None, None))

    def test_list_filters_and_query_count(self):
        first = self._request(reference="Email about scanners")
        self._order(self._request(client=self.beta))
        delivered = self._request()
        self._deliver(self._reserve(delivered, [self._unit("LST-1")]))
        self._member("rq-list", "IT Support")

        def numbers(**params):
            return {row["request_number"] for row in self.client.get(self.BASE, params).json()}

        self.assertEqual(len(numbers()), 3)
        self.assertEqual(numbers(client=self.acme.pk), {first.request_number, delivered.request_number})
        self.assertEqual(numbers(client=self.acme.pk, open=1), {first.request_number})
        self.assertEqual(numbers(q="about scanners"), {first.request_number})
        self.assertEqual(numbers(client="abc"), set())
        self.assertEqual(len(numbers(receivable=1)), 1)
        with CaptureQueriesContext(connection) as three:
            self.client.get(self.BASE)
        self._request()
        self._request()
        with CaptureQueriesContext(connection) as five:
            self.client.get(self.BASE)
        self.assertEqual(len(five), len(three))

    def test_handlers_hide_pending_and_inactive_users(self):
        User.objects.create_user(username="pending-new.hire", password="test-pass")
        User.objects.create_user(username="gone", password="test-pass", is_active=False)
        self._member("rq-picker", "IT Support")

        names = [row["name"] for row in self.client.get(f"{self.BASE}handlers/").json()]

        self.assertIn("rq-picker", names)
        self.assertNotIn("pending-new.hire", names)
        self.assertNotIn("gone", names)

    def test_global_search_finds_requests(self):
        request = self._order(self._request(reference="Re: kitchen terminal"))
        self._member("rq-search", "Viewer")

        for query in (request.request_number, "Acme", "kitchen term", "PO-1", "Parts Co"):
            with self.subTest(query=query):
                groups = self.client.get("/api/stock/search/", {"q": query}).json()["groups"]
                group = next(group for group in groups if group["key"] == "client_requests")
                self.assertEqual(group["label"], "Client Requests")
                result = group["results"][0]
                self.assertEqual(result["title"], request.request_number)
                self.assertEqual(result["subtitle"], "Acme - Ordered")
                self.assertEqual(result["href"], f"/operations/client-requests/{request.pk}/")
        self._login("view_client")
        keys = [g["key"] for g in self.client.get("/api/stock/search/", {"q": "Acme"}).json()["groups"]]
        self.assertNotIn("client_requests", keys)

    def test_pages_and_initial_data(self):
        request = self._request()
        self._member("rq-pages", "IT Support")
        for url in ("/operations/client-requests/", "/operations/client-requests/new/", f"/operations/client-requests/{request.pk}/"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)
        permissions = self.client.get("/").context["initial_data"]["permissions"]
        self.assertTrue(permissions["canCreateClientRequest"])
        self.assertTrue(permissions["canReceiveFromRequest"])
        self.assertFalse(permissions["canStepBackClientRequest"])

        self._member("rq-pages-viewer", "Viewer")
        self.assertEqual(self.client.get("/operations/client-requests/new/").status_code, 403)
        self.assertEqual(self.client.get("/operations/client-requests/").status_code, 200)


class ClientRequestDashboardTests(ClientRequestTestCase):
    def _aged(self, request, **fields):
        ClientRequest.objects.filter(pk=request.pk).update(**fields)
        return request

    def _viewer(self):
        user = User.objects.create_user(username="rq-dash", password="test-pass")
        user.groups.clear()
        user.user_permissions.add(Permission.objects.get(codename="view_clientrequest"))
        return User.objects.get(pk=user.pk)

    def test_counts_by_stage_and_attention_at_the_thresholds(self):
        ago = lambda days: self.today - timedelta(days=days)
        self._request()
        # Waiting for PO: exactly 3 days is not yet late, 4 days is.
        for days in (3, 4):
            self._aged(self._request(), status="waiting_po", po_sent_date=ago(days))
        # Ordered: due today is not late, yesterday is.
        for days in (0, 1, 2):
            self._aged(self._request(), status="ordered", expected_date=ago(days))
        # Received: exactly 7 days is not yet late, 8 days is.
        for days in (7, 8):
            self._aged(self._request(), status="received", received_date=ago(days))
        self._aged(self._request(), status="delivered", received_date=ago(30), expected_date=ago(30))
        self._aged(self._request(), status="cancelled", po_sent_date=ago(30))

        dashboard = build_dashboard(self._viewer())

        section = next(s for s in dashboard["sections"] if s["key"] == "client_requests")
        self.assertEqual(
            [(stat["key"], stat["value"]) for stat in section["stats"]],
            [
                ("requests_requested", 1),
                ("requests_waiting_po", 2),
                ("requests_po_approved", 0),
                ("requests_ordered", 3),
                ("requests_received", 2),
            ],
        )
        self.assertEqual(section["headline"]["value"], 8)
        self.assertEqual(section["stats"][1]["href"], "/operations/client-requests/?stage=waiting_po")
        rows = {row["key"]: row for row in dashboard["attention"]}
        self.assertEqual(
            {key: (row["count"], row["href"]) for key, row in rows.items()},
            {
                "client_requests_waiting_po": (1, "/operations/client-requests/?attention=waiting_po"),
                "client_requests_overdue_order": (2, "/operations/client-requests/?attention=overdue_order"),
                "client_requests_undelivered": (1, "/operations/client-requests/?attention=undelivered"),
            },
        )
        self.assertEqual(
            rows["client_requests_waiting_po"]["label"], "request waiting for a PO more than 3 days"
        )
        self.assertEqual({row["module"] for row in rows.values()}, {"operations"})

        # The list rows the links filter to are exactly the counted ones.
        self.client.force_login(self._viewer_login())
        listed = self.client.get("/api/stock/client-requests/").json()
        for name in ("waiting_po", "overdue_order", "undelivered"):
            self.assertEqual(
                len([row for row in listed if name in row["attention"]]),
                rows[f"client_requests_{name}"]["count"],
            )

    def _viewer_login(self):
        return User.objects.get(username="rq-dash")

    def test_nothing_without_the_view_permission(self):
        self._request()
        user = User.objects.create_user(username="rq-none", password="test-pass")
        user.groups.clear()

        self.assertEqual(build_dashboard(User.objects.get(pk=user.pk)), {"attention": [], "sections": []})
