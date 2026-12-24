"""Office reports: stock on hand, movements by type, deliveries by client."""

from datetime import date

from django.contrib.auth.models import User

from ..models import ProductUnit, StockMovement
from .helpers import InventoryApiTestCase

ALL_VIEWS = ("view_productunit", "view_stockmovement", "view_deliveryrecord")


class ReportApiTests(InventoryApiTestCase):
    def _limited_user(self, username, *codenames):
        # New users join the Viewer group on creation; drop it to test one permission.
        user = self._user_with_permissions(*codenames, username=username)
        user.groups.clear()
        return User.objects.get(pk=user.pk)

    def _get(self, kind, user=None, **params):
        if user is None:
            user = getattr(self, "_all_views", None) or self._limited_user("all-views", *ALL_VIEWS)
            self._all_views = user
        self.client.force_login(user)
        return self.client.get(f"/api/stock/reports/{kind}/", params)

    def test_stock_on_hand_counts_active_held_units_by_status(self):
        # Fixture: 1 available + 1 reserved active unit, 1 inactive. A sold one is not on hand.
        self._sold_unit_with_delivery("API-AVAILABLE")
        ProductUnit.objects.create(product=self.product, serial_number="X1", status=ProductUnit.STATUS_REPAIR)
        row = self._get("stock").json()["rows"][0]
        self.assertEqual(row["product"], "Canon laser printer")
        self.assertEqual(row["brand"], "Canon")
        self.assertEqual(
            (row["available"], row["reserved"], row["issued"], row["repair"], row["total"]),
            (0, 1, 0, 1, 2),
        )
        self.assertNotIn("cost", row)

    def test_movements_are_counted_by_type_inside_the_range(self):
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        for day, kind in ((2, "received"), (3, "received"), (4, "reserved"), (20, "received")):
            StockMovement.objects.create(
                product_unit=unit, product=self.product, movement_type=kind,
                movement_date=date(2026, 12, day),
            )
        body = self._get("movements", **{"from": "2026-12-01", "to": "2026-12-10"}).json()
        self.assertEqual(
            [(r["type"], r["label"], r["movements"]) for r in body["rows"]],
            [("received", "Received", 2), ("reserved", "Reserved", 1)],
        )

    def test_deliveries_are_grouped_by_client_with_unit_counts(self):
        self._sold_unit_with_delivery("API-AVAILABLE", customer_name="Acme")
        body = self._get("deliveries", **{"from": "2000-01-01", "to": "2999-12-31"}).json()
        self.assertEqual(
            [(r["client_name"], r["deliveries"], r["units"]) for r in body["rows"]],
            [("Acme", 1, 1)],
        )

    def test_each_report_needs_its_own_permission(self):
        only_stock = self._limited_user("stock-only", "view_productunit")
        self.assertEqual(self._get("stock", only_stock).status_code, 200)
        self.assertEqual(self._get("movements", only_stock).status_code, 403)
        self.assertEqual(self._get("deliveries", only_stock).status_code, 403)

    def test_bad_dates_and_unknown_reports_are_refused(self):
        self.assertEqual(self._get("movements", **{"from": "12/01/2026"}).status_code, 400)
        self.assertEqual(self._get("movements", **{"from": "2026-12-09", "to": "2026-12-01"}).status_code, 400)
        self.assertEqual(self._get("nope").status_code, 404)
