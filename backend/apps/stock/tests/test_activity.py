"""The activity log: movements and edits in one feed, each behind its own permission."""

from django.contrib.auth.models import User

from ..models import ProductUnit, RecordChange, StockMovement
from .helpers import InventoryApiTestCase


class ActivityLogApiTests(InventoryApiTestCase):
    def setUp(self):
        super().setUp()
        self.unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.mover = User.objects.create_user(username="mover", first_name="Rami", password="x")
        StockMovement.objects.create(
            product_unit=self.unit, product=self.product, movement_type="reserved",
            from_status="available", to_status="reserved", performed_by=self.mover,
        )
        RecordChange.objects.create(
            record_type="delivery", record_id=7, record_number="DLV-2026-0007",
            field_label="Invoice number", old_value="A1", new_value="B2", changed_by=self.mover,
        )
        RecordChange.objects.create(
            record_type="product_unit", record_id=self.unit.pk, record_number="API-AVAILABLE",
            field_label="Cost", old_value="50.00", new_value="60.00", changed_by=self.mover,
        )

    def _limited(self, username, *codenames):
        user = self._user_with_permissions(*codenames, username=username)
        user.groups.clear()
        self.client.force_login(User.objects.get(pk=user.pk))

    def _get(self, **params):
        return self.client.get("/api/stock/activity/", params)

    def test_feed_merges_movements_and_edits_and_never_shows_costs(self):
        self._limited("all", "view_stockmovement", "view_deliveryrecord", "view_productunit")
        body = self._get().json()
        self.assertEqual(sorted(r["what"] for r in body["rows"]), ["Delivery edited", "Reserved", "Stock unit edited"])
        details = " ".join(r["detail"] for r in body["rows"])
        self.assertIn("Invoice number: A1 to B2", details)
        self.assertIn("Cost changed", details)
        self.assertNotIn("60.00", details)
        self.assertEqual(body["people"], [{"id": self.mover.pk, "name": "Rami"}])

    def test_each_source_is_limited_to_what_the_user_may_view(self):
        self._limited("movements-only", "view_stockmovement")
        self.assertEqual([r["kind"] for r in self._get().json()["rows"]], ["movement"])
        self._limited("deliveries-only", "view_deliveryrecord")
        self.assertEqual([r["what"] for r in self._get().json()["rows"]], ["Delivery edited"])
        self._limited("nothing", "view_client")
        self.assertEqual([r["kind"] for r in self._get().json()["rows"]], [])
        self._limited("blind")
        self.assertEqual(self._get().status_code, 403)

    def test_filters_and_paging(self):
        self._limited("all2", "view_stockmovement", "view_deliveryrecord")
        self.assertEqual([r["kind"] for r in self._get(kind="edit").json()["rows"]], ["edit"])
        self.assertEqual(len(self._get(q="DLV-2026").json()["rows"]), 1)
        self.assertEqual(len(self._get(user=self.mover.pk + 99).json()["rows"]), 0)
        page = self._get(limit=1).json()
        self.assertEqual((len(page["rows"]), page["has_more"]), (1, True))
        self.assertFalse(self._get(limit=1, offset=1).json()["has_more"])
        self.assertEqual(self._get(kind="nope").status_code, 400)
        self.assertEqual(self._get(user="abc").status_code, 400)
