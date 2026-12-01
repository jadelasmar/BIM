from django.contrib.auth.models import User
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone

from ..models import (
    Brand,
    Category,
    Product,
    ProductModel,
    ProductUnit,
    RemovalItem,
    RemovalRecord,
    StockMovement,
)
from .helpers import InventoryApiTestCase


class RemovalApiTests(InventoryApiTestCase):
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
        from ..models import RemovalRecord, StockMovement
        from ..services import create_removal_record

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
        from ..models import RemovalRecord
        from ..services import create_removal_record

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
        from ..models import RemovalRecord
        from ..services import create_removal_record

        unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RMV-ALREADY",
            status=ProductUnit.STATUS_REMOVED,
        )

        with self.assertRaises(ValidationError):
            create_removal_record(unit_ids=[unit.pk], reason=RemovalRecord.REASON_OTHER)
