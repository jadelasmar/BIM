from datetime import timedelta

from django.contrib.auth.models import Permission, User
from django.test import TestCase
from django.utils import timezone

from apps.core.dashboard import build_dashboard

from ..models import (
    Brand,
    Category,
    ClientRequest,
    ClientReturnRecord,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    ReceivingRecord,
    RepairRecord,
    ClientUpgradeRecord,
    ReservationRecord,
    Supplier,
)
from .helpers import ClientRequestTestCase, react_declarations


class CommandCenterTests(TestCase):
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
        from datetime import datetime, time, timedelta
        from ..models import RemovalRecord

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
            # Just after local midnight: the UTC date is the day before, and the
            # feed must still date it by the local day.
            reserved_at=timezone.make_aware(datetime.combine(today - timedelta(days=4), time(0, 30))),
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
        from ..models import RemovalRecord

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

        from ..models import RemovalRecord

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
        from ..models import RemovalRecord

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
        from ..services import create_receiving_record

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
        Product.objects.create(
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

        self.assertEqual(
            build_dashboard(self._user()),
            {"attention": [], "sections": [], "actions": [], "actionsTotal": 0, "actionsCover": []},
        )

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
        command_center_source = react_declarations("CommandCenter")

        self.assertIn("<NeedsAttention", command_center_source)
        self.assertIn("<ModuleSummaryCards", command_center_source)
        self.assertNotIn("<StockStatusChart", command_center_source)
        self.assertNotIn("<Overview", command_center_source)


class NeedsActionTests(ClientRequestTestCase):
    """The Command Center's "Needs action" list: one row per record waiting on
    the team, with one action each, built from real records and permissions."""

    def _dashboard(self, *codenames):
        self._login(*codenames)
        return build_dashboard(User.objects.get(username="limited-staff"))

    def _actions(self, *codenames):
        return {row["key"]: row for row in self._dashboard(*codenames)["actions"]}

    def _received_request(self, serial="NA-1"):
        request = self._request()
        day = request.request_date
        self._advance(request, "waiting_po", po_sent_date=day)
        self._advance(request, "po_approved", po_approved_date=day, po_number="PO-1")
        self._advance(request, "ordered", order_date=day, supplier=self.supplier, expected_date=day)
        self._receive((self._line(request), [serial]))
        request.refresh_from_db()
        return request

    def test_received_request_waits_to_be_sent_to_accounting(self):
        request = self._received_request()

        rows = self._actions("view_clientrequest", "change_clientrequest")
        row = rows[f"client_request_to_accounting_{request.pk}"]

        self.assertEqual(row["title"], request.request_number)
        self.assertEqual(row["subtitle"], "Acme")
        self.assertEqual(row["actionLabel"], "Send to accounting")
        self.assertEqual(row["href"], f"/orders/?q={request.request_number}&col=to_accounting")
        self.assertEqual(row["days"], 0)

    def test_missing_po_number_and_ready_to_deliver(self):
        # Filled from stock before any PO: received, and accounting has no PO.
        no_po = self._request()
        self._reserve(no_po, [self._unit("NA-2")])
        invoiced = self._received_request(serial="NA-3")
        self._advance(invoiced, "sent_to_accounting", accounting_sent_date=self.today)
        self._advance(invoiced, "invoiced", invoice_number="INV-9", invoice_date=self.today)

        rows = self._actions("view_clientrequest", "change_clientrequest")

        self.assertEqual(rows[f"client_request_missing_po_{no_po.pk}"]["actionLabel"], "Add PO number")
        self.assertEqual(
            rows[f"client_request_missing_po_{no_po.pk}"]["href"], f"/operations/client-requests/{no_po.pk}/"
        )
        deliver = rows[f"client_request_to_deliver_{invoiced.pk}"]
        self.assertEqual(deliver["actionLabel"], "Deliver")
        self.assertEqual(deliver["href"], f"/orders/?q={invoiced.request_number}&col=to_deliver")

    def test_viewers_get_open_instead_of_the_action(self):
        request = self._received_request()

        row = self._actions("view_clientrequest")[f"client_request_to_accounting_{request.pk}"]

        self.assertEqual(row["actionLabel"], "Open")

    def test_recent_unsigned_delivery_waits_for_its_signature(self):
        request = self._received_request()
        reservation = self._unit_by_serial("NA-1").reservation_items.get().reservation
        delivery = self._deliver(reservation)
        old = DeliveryRecord.objects.create(customer_name="Old Co", delivery_date=self.today - timedelta(days=30))

        rows = self._actions("view_deliveryrecord", "add_recordsignature")

        row = rows[f"delivery_unsigned_{delivery.pk}"]
        self.assertEqual(row["actionLabel"], "Collect signature")
        self.assertEqual(row["href"], f"/operations/deliveries/{delivery.pk}/")
        self.assertNotIn(f"delivery_unsigned_{old.pk}", rows)
        # Requests need their own permission.
        self.assertNotIn(f"client_request_to_deliver_{request.pk}", rows)

    def test_overdue_upgrade_comes_first(self):
        upgrade = ClientUpgradeRecord.objects.create(
            client=self.acme, client_name="Acme", upgrade_date=self.today - timedelta(days=3)
        )
        self._received_request()

        actions = self._dashboard("view_clientupgraderecord", "view_clientrequest")["actions"]

        self.assertEqual(actions[0]["key"], f"client_upgrade_overdue_{upgrade.pk}")
        self.assertEqual(actions[0]["tone"], "danger")
        self.assertEqual(actions[0]["days"], 3)
        self.assertEqual(actions[0]["href"], f"/operations/upgrades/{upgrade.pk}/")

    def test_each_record_counts_once_in_needs_action(self):
        # Filled from stock before any PO: received (to send to accounting) and
        # without a PO number, one record that fits two kinds.
        no_po = self._request()
        self._reserve(no_po, [self._unit("NA-5")])
        no_po.refresh_from_db()
        self.assertEqual((no_po.status, no_po.po_number), (ClientRequest.STATUS_RECEIVED, ""))
        upgrade = ClientUpgradeRecord.objects.create(
            client=self.acme, client_name="Acme", upgrade_date=self.today - timedelta(days=3)
        )

        dashboard = self._dashboard("view_clientrequest", "change_clientrequest", "view_clientupgraderecord")

        request_rows = [row["key"] for row in dashboard["actions"] if row["key"].endswith(f"_{no_po.pk}") and row["module"] == "client_requests"]
        self.assertEqual(request_rows, [f"client_request_missing_po_{no_po.pk}"])
        self.assertIn(f"client_upgrade_overdue_{upgrade.pk}", [row["key"] for row in dashboard["actions"]])
        # The overdue upgrade already has its own action row: its attention row
        # is listed as covered, so the Command Center does not count it again.
        self.assertIn("overdue_client_upgrades", [row["key"] for row in dashboard["attention"]])
        self.assertEqual(dashboard["actionsCover"], ["overdue_client_upgrades"])
        uncovered = [row for row in dashboard["attention"] if row["key"] not in dashboard["actionsCover"]]
        self.assertEqual(dashboard["actionsTotal"] + len(uncovered), 2)

    def test_the_list_is_capped_with_the_total_kept(self):
        for number in range(12):
            ClientUpgradeRecord.objects.create(
                client_name=f"Late {number}", upgrade_date=self.today - timedelta(days=number + 1)
            )

        dashboard = self._dashboard("view_clientupgraderecord")

        self.assertEqual(len(dashboard["actions"]), 8)
        self.assertEqual(dashboard["actionsTotal"], 12)
        # Oldest first within a tone.
        self.assertEqual(dashboard["actions"][0]["days"], 12)
