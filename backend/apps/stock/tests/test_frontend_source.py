from django.test import SimpleTestCase

from apps.core.ui_config import UI_TOKENS, ui_item

from .helpers import (
    REACT_APP_SOURCE,
    REACT_REGISTRY_SOURCE,
    REACT_STATUS_STYLES_SOURCE,
    REACT_SHELL_TEMPLATE,
)


class ViewerControlsSourceTests(SimpleTestCase):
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


class SearchBarSourceTests(SimpleTestCase):
    def test_the_shared_search_bar_keeps_its_height_in_stacked_rows(self):
        source = (REACT_APP_SOURCE.parent.parent / "components" / "ui" / "SearchBar.jsx").read_text(
            encoding="utf-8"
        )

        self.assertIn("flex h-10 min-h-10 ", source)
