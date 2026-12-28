from django.test import SimpleTestCase

from apps.core.ui_config import UI_TOKENS, ui_item

from .helpers import (
    DELIVERY_RECORD_DETAIL_DECLARATIONS,
    PRODUCT_DETAILS_DECLARATIONS,
    FRONTEND_SRC,
    REACT_APP_SOURCE,
    REACT_REGISTRY_SOURCE,
    REACT_STATUS_STYLES_SOURCE,
    REACT_SHELL_TEMPLATE,
    react_app_source,
    react_declarations,
)


class ViewerControlsSourceTests(SimpleTestCase):
    def test_frontend_hides_viewer_write_controls(self):
        routes_source = react_app_source()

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
        app_source = react_app_source()

        self.assertNotIn("<Download", app_source)
        self.assertNotIn("<Truck", app_source)
        self.assertIn("workflowMeta", REACT_REGISTRY_SOURCE.read_text(encoding="utf-8"))

    def test_command_center_layout_removes_duplicate_panels(self):
        command_center_source = react_declarations("CommandCenter")

        self.assertNotIn("<QuickActions", command_center_source)
        self.assertNotIn("<LowStockPanel", command_center_source)

    def test_topbar_has_theme_toggle_and_account_menu_without_refresh_or_quick_add(self):
        topbar_source = react_declarations(
            "Topbar",
            "stockCountText",
            "AvailableCount",
            "GLOBAL_SEARCH_MIN_QUERY_LENGTH",
            "GLOBAL_SEARCH_DEBOUNCE_MS",
            "GlobalSearch",
        )

        self.assertIn("<ThemeToggle", topbar_source)
        self.assertIn("<AccountMenu", topbar_source)
        self.assertNotIn("<QuickAddMenu", topbar_source)
        self.assertNotIn("<LogoutForm", topbar_source)
        self.assertNotIn("Refresh", topbar_source)

        account_menu_source = react_declarations("AccountMenu")
        self.assertIn("data.user?.displayName || data.user?.username", account_menu_source)
        self.assertIn("action={data.logoutHref}", account_menu_source)
        self.assertIn("Log out", account_menu_source)

    def test_product_details_page_renders_stock_units_and_permission_aware_actions(self):
        app_source = react_app_source()
        product_details_source = react_declarations(*PRODUCT_DETAILS_DECLARATIONS)

        self.assertIn("function ProductUnitRegister", app_source)
        self.assertIn("<ProductUnitRegister", product_details_source)
        self.assertIn("units={units}", product_details_source)
        self.assertIn("movements={movements}", product_details_source)
        self.assertIn("data.api.productMovements", product_details_source)
        self.assertIn('["Movements", movementsTotal]', product_details_source)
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
        inventory_table_source = react_declarations(
            "InventoryTable", "InventoryProductRow", "InventoryGroupRows"
        )
        inline_detail_source = react_declarations("ProductDetail", "ProductGroupPanel")

        self.assertIn("onSelect(product.id)", inventory_table_source)
        self.assertNotIn("window.location.assign", inventory_table_source)
        self.assertIn('href={`/inventory/products/${product.id}/`}', inline_detail_source)
        self.assertNotIn("/admin/bim_stock/productunit/?q=", inline_detail_source)
        self.assertIn("{canEditProduct ? (", inline_detail_source)
        self.assertIn("Panel close coming later", inline_detail_source)
        self.assertIn("Full View", inline_detail_source)

    def test_inventory_page_reuses_command_center_kpi_cards(self):
        app_source = react_app_source()
        inventory_page_source = react_declarations(
            "InventoryPage",
            "downloadCsv",
            "inventoryHolders",
            "INVENTORY_UNIT_ROW_LIMIT",
            "unitProductHref",
            "UnitWhere",
            "UnitSerial",
            "STOCK_UNIT_CHIPS",
            "filterStockUnits",
            "stockFilterLabel",
            "StockStatusChips",
            "NoUnitsUnderFilter",
            "readStockUnitParams",
            "writeStockUnitParams",
            "InventoryUnitsView",
        )

        self.assertIn("const inventoryKpis = [", inventory_page_source)
        self.assertIn("<KpiGrid items={inventoryKpis}", inventory_page_source)
        self.assertNotIn("<InventoryMetric", inventory_page_source)
        self.assertNotIn("function InventoryMetric", app_source)

    def test_visible_future_actions_are_disabled_or_marked_coming_later(self):
        inventory_header_source = react_declarations(
            "InventoryHeader",
            "Select",
            "SortableHeader",
            "groupIdOf",
            "buildInventoryRows",
            "inventoryRowStock",
            "inventoryRowName",
            "isEmptyMember",
            "InventoryTable",
            "InventoryProductRow",
            "InventoryGroupRows",
            "TableMessage",
            "Avatar",
            "STOCK_COLUMN_STATUS_FIELD",
            "STOCK_COLUMN_STATUS_LABEL",
            "STOCK_COLUMN_NO_TOTAL_STATUSES",
            "STOCK_COLUMN_STATUS_ACCENT",
            "StockBar",
            "productStatusInfo",
            "ProductStatus",
        )
        stock_entry_source = react_declarations("StockEntryPage", "QuickAddProductModal")

        # Export works now: it downloads the listed products or units as CSV.
        self.assertIn("onClick={onExport}", inventory_header_source)
        self.assertNotIn("Export coming later", inventory_header_source)
        self.assertIn("onScan={handleProductScan}", stock_entry_source)

    def test_add_product_page_can_create_catalogue_lookups_inline(self):
        app_source = react_app_source()
        add_product_source = react_declarations("AddProductPage")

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
        header_source = react_declarations("AddProductHeader")

        self.assertIn("Add Product", header_source)
        self.assertNotIn("BIM Nexus", header_source)
        self.assertNotIn("BIM Stock", header_source)
        self.assertNotIn(">05<", header_source)
        self.assertNotIn('className="font-mono text-white">05', header_source)

    def test_add_product_page_supports_click_drop_and_upload_for_product_images(self):
        add_product_source = react_declarations("AddProductPage")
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
        app_source = react_app_source()
        stock_entry_source = react_declarations("StockEntryPage", "QuickAddProductModal")

        self.assertIn("function SearchableCreatableSelect", app_source)
        self.assertIn("function createSupplierOption", stock_entry_source)
        self.assertIn("__pending: true", stock_entry_source)
        self.assertIn('label="Supplier"', stock_entry_source)
        self.assertIn('placeholder="Search or create supplier..."', stock_entry_source)
        self.assertIn("onCreate={createSupplierOption}", stock_entry_source)
        self.assertNotIn("options={suppliers.map((item) => [item.id, item.name])}", stock_entry_source)

    def test_receive_stock_date_defaults_to_today_and_uses_calendar_input(self):
        stock_entry_source = react_declarations("StockEntryPage", "QuickAddProductModal")

        self.assertIn('todayLocal()', stock_entry_source)
        self.assertIn("entryDate: today", stock_entry_source)
        self.assertIn('label={isReceiving ? "Receiving Date" : "Entry Date"}', stock_entry_source)
        self.assertIn('<DateInput value={form.entryDate}', stock_entry_source)

    def test_receive_stock_received_by_uses_logged_in_user_without_selector(self):
        stock_entry_source = react_declarations("StockEntryPage", "QuickAddProductModal")

        self.assertIn('const handledByName = data.user?.displayName || data.user?.username || "-"', stock_entry_source)
        self.assertIn('value={handledByName}', stock_entry_source)
        self.assertNotIn("activeUsers", stock_entry_source)
        self.assertNotIn("data.api.activeUsers", stock_entry_source)
        self.assertNotIn("form.handledBy", stock_entry_source)
        self.assertNotIn('<Field label={isReceiving ? "Received By" : "Added By"}>', stock_entry_source)
        self.assertNotIn('placeholder="Select active user"', stock_entry_source)

    def test_receive_stock_submits_one_receiving_record_and_preserves_add_unit_api(self):
        stock_entry_source = react_declarations("StockEntryPage", "QuickAddProductModal")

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
        app_source = react_app_source()
        receiving_source = react_declarations(
            "ReceivingRecordsPage", "receivingStatus", "ReceivingRecordsTable"
        )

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
        app_source = react_app_source()
        detail_source = react_declarations("ReceivingRecordDetailPage", "ReceivingCorrectionPanel")

        self.assertIn("data.api.receivingRecordDetail", detail_source)
        self.assertIn("receivingId", detail_source)
        self.assertIn("Back to Receiving Records", detail_source)
        self.assertIn("record.items", detail_source)
        self.assertIn("<ReceivingItemsTable", detail_source)
        self.assertIn("Reference cost only", app_source)
        self.assertIn("<ReceivingRecordDetailPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Receiving Record"', app_source)

    def test_delivery_records_route_uses_real_api_screen(self):
        app_source = react_app_source()
        delivery_source = react_declarations("DeliveryRecordsPage", "DeliveryRecordsTable")

        self.assertIn("data.api.deliveries", delivery_source)
        self.assertIn("fetch(endpoint", delivery_source)
        self.assertIn("Delivery Records", delivery_source)
        self.assertIn("record.total_units", delivery_source)
        self.assertIn("customer_name", delivery_source)
        self.assertIn("<EmptyState", delivery_source)
        self.assertIn("<DeliveryRecordsPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Delivery Records"', app_source)

    def test_delivery_record_detail_route_uses_real_api_screen(self):
        app_source = react_app_source()
        detail_source = react_declarations(*DELIVERY_RECORD_DETAIL_DECLARATIONS)

        self.assertIn("data.api.deliveryDetail", detail_source)
        self.assertIn("deliveryId", detail_source)
        self.assertIn("Back to Delivery Records", detail_source)
        self.assertIn("record.items", detail_source)
        self.assertIn("Delivered Items", detail_source)
        self.assertIn("<DeliveryRecordDetailPage data={data}", app_source)
        self.assertNotIn('<PlaceholderPage data={data} title="Delivery Record"', app_source)

    def test_delivery_record_detail_has_office_safe_correction_actions(self):
        detail_source = react_declarations(*DELIVERY_RECORD_DETAIL_DECLARATIONS)

        self.assertIn("Edit Details", detail_source)
        self.assertIn("Cancel Record", detail_source)
        self.assertIn("ClientPicker", detail_source)
        self.assertIn("client_name_input", detail_source)
        self.assertNotIn("customer_name: correctionForm", detail_source)
        self.assertIn("delivery_date", detail_source)
        self.assertIn("cancel_reason", detail_source)
        self.assertIn("Wrong unit, product, or serial entries should be cancelled and recreated when safe.", detail_source)

    def test_client_return_action_is_only_on_delivery_detail(self):
        receiving_detail_source = react_declarations("ReceivingRecordDetailPage")
        delivery_detail_source = react_declarations(*DELIVERY_RECORD_DETAIL_DECLARATIONS)

        self.assertNotIn("Create Client Return", receiving_detail_source)
        self.assertNotIn("client-returns/new", receiving_detail_source)
        self.assertIn("Create Client Return", delivery_detail_source)
        self.assertIn("client-returns/new", delivery_detail_source)

    def test_create_delivery_redirects_to_delivery_detail(self):
        delivery_source = react_declarations("CreateDeliveryPage")

        self.assertIn(
            "navigateAfterDelay(created.id ? `/operations/deliveries/${created.id}/` : data.routes.deliveryRecords)",
            delivery_source,
        )
        self.assertNotIn("window.location.assign(data.routes.inventory)", delivery_source)

    def test_operations_record_routes_separate_list_and_detail_matches(self):
        router_source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        routes_source = router_source[router_source.index("const appRoutes = ["):]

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
        app_source = react_app_source()

        self.assertIn("function ReservationRecordsPage", app_source)
        self.assertIn("function ReservationRecordDetailPage", app_source)
        self.assertIn("function CreateReservationPage", app_source)
        self.assertIn("data.api.reservations", app_source)
        self.assertIn("data.api.reservationDetail", app_source)
        self.assertIn("Release Reservation", app_source)
        self.assertIn("Deliver reserved stock to the client directly", app_source)
        self.assertIn("/operations/deliveries/new/?reservation=", app_source)

    def test_frontend_has_issue_list_detail_and_create_screens(self):
        app_source = react_app_source()

        self.assertIn("function IssueRecordsPage", app_source)
        self.assertIn("function IssueRecordDetailPage", app_source)
        self.assertIn("function CreateIssuePage", app_source)
        self.assertIn("data.api.issues", app_source)
        self.assertIn("data.api.issueDetail", app_source)
        self.assertIn("Return Assignment", app_source)
        self.assertIn("Assigned units must be returned before delivery.", app_source)

    def test_frontend_has_repair_list_detail_and_create_screens(self):
        app_source = react_app_source()

        self.assertIn("function RepairRecordsPage", app_source)
        self.assertIn("function RepairRecordDetailPage", app_source)
        self.assertIn("function CreateRepairPage", app_source)
        self.assertIn("data.api.repairs", app_source)
        self.assertIn("data.api.repairDetail", app_source)
        self.assertIn("Resolve Repair", app_source)
        self.assertIn("Reserved, issued, and sold units must use their own workflows before repair.", app_source)

    def test_frontend_has_removal_list_detail_and_create_screens(self):
        app_source = react_app_source()

        self.assertIn("function RemovalRecordsPage", app_source)
        self.assertIn("function RemovalRecordDetailPage", app_source)
        self.assertIn("function CreateRemovalPage", app_source)
        self.assertIn("data.api.removals", app_source)
        self.assertIn("data.api.removalDetail", app_source)
        self.assertIn("exclude_status=sold,removed", app_source)
        self.assertIn("This removal is permanent. Units do not return to active stock.", app_source)

    def test_frontend_has_client_return_list_detail_and_create_screens(self):
        app_source = react_app_source()

        self.assertIn("function ClientReturnRecordsPage", app_source)
        self.assertIn("function ClientReturnRecordDetailPage", app_source)
        self.assertIn("function CreateClientReturnPage", app_source)
        self.assertIn("data.api.clientReturns", app_source)
        self.assertIn("data.api.clientReturnDetail", app_source)
        # Read from the create screen: the printed note has the same two labels.
        create_source = react_declarations("CreateClientReturnPage")
        self.assertIn("Return to available", create_source)
        self.assertIn("Send to repair", create_source)
        self.assertIn("not a delivery cancellation", app_source)
        self.assertIn("not a financial refund or credit", app_source)

    def test_frontend_inventory_status_vocabulary_matches_product_unit_statuses(self):
        app_source = react_app_source()
        status_source = REACT_STATUS_STYLES_SOURCE.read_text(encoding="utf-8")

        for status in ("available", "reserved", "issued", "sold", "repair", "inactive"):
            self.assertIn(f'["{status}",', app_source)
            self.assertIn(f"{status}:", status_source)

        self.assertNotIn('["returned",', app_source)
        self.assertNotIn("returned:", status_source)
        self.assertNotIn("damaged:", status_source)

    def test_legacy_stock_template_routes_are_not_exposed(self):
        app_source = react_app_source()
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
        "CreateReservationPage",
        "CreateIssuePage",
        "CreateRepairPage",
        "CreateRemovalPage",
        "CreateClientReturnPage",
        "CreateDeliveryPage",
    )
    # The helpers the pickers share: none of them filters units on its own either.
    PICKER_HELPERS = (
        "findUnitBySerial",
        "SERIAL_TYPE_LABELS",
        "serialTypeLabel",
        "genericGroupKey",
        "oldestGenericUnits",
        "buildUnitPickerRows",
        "genericCountLabel",
        "GenericUnitRow",
        "UnitPickerResults",
        "groupSelectedUnits",
        "groupGenericItems",
        "ItemSerialText",
        "SelectedUnitsTable",
    )

    def _source(self):
        return react_app_source()

    def test_receiving_sends_only_typed_serials_and_an_auto_count(self):
        entry = react_declarations("StockEntryPage", "QuickAddProductModal")
        self.assertIn("auto_serial_count: quantity - typedSerials.length", entry)
        self.assertIn("serial_numbers: typedSerials", entry)
        self.assertNotIn("buildGeneratedSerial", entry)
        self.assertNotIn("serialBatch", entry)
        # Add Unit omits the serial when none was typed; the backend makes it.
        self.assertIn("...(serialNumber ? { serial_number: serialNumber } : {})", entry)

    def test_every_picker_uses_the_shared_generic_helpers(self):
        for page in self.PICKER_PAGES:
            with self.subTest(page=page):
                body = react_declarations(page)
                self.assertIn("buildUnitPickerRows(", body)
                self.assertIn("<UnitPickerResults", body)
                self.assertIn("onAddGeneric={addUnits}", body)
                self.assertIn("findUnitBySerial(", body)  # scanning still picks one unit
                self.assertNotIn("filteredUnits", react_declarations(page, *self.PICKER_HELPERS))
                self.assertIn("unit_ids:", body)  # payload shape unchanged

    def test_helpers_pick_oldest_first_and_merge_per_product_and_status(self):
        source = self._source()
        self.assertIn("function oldestGenericUnits(units, count)", source)
        self.assertIn('const a = left.purchase_date || "9999-12-31";', source)
        self.assertIn("left.id - right.id", source)
        self.assertIn("function genericGroupKey(unit)", source)
        self.assertIn("function groupSelectedUnits(units)", source)

    def test_client_return_loads_generic_groups_from_the_server(self):
        page = react_declarations("CreateClientReturnPage")
        self.assertIn("returnable-generic-groups/", page)
        self.assertIn("rank", page)  # server order = oldest delivery first
        self.assertIn("group.client.id === returnClient.id", page)

    def test_search_does_not_match_a_generic_units_made_up_serial(self):
        source = self._source()
        self.assertIn("const text = isGeneric ? fields : `${fields} ${unit.serial_number}`;", source)


class GenericDisplaySourceTests(SimpleTestCase):
    """Record pages merge generic units; Stock Units keeps every unit."""

    def _source(self):
        return react_app_source()

    def test_all_item_tables_merge_generic_lines(self):
        for table in (
            "ReceivingItemsTable",
            "DeliveryItemsTable",
            "ReservationItemsTable",
            "IssueItemsTable",
            "RepairItemsTable",
            "RemovalItemsTable",
            "ClientReturnItemsTable",
        ):
            with self.subTest(table=table):
                body = react_declarations(table)
                self.assertIn("groupGenericItems(items)", body)
                self.assertIn("<ItemSerialText", body)

    def test_edit_panels_apply_a_merged_line_edit_to_every_item(self):
        receiving = react_declarations("ReceivingCorrectionPanel")
        delivery = react_declarations("DeliveryCorrectionPanel")
        self.assertIn("group.items.forEach((member) => onItemChange(member.id, field, value))", receiving)
        self.assertIn("group.items.forEach((member) => onItemChange(member.id, value))", delivery)

    def test_generic_item_lines_show_no_serial_and_a_count(self):
        source = self._source()
        self.assertIn("function groupGenericItems(items)", source)
        self.assertIn("No serial", react_declarations("ItemSerialText"))

    def test_stock_units_view_and_csv_show_generated_or_real(self):
        source = self._source()
        self.assertIn('const SERIAL_TYPE_LABELS = { generated: "Generated", real: "Real" };', source)
        self.assertIn('<th className="px-4 py-3 font-medium">Serial Type</th>', source)
        self.assertIn(
            '["Serial Number", "Serial Type", "Product", "SKU", "Status", "Where", "Supplier", "Cost", "Purchase Date", "Notes", "Group"]',
            source,
        )
        # Still every unit: the view has no generic merging.
        units_view = react_declarations("InventoryUnitsView")
        self.assertNotIn("groupGenericItems", units_view)
        self.assertNotIn("groupSelectedUnits", units_view)


class SearchBarSourceTests(SimpleTestCase):
    def test_the_shared_search_bar_keeps_its_height_in_stacked_rows(self):
        source = (REACT_APP_SOURCE.parent.parent / "components" / "ui" / "SearchBar.jsx").read_text(
            encoding="utf-8"
        )

        self.assertIn("flex h-10 min-h-10 ", source)


class LookAndFeelSourceTests(SimpleTestCase):
    """The approved "B Modern" look: neutral black and warm off-white themes."""

    def test_theme_tokens_use_neutral_black_dark_and_warm_light(self):
        css = (FRONTEND_SRC / "styles.css").read_text(encoding="utf-8")

        for token in (
            "--bim-page: #101011;",
            "--bim-panel: #18181b;".replace("#18181b", "#18181a"),
            "--bim-panel-2: #1f1f22;",
            "--bim-border: #2a2a2e;",
            "--bim-page: #f6f5f2;",
            "--bim-radius-panel: 1rem;",
            "--bim-radius-control: 0.625rem;",
        ):
            with self.subTest(token=token):
                self.assertIn(token, css)
        self.assertNotIn("#1b1a18", css)

    def test_ctrl_or_cmd_k_opens_the_search_palette(self):
        source = react_declarations("GlobalSearch")

        for needle in ("ctrlKey", "metaKey", "setPaletteOpen", "<SearchPalette", "Ctrl K"):
            with self.subTest(needle=needle):
                self.assertIn(needle, source)
        self.assertNotIn("bg-black", source)

    def test_standard_input_avoids_bg_black(self):
        source = (FRONTEND_SRC / "components" / "ui" / "Input.jsx").read_text(encoding="utf-8")

        self.assertNotIn("bg-black", source)

    def test_kpi_cards_use_one_accent_colour_except_severity(self):
        source = (FRONTEND_SRC / "components" / "dashboard" / "KpiGrid.jsx").read_text(encoding="utf-8")

        for colour in ("violet-500/70", "indigo-500/70", "sky-500/70", "cyan-500/70", "yellow-500/70", "teal-500/70", "pink-500/70"):
            with self.subTest(colour=colour):
                self.assertNotIn(colour, source)
        for label in ("Needs Upgrade", "Overdue", "Low Stock Alerts", "Out of Stock Products"):
            with self.subTest(label=label):
                self.assertIn(f'"{label}"', source)
        self.assertNotIn("rounded-lg border bg-nexus-panel", source)

    def test_sticky_side_panels_sit_below_the_sticky_top_bar(self):
        for relative in (
            "pages/inventory/ProductDetail.jsx",
            "pages/inventory/AddProductPage.jsx",
            "pages/operations/deliveries/DeliveryRecordDetailPage.jsx",
            "pages/operations/receiving/ReceivingRecordDetailPage.jsx",
            "pages/operations/updaters/UpdaterRolloutPage.jsx",
        ):
            with self.subTest(file=relative):
                source = (FRONTEND_SRC / relative).read_text(encoding="utf-8")
                self.assertNotIn("xl:top-5", source)
                self.assertIn("xl:top-20", source)
        product_detail = (FRONTEND_SRC / "pages/inventory/ProductDetail.jsx").read_text(encoding="utf-8")
        self.assertIn("xl:h-[calc(100vh-6rem)]", product_detail)


class SearchPaletteSourceTests(SimpleTestCase):
    """The Ctrl K palette: a centred dialog over the global search endpoint with
    grouped results, permission-gated actions and keyboard navigation."""

    def test_palette_is_a_keyboard_driven_dialog_on_the_search_endpoint(self):
        source = react_declarations("SearchPalette", "paletteSections", "PALETTE_SECTIONS")

        for needle in (
            'role="dialog"',
            'aria-modal="true"',
            "useGlobalSearch(data.api?.search",
            '"ArrowDown"',
            '"ArrowUp"',
            '"Enter"',
            '"Escape"',
            "navigate(items[active].href)",
            '"Serials"',
            '"Clients and orders"',
            '"Actions"',
        ):
            with self.subTest(needle=needle):
                self.assertIn(needle, source)
        self.assertNotIn("bg-zinc-9", source)

    def test_palette_actions_need_their_permissions(self):
        source = react_declarations("paletteActions")

        for flag in ("canViewStockUnits", "canReceiveStock", "canCreateClientRequest", "canViewClientRequest", "canCreateDelivery"):
            with self.subTest(flag=flag):
                self.assertIn(f"permissions.{flag}", source)
        self.assertIn("action.allowed", source)

    def test_palette_renders_on_the_body_and_keeps_tab_inside(self):
        # The sticky top bar has a backdrop blur, which makes it the containing
        # block of a fixed overlay inside it: the palette must leave it.
        source = react_declarations("SearchPalette")

        self.assertIn("createPortal(", source)
        self.assertIn("document.body", source)
        self.assertIn('"Tab"', source)

    def test_enter_waits_for_the_current_querys_results(self):
        # While the results on screen are still the previous query's, Enter must
        # not open one of them; arrows and Escape keep working.
        palette = react_declarations("SearchPalette")
        self.assertIn("search.resultsCurrent", palette)
        hook = react_declarations("useGlobalSearch")
        self.assertIn("setResultsQuery(trimmedQuery)", hook)
        self.assertIn("searchResultsCurrent(", hook)
        helper = react_declarations("searchResultsCurrent")
        self.assertIn("loading", helper)
        self.assertIn("resultsQuery", helper)

    def test_topbar_field_and_palette_share_one_search_hook(self):
        self.assertIn("useGlobalSearch(", react_declarations("GlobalSearch"))
        self.assertIn("fetch(", react_declarations("useGlobalSearch"))
        self.assertNotIn("fetch(", react_declarations("GlobalSearch"))


class SerialLookupSourceTests(SimpleTestCase):
    def test_route_and_page_use_the_lookup_api_scan_and_timeline(self):
        self.assertIn('path === "/serial-lookup/"', react_app_source())
        page = react_declarations("SerialLookupPage", "UnitHistory", "TimelineStep", "LookupResults")

        for needle in (
            "data.api?.serialLookup",
            "<ScanButton",
            "permissions.canViewStockUnits",
            "permissions.canViewMovementHistory",
            "timelineKindMeta",
            "<RecordNumberLink",
            "<UnitWhere",
        ):
            with self.subTest(needle=needle):
                self.assertIn(needle, page)
        for word in ("price", "cost"):
            self.assertNotIn(word, page.lower())

    def test_every_backend_step_kind_has_a_timeline_marker(self):
        from apps.stock.selectors import MOVEMENT_STEP_KINDS

        registry = REACT_REGISTRY_SOURCE.read_text(encoding="utf-8")
        for kind in {*MOVEMENT_STEP_KINDS.values(), "requested", "ordered", "reported", "other"}:
            with self.subTest(kind=kind):
                self.assertRegex(registry, rf"\n  {kind}: {{ icon: ")

    def test_nav_token_is_in_both_registries(self):
        self.assertEqual(UI_TOKENS["serial_lookup"]["icon"], "scan-barcode")
        self.assertIn('serial_lookup: { icon: "scan-barcode", tone: "orange" }', REACT_REGISTRY_SOURCE.read_text(encoding="utf-8"))


class NeedsActionSourceTests(SimpleTestCase):
    def test_command_center_shows_needs_action_rows_with_one_button_each(self):
        command_center = react_declarations("CommandCenter")
        self.assertIn('title="Needs action"', command_center)
        self.assertIn("dashboardData.dashboard?.actions", command_center)
        # Attention rows already shown as action rows are not counted twice.
        self.assertIn("actionsCover.includes(item.key)", command_center)

        row = react_declarations("NeedsActionRow")
        self.assertIn("{item.actionLabel}", row)
        self.assertIn("<Button", row)

    def test_operations_page_has_four_everyday_cards_and_a_compact_list(self):
        source = (FRONTEND_SRC / "pages" / "operations" / "OperationsPage.jsx").read_text(encoding="utf-8")

        self.assertEqual(source.count("primary: true,"), 4)
        for title in ("Receive Stock", "Create Delivery", "New Client Request", "Add Client Upgrade"):
            with self.subTest(title=title):
                block = source.split(f'title: "{title}"')[0].rsplit("group:", 1)[1]
                self.assertIn('"Daily"', block.split("\n")[0])
                self.assertIn("primary: true", block)
        self.assertIn("More workflows", source)
        self.assertNotIn("OPERATION_GROUPS", source)

    def test_client_request_screens_no_longer_show_handled_by(self):
        files = (
            ("components", "client-requests", "ClientRequestTable.jsx"),
            ("pages", "operations", "client-requests", "clientRequestForm.jsx"),
            ("pages", "operations", "client-requests", "CreateClientRequestPage.jsx"),
            ("pages", "operations", "client-requests", "ClientRequestDetailPage.jsx"),
            ("pages", "operations", "client-requests", "ClientRequestsPage.jsx"),
            ("pages", "orders", "orderDeliveryPanels.jsx"),
            ("pages", "orders", "OrdersBoardPage.jsx"),
            ("pages", "orders", "ordersBoard.js"),
        )
        for parts in files:
            source = (FRONTEND_SRC.joinpath(*parts)).read_text(encoding="utf-8-sig")
            for text in ("Handled By", "Handled by", "handled_by", "handledBy", "clientRequestHandlers"):
                with self.subTest(file=parts[-1], text=text):
                    self.assertNotIn(text, source)
