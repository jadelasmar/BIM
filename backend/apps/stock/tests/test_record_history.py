from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from ..models import (
    Brand,
    Category,
    Client,
    ClientReturnRecord,
    DeliveryRecord,
    IssueRecord,
    Product,
    ProductModel,
    ProductUnit,
    ReceivingRecord,
    RepairRecord,
    ClientUpgradeRecord,
    Updater,
    RecordChange,
    ReservationRecord,
    Supplier,
)
from .helpers import InventoryApiTestCase


class RecordHistoryApiTests(InventoryApiTestCase):
    def test_edits_are_logged_in_record_history_with_old_and_new_values(self):
        user = self._user_with_permissions(
            "change_deliveryrecord",
            "view_deliveryrecord",
        )
        client_obj = Client.objects.create(name="History Client")
        delivery = DeliveryRecord.objects.create(
            client=client_obj,
            customer_name=client_obj.name,
            invoice_number="75638/244",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224", "notes": "New note"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)

        changes = {change.field_label: change for change in RecordChange.objects.all()}
        self.assertEqual(set(changes), {"Invoice number", "Notes"})
        invoice = changes["Invoice number"]
        self.assertEqual((invoice.old_value, invoice.new_value), ("75638/244", "75638/224"))
        self.assertEqual(invoice.changed_by, user)
        self.assertEqual(invoice.record_type, "delivery")
        self.assertEqual(invoice.record_id, delivery.pk)
        self.assertEqual(invoice.record_number, delivery.delivery_number)

        # Saving again with the same values changes nothing, so logs nothing.
        again = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224"},
            content_type="application/json",
        )
        self.assertEqual(again.status_code, 200)
        self.assertEqual(RecordChange.objects.count(), 2)

        history = self.client.get(
            "/api/stock/record-history/", {"type": "delivery", "id": delivery.pk}
        )
        self.assertEqual(history.status_code, 200)
        rows = history.json()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["changed_by_name"], user.get_username())
        self.assertEqual(
            {(row["field_label"], row["old_value"], row["new_value"]) for row in rows},
            {
                ("Invoice number", "75638/244", "75638/224"),
                ("Notes", "", "New note"),
            },
        )

        # History is per record, and the type is validated.
        other = self.client.get("/api/stock/record-history/", {"type": "delivery", "id": delivery.pk + 99})
        self.assertEqual(other.json(), [])
        self.assertEqual(
            self.client.get("/api/stock/record-history/", {"type": "nonsense", "id": 1}).status_code, 400
        )

    def test_every_record_type_logs_its_edits(self):
        user = self._user_with_permissions(
            "change_receivingrecord",
            "change_reservationrecord",
            "change_issuerecord",
            "change_repairrecord",
            "change_clientreturnrecord",
            "change_clientupgraderecord",
        )
        today = timezone.localdate()
        u740, u741 = Updater.objects.create(number="740"), Updater.objects.create(number="741")
        cases = [
            (
                "receiving",
                "/api/stock/receiving-records/",
                ReceivingRecord.objects.create(po_number="PO-1"),
                {"po_number": "PO-2"},
                ("Purchase Order #", "PO-1", "PO-2"),
            ),
            (
                "reservation",
                "/api/stock/reservations/",
                ReservationRecord.objects.create(reserved_for="Front Desk", reason="old reason"),
                {"reason": "new reason"},
                ("Reason", "old reason", "new reason"),
            ),
            (
                "issue",
                "/api/stock/issues/",
                IssueRecord.objects.create(issued_to="Field Tech", reason="old"),
                {"reason": "new"},
                ("Reason", "old", "new"),
            ),
            (
                "repair",
                "/api/stock/repairs/",
                RepairRecord.objects.create(repair_reason="Screen crack"),
                {"repair_reason": "Cracked glass"},
                ("Reason", "Screen crack", "Cracked glass"),
            ),
            (
                "client_return",
                "/api/stock/client-returns/",
                ClientReturnRecord.objects.create(
                    customer_name="Acme Co",
                    resolution=ClientReturnRecord.RESOLUTION_AVAILABLE,
                    reason="old",
                ),
                {"reason": "new"},
                ("Reason", "old", "new"),
            ),
            (
                "client_upgrade",
                "/api/stock/client-upgrades/",
                ClientUpgradeRecord.objects.create(client_name="Upgrade Co", updater=u740),
                {"updater": u741.pk},
                ("Updater", "740", "741"),
            ),
        ]
        self.client.force_login(user)

        for record_type, base_url, record, payload, expected in cases:
            response = self.client.patch(
                f"{base_url}{record.pk}/", payload, content_type="application/json"
            )
            self.assertEqual(response.status_code, 200, (record_type, response.content))
            change = RecordChange.objects.get(record_type=record_type, record_id=record.pk)
            self.assertEqual(
                (change.field_label, change.old_value, change.new_value), expected, record_type
            )
            self.assertEqual(change.changed_by, user, record_type)


