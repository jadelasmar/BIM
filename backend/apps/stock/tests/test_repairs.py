from django.contrib.auth.models import Permission, User
from django.utils import timezone

from ..models import (
    DeliveryRecord,
    ProductUnit,
    RepairItem,
    RepairRecord,
    ReservationRecord,
    StockMovement,
    Supplier,
)
from .helpers import InventoryApiTestCase


class RepairApiTests(InventoryApiTestCase):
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
