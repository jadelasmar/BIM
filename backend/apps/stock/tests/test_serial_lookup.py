"""Serial lookup: find a unit by any part of its serial and read its whole life,
including units delivered long ago, sold and removed ones. Read-only."""

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from ..models import ProductUnit, RemovalRecord, StockMovement
from ..services import create_removal_record
from .helpers import ClientRequestTestCase, StaffStockTestMixin

LOOKUP_URL = "/api/stock/serial-lookup/"


class SerialLookupSearchTests(StaffStockTestMixin, TestCase):
    def setUp(self):
        super().setUp()
        self._unit("AB-100")
        self._unit("XAB-100-Z", status=ProductUnit.STATUS_SOLD)
        self._unit("AB-1001")
        removed = self._unit("AB-100-OLD")
        create_removal_record(unit_ids=[removed.pk], reason=RemovalRecord.REASON_OTHER)
        off = self._unit("AB-100-OFF")
        ProductUnit.objects.filter(pk=off.pk).update(isactive=False, status=ProductUnit.STATUS_INACTIVE)
        self._unit("ZZ-999")

    def test_needs_the_stock_unit_view_permission(self):
        self._login("view_product")
        self.assertEqual(self.client.get(LOOKUP_URL, {"q": "AB-100"}).status_code, 403)

    def test_partial_serial_finds_every_unit_exact_match_first(self):
        self._login("view_productunit")
        payload = self.client.get(LOOKUP_URL, {"q": "ab-100"}).json()

        serials = [row["serial_number"] for row in payload["results"]]
        self.assertEqual(serials[0], "AB-100")
        # Sold, removed and deactivated units are found too.
        self.assertEqual(
            set(serials), {"AB-100", "XAB-100-Z", "AB-1001", "AB-100-OLD", "AB-100-OFF"}
        )
        self.assertEqual(payload["count"], 5)
        removed = next(row for row in payload["results"] if row["serial_number"] == "AB-100-OLD")
        self.assertEqual(removed["status"], "removed")
        self.assertTrue(removed["location"]["text"].startswith("Removed (RMV-"))
        self.assertEqual(removed["product"]["name"], "Zebra scanner")

    def test_results_never_carry_prices(self):
        self._login("view_productunit")
        text = self.client.get(LOOKUP_URL, {"q": "AB"}).content.decode()

        for word in ("cost", "price"):
            self.assertNotIn(word, text)

    def test_short_query_returns_nothing(self):
        self._login("view_productunit")
        self.assertEqual(self.client.get(LOOKUP_URL, {"q": "A"}).json(), {"count": 0, "results": []})

    def test_results_are_limited_without_a_query_per_unit(self):
        self._login("view_productunit")
        with CaptureQueriesContext(connection) as few:
            self.client.get(LOOKUP_URL, {"q": "AB-100"})
        for number in range(40):
            self._unit(f"AB-100-BULK-{number:02d}", status=ProductUnit.STATUS_SOLD)
        with CaptureQueriesContext(connection) as many:
            payload = self.client.get(LOOKUP_URL, {"q": "AB-100"}).json()

        self.assertEqual(len(payload["results"]), 25)
        self.assertEqual(payload["count"], 45)
        self.assertEqual(len(many), len(few))

    def test_is_read_only(self):
        self._login("view_productunit", "change_productunit", "view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="AB-100")
        before = StockMovement.objects.count()

        self.assertEqual(self.client.post(LOOKUP_URL, {"q": "AB"}).status_code, 405)
        self.assertEqual(self.client.post(f"{LOOKUP_URL}{unit.pk}/", {}).status_code, 405)
        self.client.get(f"{LOOKUP_URL}{unit.pk}/")
        self.assertEqual(StockMovement.objects.count(), before)


class SerialHistoryTests(ClientRequestTestCase):
    """The whole life of one unit: the client request it was ordered for, then
    every movement, each with its record number, link, date and who."""

    def setUp(self):
        super().setUp()
        self.user.first_name = "Nadia"
        self.user.save(update_fields=("first_name",))
        self.request = self._order(self._request())
        self._receive((self._line(self.request), ["HIST-1"]))
        self.unit = self._unit_by_serial("HIST-1")
        reservation = self.unit.reservation_items.get().reservation
        self.delivery = self._deliver(reservation)

    def _history(self, *codenames):
        self._login(*codenames)
        return self.client.get(f"{LOOKUP_URL}{self.unit.pk}/")

    def test_needs_the_movement_view_permission(self):
        self.assertEqual(self._history("view_productunit").status_code, 403)

    def test_history_runs_from_the_request_to_the_delivery(self):
        payload = self._history("view_productunit", "view_stockmovement", "view_clientrequest").json()

        self.assertEqual(payload["unit"]["serial_number"], "HIST-1")
        self.assertEqual(payload["unit"]["status"], "sold")
        self.assertIn("Acme", payload["unit"]["location"]["text"])
        kinds = [step["kind"] for step in payload["steps"]]
        self.assertEqual(kinds, ["requested", "ordered", "received", "reserved", "delivered"])
        requested = payload["steps"][0]
        self.assertEqual(requested["reference"], self.request.request_number)
        self.assertEqual(requested["href"], f"/operations/client-requests/{self.request.pk}/")
        self.assertIn("Acme", requested["label"])
        self.assertIn("PO-1", payload["steps"][1]["label"])
        delivered = payload["steps"][-1]
        self.assertEqual(delivered["reference"], self.delivery.delivery_number)
        self.assertEqual(delivered["href"], f"/operations/deliveries/{self.delivery.pk}/")
        self.assertEqual(delivered["by"], "Nadia")
        self.assertNotIn("price", str(payload))
        self.assertNotIn("cost", str(payload))

    def test_request_steps_need_the_request_permission(self):
        payload = self._history("view_productunit", "view_stockmovement").json()

        self.assertEqual([step["kind"] for step in payload["steps"]], ["received", "reserved", "delivered"])


class SerialLookupPageTests(StaffStockTestMixin, TestCase):
    def test_page_renders_the_shell_with_its_nav_item_api_and_flags(self):
        self._login("view_productunit", "view_stockmovement")

        response = self.client.get("/serial-lookup/")

        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "bim/react_app.html")
        data = response.context["initial_data"]
        item = next(entry for entry in data["navigation"]["primary"] if entry["name"] == "Serial Lookup")
        self.assertEqual((item["href"], item["active"], item["enabled"]), ("/serial-lookup/", True, True))
        self.assertEqual(data["api"]["serialLookup"], "/api/stock/serial-lookup/")
        self.assertEqual(data["routes"]["serialLookup"], "/serial-lookup/")
        self.assertTrue(data["permissions"]["canViewStockUnits"])

    def test_nav_item_is_disabled_without_stock_unit_access(self):
        self._login("view_product")

        data = self.client.get("/").context["initial_data"]
        item = next(entry for entry in data["navigation"]["primary"] if entry["name"] == "Serial Lookup")
        self.assertEqual((item["href"], item["enabled"]), (None, False))
        self.assertFalse(data["permissions"]["canViewStockUnits"])
