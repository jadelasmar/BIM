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


class OperationalReportTests(InventoryApiTestCase):
    def setUp(self):
        super().setUp()
        self.user = self._user_with_permissions(
            "view_productunit", "view_repairrecord", "view_deliveryrecord", "view_client"
        )
        self.client.force_login(self.user)

    def _get(self, kind, **params):
        return self.client.get(f"/api/stock/reports/{kind}/", params)

    def test_low_stock_lists_out_and_low_but_not_healthy_or_unset_products(self):
        # Fixture: 1 available unit. Alert level 2 makes it low; 0 makes it quiet.
        row = self._get("low-stock").json()["rows"][0]
        self.assertEqual((row["name"], row["available"], row["alert_level"], row["state"]), ("Canon laser printer", 1, 2, "Low"))
        self.product.reorder_stock_level = 0
        self.product.save()
        self.assertEqual(self._get("low-stock").json()["rows"], [])

    def test_held_out_lists_active_issues_and_reservations_with_days(self):
        from datetime import timedelta

        from django.utils import timezone

        from ..models import IssueItem, IssueRecord, ReservationItem, ReservationRecord

        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(issued_to="John", issue_date=timezone.localdate() - timedelta(days=12))
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        IssueRecord.objects.create(issued_to="Old", issue_date=timezone.localdate(), status=IssueRecord.STATUS_RETURNED)
        reservation = ReservationRecord.objects.create(reserved_for="Acme")
        ReservationItem.objects.create(reservation=reservation, product=self.product, product_unit=unit)

        rows = self._get("held-out").json()["rows"]
        self.assertEqual([(r["kind"], r["holder"], r["days"], r["units"]) for r in rows], [("Issue", "John", 12, 1), ("Reservation", "Acme", 0, 1)])
        self.assertTrue(rows[0]["href"].startswith("/operations/issues/"))

    def test_open_repairs_skip_resolved_ones(self):
        from ..models import RepairItem, RepairRecord

        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        record = RepairRecord.objects.create(repair_reason="Screen", vendor=self.supplier)
        RepairItem.objects.create(repair=record, product=self.product, product_unit=unit)
        RepairRecord.objects.create(repair_reason="Done", status=RepairRecord.STATUS_RESOLVED)
        rows = self._get("repairs").json()["rows"]
        self.assertEqual([(r["vendor"], r["reason"], r["units"]) for r in rows], [("Gulf Networks LLC", "Screen", 1)])

    def test_client_history_lists_the_clients_delivered_units_only(self):
        from ..models import Client

        self._sold_unit_with_delivery("API-AVAILABLE", customer_name="Acme")
        acme = Client.objects.get(name="Acme")
        body = self._get("client-history", client=acme.pk).json()
        self.assertEqual(body["client_name"], "Acme")
        self.assertEqual([(r["serial"], r["now"]) for r in body["rows"]], [("API-AVAILABLE", "Sold")])
        self.assertEqual(self._get("client-history").status_code, 400)
        self.assertEqual(self._get("client-history", client=999999).status_code, 404)

    def test_held_out_shows_only_the_record_types_the_user_may_view(self):
        from django.contrib.auth.models import User

        from ..models import IssueItem, IssueRecord, ReservationItem, ReservationRecord

        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(issued_to="John")
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        reservation = ReservationRecord.objects.create(reserved_for="Acme")
        ReservationItem.objects.create(reservation=reservation, product=self.product, product_unit=unit)

        def kinds_for(*codenames):
            user = self._user_with_permissions(*codenames, username="u-" + "-".join(codenames) or "none")
            user.groups.clear()
            self.client.force_login(User.objects.get(pk=user.pk))
            response = self._get("held-out")
            return response.status_code, [r["kind"] for r in response.json().get("rows", [])]

        self.assertEqual(kinds_for("view_productunit"), (403, []))
        self.assertEqual(kinds_for("view_issuerecord"), (200, ["Issue"]))
        self.assertEqual(kinds_for("view_reservationrecord"), (200, ["Reservation"]))


class OrdersAndReceivingReportTests(InventoryApiTestCase):
    def setUp(self):
        super().setUp()
        self.client.force_login(
            self._user_with_permissions("view_clientrequest", "view_receivingrecord", username="orders-user")
        )

    def _get(self, kind, **params):
        return self.client.get(f"/api/stock/reports/{kind}/", params)

    def test_orders_pipeline_lists_open_requests_by_stage_and_flags_overdue(self):
        from datetime import timedelta

        from django.utils import timezone

        from ..models import Client, ClientRequest, ClientRequestLine

        today = timezone.localdate()
        acme = Client.objects.create(name="Acme")
        ordered = ClientRequest.objects.create(
            client=acme, status=ClientRequest.STATUS_ORDERED, supplier=self.supplier,
            order_date=today - timedelta(days=10), expected_date=today - timedelta(days=2),
        )
        ClientRequestLine.objects.create(request=ordered, product=self.product, quantity=3)
        ClientRequest.objects.create(client=acme, status=ClientRequest.STATUS_REQUESTED, request_date=today)
        ClientRequest.objects.create(client=acme, status=ClientRequest.STATUS_DELIVERED)
        ClientRequest.objects.create(client=acme, status=ClientRequest.STATUS_CANCELLED)

        rows = self._get("orders").json()["rows"]
        self.assertEqual(
            [(r["stage"], r["products"], r["days_in_stage"], r["overdue"]) for r in rows],
            [("Requested", 0, 0, False), ("Ordered", 3, 10, True)],
        )

    def test_receiving_by_supplier_counts_recorded_receivings_and_units(self):
        from datetime import date

        from ..models import ReceivingItem, ReceivingRecord

        record = ReceivingRecord.objects.create(supplier=self.supplier, received_date=date(2026, 12, 5))
        ReceivingItem.objects.create(receiving=record, product=self.product, quantity=4)
        ReceivingRecord.objects.create(
            supplier=self.supplier, received_date=date(2026, 12, 6), status=ReceivingRecord.STATUS_CANCELLED
        )
        ReceivingRecord.objects.create(supplier=self.supplier, received_date=date(2026, 11, 1))
        rows = self._get("receiving", **{"from": "2026-12-01", "to": "2026-12-31"}).json()["rows"]
        self.assertEqual([(r["supplier_name"], r["receivings"], r["units"]) for r in rows], [("Gulf Networks LLC", 1, 4)])
