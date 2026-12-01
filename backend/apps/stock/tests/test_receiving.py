from datetime import timedelta

from django.contrib import admin
from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from ..services import create_receiving_record
from ..models import (
    Brand,
    Category,
    InternalParty,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    ReceivingItem,
    ReceivingRecord,
    ReservationRecord,
    StockMovement,
    Supplier,
)
from .helpers import StaffStockTestMixin, InventoryApiTestCase


class ReceivingApiTests(InventoryApiTestCase):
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
        from ..models import ReceivingRecord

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


class ReceivingAdminTests(SimpleTestCase):
    def test_receiving_admin_has_staff_friendly_configuration(self):
        from ..admin import ReceivingRecordAdmin
        from ..models import ReceivingRecord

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
        from ..models import ReceivingRecord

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
        from ..models import ReceivingItem, ReceivingRecord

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
        from ..models import ReceivingRecord
        from ..services import create_receiving_record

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
        from ..services import create_receiving_record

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
        from ..services import create_receiving_record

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
        from ..services import create_receiving_record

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
