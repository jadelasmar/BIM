from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone

from ..models import (
    Brand,
    Category,
    Client,
    DeliveryItem,
    DeliveryRecord,
    Product,
    ProductModel,
    ProductUnit,
    ReservationRecord,
    StockMovement,
    Supplier,
)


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
