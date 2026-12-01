from datetime import timedelta

from django.contrib.auth.models import Permission, User
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.core.dashboard import build_dashboard

from ..services import (
    create_issue_record,
    create_receiving_record,
    create_reservation_record,
    release_reservation_record,
    return_issue_record,
)
from ..models import IssueItem, IssueRecord, ProductUnit, ReservationRecord, StockMovement
from .helpers import REACT_APP_SOURCE, StaffStockTestMixin, InventoryApiTestCase


class IssueApiTests(InventoryApiTestCase):
    def test_issue_api_creates_record_and_marks_units_issued(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "add_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/issues/",
            {
                "assigned_to_name_input": "Technician Team",
                "assigned_to_kind_input": "department",
                "reason": "Temporary setup",
                "issue_date": str(timezone.localdate()),
                "notes": "Return after event",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        issue = IssueRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(response.json()["issue_number"][:9], f"ISS-{timezone.localdate().year}-")
        self.assertEqual(issue.status, IssueRecord.STATUS_ACTIVE)
        self.assertEqual(issue.issued_to, "Technician Team")
        self.assertEqual(issue.issued_by, user)
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)
        item = IssueItem.objects.get(issue=issue, product_unit=unit)
        self.assertTrue(item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_ISSUED)
        self.assertEqual(movement.reference, issue.issue_number)
        self.assertEqual(movement.issue_record, issue)
        self.assertEqual(movement.performed_by, user)

    def test_issue_api_rejects_unavailable_units(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "add_issuerecord",
            "change_productunit",
        )
        unavailable_units = [
            ProductUnit.objects.get(serial_number="API-RESERVED"),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-SOLD",
                status=ProductUnit.STATUS_SOLD,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-REPAIR",
                status=ProductUnit.STATUS_REPAIR,
                isactive=True,
            ),
            ProductUnit.objects.create(
                product=self.product,
                serial_number="ISS-ISSUED",
                status=ProductUnit.STATUS_ISSUED,
                isactive=True,
            ),
            ProductUnit.objects.get(serial_number="API-INACTIVE"),
        ]
        self.client.force_login(user)

        for unit in unavailable_units:
            response = self.client.post(
                "/api/stock/issues/",
                {
                    "assigned_to_name_input": "Blocked issue",
                    "assigned_to_kind_input": "department",
                    "reason": "Not available",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(IssueRecord.objects.count(), 0)
        self.assertFalse(StockMovement.objects.filter(movement_type=StockMovement.TYPE_ISSUED).exists())

    def test_issue_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_issuerecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            reason="Temporary setup",
            issued_by=user,
        )
        IssueItem.objects.create(
            issue=issue,
            product=self.product,
            product_unit=unit,
            notes="Cable attached",
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/issues/", {"q": "Technician"})
        detail_response = self.client.get(f"/api/stock/issues/{issue.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["issue_number"], issue.issue_number)
        self.assertEqual(detail_response.json()["issued_to"], "Technician Team")
        self.assertEqual(detail_response.json()["issued_by_name"], user.username)
        self.assertEqual(detail_response.json()["total_units"], 1)
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")

    def test_issue_api_returns_active_issued_units(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            reason="Temporary setup",
            issued_by=user,
        )
        item = IssueItem.objects.create(
            issue=issue,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {
                "return_reason": "Task complete",
                "returned_date": str(timezone.localdate()),
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        issue.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(issue.status, IssueRecord.STATUS_RETURNED)
        self.assertEqual(issue.return_reason, "Task complete")
        self.assertEqual(issue.returned_by, user)
        self.assertIsNotNone(issue.returned_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUE_RETURNED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_ISSUED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reference, issue.issue_number)
        self.assertEqual(movement.issue_record, issue)

    def test_issue_api_blocks_return_when_unit_was_changed(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Try return"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        issue.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(issue.status, IssueRecord.STATUS_ACTIVE)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_ISSUE_RETURNED,
            ).exists()
        )

    def test_issue_api_blocks_return_when_issue_is_not_active(self):
        user = self._user_with_permissions(
            "view_issuerecord",
            "change_issuerecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        issue = IssueRecord.objects.create(
            issued_to="Technician Team",
            status=IssueRecord.STATUS_RETURNED,
        )
        IssueItem.objects.create(issue=issue, product=self.product, product_unit=unit)
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Duplicate return"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)

    def test_issue_api_permissions_are_explicit(self):
        no_view_user = User.objects.create_user(username="issue-no-view", password="test-pass")
        no_view_user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)
        self.assertEqual(self.client.get("/api/stock/issues/").status_code, 403)

        create_user = User.objects.create_user(username="issue-create", password="test-pass")
        create_user.user_permissions.add(Permission.objects.get(codename="view_issuerecord"))
        create_user.user_permissions.add(Permission.objects.get(codename="add_issuerecord"))
        create_user.groups.clear()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(create_user)
        create_response = self.client.post(
            "/api/stock/issues/",
            {
                "assigned_to_name_input": "Missing product-unit permission",
                "assigned_to_kind_input": "department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 403)

        return_user = User.objects.create_user(username="issue-return", password="test-pass")
        return_user.user_permissions.add(Permission.objects.get(codename="view_issuerecord"))
        return_user.user_permissions.add(Permission.objects.get(codename="change_issuerecord"))
        return_user.groups.clear()
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        self.client.force_login(return_user)
        return_response = self.client.post(
            f"/api/stock/issues/{issue.pk}/return/",
            {"return_reason": "Missing product-unit permission"},
            content_type="application/json",
        )
        self.assertEqual(return_response.status_code, 403)

    def test_product_movements_api_includes_issue_movements(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        issue = IssueRecord.objects.create(issued_to="Technician Team")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_ISSUED,
            from_status=ProductUnit.STATUS_AVAILABLE,
            to_status=ProductUnit.STATUS_ISSUED,
            performed_by=user,
            issue_record=issue,
            reference=issue.issue_number,
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()[0]["movement_type"], StockMovement.TYPE_ISSUED)
        self.assertEqual(response.json()[0]["issue"], issue.pk)
        self.assertEqual(response.json()[0]["issue_number"], issue.issue_number)


class AssignFromReservationTests(StaffStockTestMixin, TestCase):
    NOT_STAFF = "Only reservations for an employee can be assigned. Client reservations are delivered."

    def setUp(self):
        super().setUp()
        self.units = [self._unit("AFR-1"), self._unit("AFR-2")]
        self.reservation = create_reservation_record(
            unit_ids=[unit.pk for unit in self.units],
            reserved_for_type=ReservationRecord.TYPE_INTERNAL,
            reserved_for_internal=self.employee,
            reserved_by=self.user,
        )

    def _assign(self, reservation=None, unit_ids=None, **kwargs):
        return create_issue_record(
            unit_ids=unit_ids or [unit.pk for unit in self.units],
            from_reservation=reservation or self.reservation,
            issued_by=self.user,
            **kwargs,
        )

    def _assert_refused(self, message, **kwargs):
        before = StockMovement.objects.count()
        issues = IssueRecord.objects.count()
        with self.assertRaisesMessage(ValidationError, message):
            self._assign(**kwargs)
        self.assertEqual(StockMovement.objects.count(), before)
        self.assertEqual(IssueRecord.objects.count(), issues)

    def test_assigning_a_reservation_releases_then_assigns(self):
        issue = self._assign()

        self.reservation.refresh_from_db()
        self.assertEqual(self.reservation.status, ReservationRecord.STATUS_RELEASED)
        self.assertEqual(self.reservation.release_reason, "Assigned to Rami")
        self.assertFalse(self.reservation.items.filter(isactive=True).exists())
        self.assertEqual(issue.from_reservation, self.reservation)
        self.assertEqual(issue.assigned_to, self.employee)
        for unit in self.units:
            unit.refresh_from_db()
            self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)
            self.assertEqual(self._movements(unit), ["reserved", "reservation_released", "issued"])
            dates = StockMovement.objects.filter(product_unit=unit).exclude(movement_type="reserved")
            self.assertEqual({row.movement_date for row in dates}, {issue.issue_date})

    def test_client_supplier_and_closed_reservations_are_refused(self):
        client_reservation = create_reservation_record(
            unit_ids=[self._unit("AFR-C").pk],
            reserved_for_type=ReservationRecord.TYPE_CLIENT,
            client_name_input="Acme",
        )
        supplier_reservation = create_reservation_record(
            unit_ids=[self._unit("AFR-S").pk],
            reserved_for_type=ReservationRecord.TYPE_SUPPLIER,
            supplier_name_input="Parts Co",
        )
        for reservation in (client_reservation, supplier_reservation):
            self._assert_refused(
                self.NOT_STAFF,
                reservation=reservation,
                unit_ids=[item.product_unit_id for item in reservation.items.all()],
                assigned_to=self.employee,
            )
        release_reservation_record(self.reservation, release_reason="Not needed")
        self._assert_refused("Only active reservations can be assigned.")

    def test_partial_unit_list_is_refused(self):
        self._assert_refused(
            "An assignment from a reservation must include all of that reservation's units.",
            unit_ids=[self.units[0].pk],
        )

    def test_date_before_reservation_is_refused(self):
        self._assert_refused(
            "Assignment date cannot be before the reservation date.",
            issue_date=timezone.localdate() - timedelta(days=1),
        )

    def test_second_assign_is_refused(self):
        self._assign()
        self._assert_refused("Only active reservations can be assigned.")

    def test_failed_assignment_leaves_the_reservation_active(self):
        self._assert_refused(
            "Expected return date cannot be before the assignment date.",
            issue_date=timezone.localdate(),
            expected_return_date=timezone.localdate() - timedelta(days=1),
        )
        self.reservation.refresh_from_db()
        self.assertEqual(self.reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(
            {unit.status for unit in ProductUnit.objects.filter(pk__in=[u.pk for u in self.units])},
            {ProductUnit.STATUS_RESERVED},
        )

    def test_api_needs_assignment_and_reservation_permissions(self):
        needed = ("add_issuerecord", "change_reservationrecord", "change_productunit")
        payload = {
            "from_reservation": self.reservation.pk,
            "unit_ids": [unit.pk for unit in self.units],
        }
        for missing in needed:
            self._login(*[code for code in needed if code != missing])
            response = self.client.post("/api/stock/issues/", payload, content_type="application/json")
            self.assertEqual(response.status_code, 403, missing)
        self.assertFalse(IssueRecord.objects.exists())

        self._login(*needed, "view_issuerecord", "view_reservationrecord")
        response = self.client.post("/api/stock/issues/", payload, content_type="application/json")
        self.assertEqual(response.status_code, 201, response.content)
        issue = response.json()
        self.assertEqual(issue["from_reservation"], self.reservation.pk)
        self.assertEqual(issue["from_reservation_number"], self.reservation.reservation_number)
        detail = self.client.get(f"/api/stock/issues/{issue['id']}/").json()
        self.assertEqual(detail["from_reservation_number"], self.reservation.reservation_number)
        reservation = self.client.get(f"/api/stock/reservations/{self.reservation.pk}/").json()
        self.assertEqual(reservation["assignment"]["issue_number"], issue["issue_number"])
        listed = self.client.get("/api/stock/reservations/").json()
        self.assertEqual(listed[0]["assignment"]["id"], issue["id"])


class AssignedWordingTests(StaffStockTestMixin, TestCase):
    """An assignment with no expected return date reads "Assigned"; a dated one
    stays temporary."""

    def setUp(self):
        super().setUp()
        self.kept = self._unit("AWT-KEPT")
        self.lent = self._unit("AWT-LENT")
        self.assignment = create_issue_record(unit_ids=[self.kept.pk], assigned_to=self.employee)
        self.loan = create_issue_record(
            unit_ids=[self.lent.pk],
            assigned_to=self.employee,
            expected_return_date=timezone.localdate() + timedelta(days=5),
        )
        self.viewer = User.objects.create_superuser(
            username="wording", email="wording@example.com", password="test-pass"
        )
        self.client.force_login(self.viewer)

    def _units(self):
        response = self.client.get("/api/stock/product-units/", {"with_location": "1"})
        return {row["serial_number"]: row for row in response.json()}

    def test_unit_status_label(self):
        rows = self._units()

        self.assertEqual(rows["AWT-KEPT"]["status_label"], "Assigned")
        self.assertEqual(rows["AWT-KEPT"]["status"], "issued")
        self.assertEqual(rows["AWT-KEPT"]["location"]["text"], "With Rami")
        self.assertEqual(rows["AWT-LENT"]["status_label"], "Issued")

    def test_record_item_lines_use_the_same_label(self):
        for issue, label in ((self.assignment, "Assigned"), (self.loan, "Issued")):
            record = self.client.get(f"/api/stock/issues/{issue.pk}/").json()
            self.assertEqual(record["items"][0]["product_unit_status_label"], label)

    def test_a_returned_unit_reads_available_again(self):
        return_issue_record(self.assignment, return_reason="Back")

        self.assertEqual(self._units()["AWT-KEPT"]["status_label"], "Available")

    def test_movement_and_journey_labels(self):
        movements = self.client.get(f"/api/stock/products/{self.product.pk}/movements/").json()
        labels = {row["serial_number"]: row["movement_type_label"] for row in movements}
        self.assertEqual(labels, {"AWT-KEPT": "Assigned", "AWT-LENT": "Issued"})
        journey = self.client.get(f"/api/stock/product-units/{self.kept.pk}/journey/").json()
        self.assertIn(f"Assigned to Rami ({self.assignment.issue_number})", str(journey))

    def test_journey_steps_link_to_their_records(self):
        receiving = create_receiving_record(
            items=[{"product": self.product, "quantity": 1, "serial_numbers": ["AWT-LINK"]}],
            reserve_for_internal=self.employee,
        )
        reservation = receiving.created_reservation
        issue = create_issue_record(
            unit_ids=[item.product_unit_id for item in reservation.items.all()],
            from_reservation=reservation,
        )
        unit = ProductUnit.objects.get(serial_number="AWT-LINK")

        journey = self.client.get(f"/api/stock/product-units/{unit.pk}/journey/").json()

        self.assertEqual(
            [step["href"] for step in journey],
            [
                f"/operations/receiving/{receiving.pk}/",
                f"/operations/reservations/{reservation.pk}/",
                f"/operations/reservations/{reservation.pk}/",
                f"/operations/issues/{issue.pk}/",
            ],
        )

    def test_search_and_recent_activity(self):
        groups = self.client.get("/api/stock/search/", {"q": "AWT-KEPT"}).json()["groups"]
        units = next(group for group in groups if group["key"] == "stock_units")
        self.assertEqual(units["results"][0]["subtitle"], "Zebra scanner - Assigned - Rami")
        groups = self.client.get("/api/stock/search/", {"q": self.assignment.issue_number}).json()["groups"]
        self.assertEqual([group["label"] for group in groups], ["Assignments"])

        activity = self.client.get("/api/stock/recent-activity/").json()["results"]
        rows = {row["reference"]: (row["type"], row["status"]) for row in activity}
        self.assertEqual(rows[self.assignment.issue_number], ("Assignment", "Assigned"))
        self.assertEqual(rows[self.loan.issue_number], ("Assignment", "Temporary"))

    def test_command_center_wording(self):
        self.loan.expected_return_date = timezone.localdate() - timedelta(days=1)
        self.loan.save(update_fields=("expected_return_date",))

        dashboard = build_dashboard(self.viewer)

        operations = next(s for s in dashboard["sections"] if s["key"] == "operations")
        stat = next(s for s in operations["stats"] if s["key"] == "active_assignments")
        # Only the dated assignment is counted; the kept one is not pending work.
        self.assertEqual((stat["label"], stat["value"]), ("Temporary assignments", 1))
        self.assertEqual(stat["href"], "/operations/pending/")
        overdue = next(r for r in dashboard["attention"] if r["key"] == "overdue_assignments")
        self.assertEqual(overdue["label"], "temporary assignment is overdue")

    def test_a_permanent_assignment_is_not_pending_work(self):
        return_issue_record(self.loan, return_reason="Back")

        dashboard = build_dashboard(self.viewer)
        operations = next(s for s in dashboard["sections"] if s["key"] == "operations")
        stat = next(s for s in operations["stats"] if s["key"] == "active_assignments")
        kpi = next(
            item
            for item in self.client.get("/").context["initial_data"]["kpis"]
            if item["label"] == "Pending Actions"
        )

        self.assertEqual(stat["value"], 0)
        self.assertNotIn("overdue_assignments", [row["key"] for row in dashboard["attention"]])
        self.assertEqual((kpi["value"], kpi["detail"]), ("0", "Nothing awaiting action"))
        # It still shows as Assigned on the unit lists and the product page.
        self.assertEqual(self._units()["AWT-KEPT"]["status_label"], "Assigned")

    def test_pending_page_and_assignment_card_count_only_dated_assignments(self):
        source = REACT_APP_SOURCE.read_text(encoding="utf-8")
        pending = source[source.index("function PendingActionsPage"):source.index("function ReservationRecordsTable")]
        listing = source[source.index("function IssueRecordsPage"):source.index("function IssueRecordsTable")]

        self.assertIn('["issues", data.api.issues, "assignment records", isTemporaryAssignment]', pending)
        self.assertIn("records.filter(isTemporaryAssignment).length", listing)

    def test_unit_list_queries_do_not_grow_with_assigned_units(self):
        with CaptureQueriesContext(connection) as before:
            self.client.get("/api/stock/product-units/")
        units = [self._unit(f"AWT-X{number}") for number in range(4)]
        create_issue_record(unit_ids=[unit.pk for unit in units], assigned_to=self.employee)
        with CaptureQueriesContext(connection) as after:
            self.client.get("/api/stock/product-units/")
        self.assertEqual(len(after), len(before))