class HeaderEditAtomicityTests(TestCase):
    """Header edits and their RecordChange rows are one transaction: if logging the
    change fails, the header edit is rolled back too."""

    def setUp(self):
        category = Category.objects.create(name="Laptops")
        brand = Brand.objects.create(brandname="Dell")
        model = ProductModel.objects.create(brand=brand, modelname="5440")
        self.product = Product.objects.create(descript="Dell Latitude", category=category, model=model)

    def _unit(self, serial):
        return ProductUnit.objects.create(
            product=self.product, serial_number=serial, status=ProductUnit.STATUS_AVAILABLE
        )

    def test_failed_change_log_rolls_back_reservation_header_edit(self):
        from apps.stock import services

        reservation = services.create_reservation_record(
            unit_ids=[self._unit("ATOM-R1").pk],
            reserved_for_type="internal",
            internal_name_input="Alex",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_reservation_record_header(reservation, reason="Edited reason")

        reservation.refresh_from_db()
        self.assertEqual(reservation.reason, "Original reason")
        self.assertFalse(RecordChange.objects.exists())

    def test_failed_change_log_rolls_back_issue_header_edit(self):
        from apps.stock import services

        issue = services.create_issue_record(
            unit_ids=[self._unit("ATOM-I1").pk],
            assigned_to_name_input="Alex",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_issue_record_header(issue, reason="Edited reason")

        issue.refresh_from_db()
        self.assertEqual(issue.reason, "Original reason")

    def test_failed_change_log_rolls_back_repair_header_edit(self):
        from apps.stock import services

        repair = services.create_repair_record(
            unit_ids=[self._unit("ATOM-P1").pk],
            repair_reason="Original reason",
            vendor_name_input="First Vendor",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_repair_record_header(
                    repair, repair_reason="Edited reason", vendor_name_input="Second Vendor"
                )

        repair.refresh_from_db()
        self.assertEqual((repair.repair_reason, repair.vendor.name), ("Original reason", "First Vendor"))
        # The vendor typed into the edit is rolled back with it.
        self.assertFalse(Supplier.objects.filter(name="Second Vendor").exists())
        self.assertFalse(RecordChange.objects.exists())

    def test_failed_change_log_rolls_back_client_return_header_edit(self):
        from apps.stock import services

        unit = self._unit("ATOM-C1")
        services.create_delivery_record(unit_ids=[unit.pk], client_name_input="Acme")
        client_return = services.create_client_return_record(
            unit_ids=[unit.pk],
            resolution=ClientReturnRecord.RESOLUTION_AVAILABLE,
            received_from="Original person",
            reason="Original reason",
        )

        with patch("apps.stock.services.log_record_changes", side_effect=RuntimeError("log failed")):
            with self.assertRaises(RuntimeError):
                services.update_client_return_record_header(
                    client_return, received_from="Edited person", reason="Edited reason"
                )

        client_return.refresh_from_db()
        self.assertEqual(
            (client_return.received_from, client_return.reason), ("Original person", "Original reason")
        )
        self.assertFalse(RecordChange.objects.exists())

    def test_every_update_service_is_atomic(self):
        import inspect
        from apps.stock import services

        for name, func in inspect.getmembers(services, inspect.isfunction):
            if name.startswith("update_"):
                self.assertTrue(
                    hasattr(func, "__wrapped__"),
                    f"services.{name} must be wrapped in @transaction.atomic",
                )
