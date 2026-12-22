from datetime import date

from django.utils import timezone

from ..models import (
    Client,
    DeliveryItem,
    DeliveryRecord,
    ProductUnit,
    RecordChange,
    ReservationRecord,
    StockMovement,
)
from .helpers import InventoryApiTestCase


class DeliveryApiTests(InventoryApiTestCase):
    def test_delivery_api_rejects_repair_units_directly(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)

    def test_delivery_api_creates_record_and_marks_units_sold(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Internal Department",
                "customer_name": "Internal Department",
                "delivery_date": str(timezone.localdate()),
                "notes": "For staff handover",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["delivery_number"][:9], f"DLV-{timezone.localdate().year}-")
        self.assertEqual(response.json()["customer_name"], "Internal Department")
        self.assertEqual(response.json()["total_units"], 1)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(unit.sold_date, timezone.localdate())
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.delivery_record.delivery_number, response.json()["delivery_number"])
        self.assertEqual(movement.performed_by, user)
        self.assertTrue(
            DeliveryRecord.objects.filter(
                delivery_number=response.json()["delivery_number"],
                items__product_unit=unit,
            ).exists()
        )

    def test_delivery_receiver_name_is_set_on_create_and_edits_are_logged(self):
        user = self._user_with_permissions(
            "add_deliveryrecord", "change_deliveryrecord", "view_deliveryrecord", "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        created = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Receiver Client",
                "customer_name": "Receiver Client",
                "receiver_name": "  Hassan  ",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()["receiver_name"], "Hassan")
        delivery = DeliveryRecord.objects.get(pk=created.json()["id"])

        edited = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"receiver_name": "Layla"},
            content_type="application/json",
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        self.assertEqual(edited.json()["receiver_name"], "Layla")
        change = RecordChange.objects.get(record_type="delivery", record_id=delivery.pk)
        self.assertEqual(
            (change.field_label, change.old_value, change.new_value), ("Receiver", "Hassan", "Layla")
        )
        self.assertEqual(change.changed_by, user)

        # Optional: clearing it is allowed.
        cleared = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/", {"receiver_name": ""}, content_type="application/json"
        )
        self.assertEqual(cleared.status_code, 200)
        delivery.refresh_from_db()
        self.assertEqual(delivery.receiver_name, "")

    def test_delivery_api_creates_record_with_invoice_number_and_sale_price(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Internal Department",
                "customer_name": "Internal Department",
                "invoice_number": "INV-2026-0007",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
                "unit_sale_prices": {str(unit.pk): "125.50"},
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        delivery = DeliveryRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(delivery.invoice_number, "INV-2026-0007")
        item = DeliveryItem.objects.get(delivery=delivery, product_unit=unit)
        self.assertEqual(item.sale_price, 125.50)
        self.assertEqual(response.json()["invoice_number"], "INV-2026-0007")
        self.assertEqual(response.json()["items"][0]["sale_price"], "125.50")

    def test_delivery_api_edits_invoice_number(self):
        user = self._user_with_permissions(
            "change_deliveryrecord",
            "view_deliveryrecord",
        )
        client_obj = Client.objects.create(name="Invoice Client")
        delivery = DeliveryRecord.objects.create(
            client=client_obj,
            customer_name=client_obj.name,
            invoice_number="75638/244",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"invoice_number": "75638/224"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        self.assertEqual(delivery.invoice_number, "75638/224")
        self.assertEqual(response.json()["invoice_number"], "75638/224")

    def test_correcting_the_client_changes_the_linked_client_and_is_logged(self):
        user = self._user_with_permissions("change_deliveryrecord", "view_deliveryrecord")
        old = Client.objects.create(name="Yasmine Bakery")
        new = Client.objects.create(name="Al Yasmine Bakery Beirut")
        delivery = DeliveryRecord.objects.create(client=old, customer_name=old.name)
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"client": new.pk},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        self.assertEqual(delivery.client, new)
        self.assertEqual(delivery.customer_name, "Al Yasmine Bakery Beirut")
        self.assertEqual(response.json()["client_name"], "Al Yasmine Bakery Beirut")
        changes = list(RecordChange.objects.filter(record_type="delivery", record_id=delivery.pk))
        self.assertEqual(
            [(c.field_label, c.old_value, c.new_value) for c in changes],
            [("Client", "Yasmine Bakery", "Al Yasmine Bakery Beirut")],
        )
        listed = self.client.get("/api/stock/deliveries/").json()
        row = next(r for r in listed if r["id"] == delivery.pk)
        self.assertEqual(row["client_name"], "Al Yasmine Bakery Beirut")

    def test_correcting_the_client_by_a_new_name_creates_or_finds_that_client(self):
        user = self._user_with_permissions("change_deliveryrecord", "view_deliveryrecord")
        old = Client.objects.create(name="Yasmine Bakery")
        existing = Client.objects.create(name="Known Client")
        delivery = DeliveryRecord.objects.create(client=old, customer_name=old.name)
        self.client.force_login(user)
        url = f"/api/stock/deliveries/{delivery.pk}/"

        created = self.client.patch(
            url, {"client_name_input": " Brand New Co "}, content_type="application/json"
        )
        found = self.client.patch(
            url, {"client_name_input": "Known Client"}, content_type="application/json"
        )

        self.assertEqual(created.status_code, 200, created.content)
        self.assertEqual(found.status_code, 200, found.content)
        self.assertTrue(Client.objects.filter(name="Brand New Co").exists())
        delivery.refresh_from_db()
        self.assertEqual(delivery.client, existing)
        self.assertEqual(delivery.customer_name, "Known Client")
        self.assertEqual(Client.objects.filter(name="Known Client").count(), 1)

    def test_correcting_an_unrelated_field_keeps_the_client(self):
        user = self._user_with_permissions("change_deliveryrecord", "view_deliveryrecord")
        old = Client.objects.create(name="Stay Client")
        delivery = DeliveryRecord.objects.create(client=old, customer_name=old.name)
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {"customer_name": "Stay Client", "notes": "n"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        self.assertEqual(delivery.client, old)
        self.assertEqual(Client.objects.count(), 1)

    def test_delivery_api_creates_delivery_from_client_reservation(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        client_obj = Client.objects.create(name="Reservation Client")
        unit, reservation, item = self._reserved_unit_for_client(user, client_obj)
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "customer_name": client_obj.name,
                "invoice_number": "INV-1",
                "delivery_date": str(timezone.localdate()),
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["from_reservation"], reservation.pk)
        self.assertEqual(response.json()["from_reservation_number"], reservation.reservation_number)
        reservation.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_DELIVERED)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.reservation_record, reservation)

        detail = self.client.get(f"/api/stock/reservations/{reservation.pk}/")
        self.assertEqual(detail.json()["status"], "delivered")
        self.assertEqual(
            detail.json()["delivery"]["delivery_number"],
            response.json()["delivery_number"],
        )

        # A delivered reservation can no longer be released.
        release = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Too late"},
            content_type="application/json",
        )
        self.assertEqual(release.status_code, 400)

    def test_delivery_from_reservation_rejects_partial_and_non_client_reservations(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        client_obj = Client.objects.create(name="Reservation Client")
        unit, reservation, _item = self._reserved_unit_for_client(user, client_obj)
        self.client.force_login(user)

        partial = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk, unit.pk + 999],
            },
            content_type="application/json",
        )
        self.assertEqual(partial.status_code, 400)

        reservation.reserved_for_type = ReservationRecord.TYPE_INTERNAL
        reservation.save(update_fields=("reserved_for_type",))
        internal = self.client.post(
            "/api/stock/deliveries/",
            {
                "client": client_obj.pk,
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(internal.status_code, 400)
        unit.refresh_from_db()
        reservation.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)

    def test_delivery_api_creates_new_client_from_name_input(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "client_name_input": "Coastal Retail Group",
                "delivery_date": str(timezone.localdate()),
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        new_client = Client.objects.get(name="Coastal Retail Group")
        self.assertEqual(response.json()["client"], new_client.pk)

    def test_delivery_api_requires_add_delivery_permission_to_create(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_requires_view_delivery_permission_to_list(self):
        user = self._user_with_permissions("view_productunit")
        user.groups.clear()
        self.client.force_login(user)

        response = self.client.get("/api/stock/deliveries/")

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_returns_single_record_detail(self):
        user = self._user_with_permissions("view_deliveryrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Internal Department",
            notes="For staff handover",
            created_by=user,
        )
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Delivered with charger",
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/deliveries/{delivery.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], delivery.pk)
        self.assertEqual(response.json()["delivery_number"], delivery.delivery_number)
        self.assertEqual(response.json()["customer_name"], "Internal Department")
        self.assertEqual(response.json()["created_by_name"], user.username)
        self.assertEqual(response.json()["total_units"], 1)
        self.assertEqual(response.json()["items"][0]["product"], self.product.pk)
        self.assertEqual(response.json()["items"][0]["product_name"], "Canon laser printer")
        self.assertEqual(response.json()["items"][0]["product_sku"], "LAS-CAN-L100")
        self.assertEqual(response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(response.json()["items"][0]["product_unit_status"], ProductUnit.STATUS_SOLD)
        self.assertEqual(response.json()["items"][0]["product_unit_status_label"], "Sold")
        self.assertEqual(response.json()["items"][0]["notes"], "Delivered with charger")

    def test_delivery_api_updates_safe_header_fields_and_item_notes(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Old Customer",
            notes="Old notes",
            created_by=user,
        )
        item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
            notes="Old item note",
        )
        self.client.force_login(user)

        response = self.client.patch(
            f"/api/stock/deliveries/{delivery.pk}/",
            {
                "customer_name": "New Customer",
                "delivery_date": "2026-07-05",
                "notes": "Updated notes",
                "delivery_number": "DLV-1999-9999",
                "created_by": None,
                "items": [
                    {
                        "id": item.pk,
                        "product": self.product.pk + 1000,
                        "product_unit": unit.pk + 1000,
                        "notes": "Updated item note",
                    }
                ],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.customer_name, "New Customer")
        self.assertEqual(str(delivery.delivery_date), "2026-07-05")
        self.assertEqual(delivery.notes, "Updated notes")
        self.assertNotEqual(delivery.delivery_number, "DLV-1999-9999")
        self.assertEqual(delivery.created_by, user)
        self.assertEqual(item.product, self.product)
        self.assertEqual(item.product_unit, unit)
        self.assertEqual(item.notes, "Updated item note")
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertEqual(str(unit.sold_date), "2026-07-05")

    def test_delivery_api_edits_after_a_unit_was_returned_unless_the_date_changes(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
        )
        # A unit that came back from the client is no longer an untouched sold unit.
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        delivery = DeliveryRecord.objects.create(
            customer_name="Returned Customer",
            delivery_date=date(2026, 7, 5),
            created_by=user,
        )
        DeliveryItem.objects.create(delivery=delivery, product=self.product, product_unit=unit)
        self.client.force_login(user)
        url = f"/api/stock/deliveries/{delivery.pk}/"

        # The detail page always sends the date, changed or not.
        unchanged = self.client.patch(
            url,
            {"delivery_date": "2026-07-05", "notes": "Updated notes"},
            content_type="application/json",
        )
        moved = self.client.patch(
            url,
            {"delivery_date": "2026-07-01"},
            content_type="application/json",
        )

        self.assertEqual(unchanged.status_code, 200, unchanged.content)
        self.assertEqual(moved.status_code, 400, moved.content)
        delivery.refresh_from_db()
        self.assertEqual(delivery.notes, "Updated notes")
        self.assertEqual(str(delivery.delivery_date), "2026-07-05")

    def test_delivery_api_cancels_when_linked_units_are_untouched_sold_units(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(
            customer_name="Cancel Customer",
            created_by=user,
        )
        item = DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "Wrong unit selected"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        delivery.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_CANCELLED)
        self.assertEqual(delivery.cancel_reason, "Wrong unit selected")
        self.assertEqual(delivery.cancelled_by, user)
        self.assertIsNotNone(delivery.cancelled_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertIsNone(unit.sold_date)
        self.assertTrue(unit.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_DELIVERY_CANCELLED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reason, "Wrong unit selected")
        self.assertEqual(movement.performed_by, user)

    def test_delivery_api_blocks_cancel_when_linked_unit_is_no_longer_sold(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_REPAIR
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(customer_name="Cancel Customer")
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "Wrong unit selected"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        delivery.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_DELIVERY_CANCELLED,
            ).exists()
        )

    def test_delivery_api_cancel_requires_product_unit_change_permission(self):
        user = self._user_with_permissions(
            "view_deliveryrecord",
            "change_deliveryrecord",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.save(update_fields=("status", "sold_date"))
        delivery = DeliveryRecord.objects.create(customer_name="Cancel Customer")
        DeliveryItem.objects.create(
            delivery=delivery,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/deliveries/{delivery.pk}/cancel/",
            {"cancel_reason": "No product unit permission"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_detail_requires_view_delivery_permission(self):
        user = self._user_with_permissions("view_productunit")
        user.groups.clear()
        delivery = DeliveryRecord.objects.create(customer_name="Internal Department")
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/deliveries/{delivery.pk}/")

        self.assertEqual(response.status_code, 403)

    def test_delivery_api_rejects_unavailable_units(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-RESERVED")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)

    def test_delivery_api_rejects_issued_units_directly(self):
        user = self._user_with_permissions(
            "add_deliveryrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_ISSUED
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {
                "customer_name": "Internal Department",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_ISSUED)

    def test_delivery_service_rejects_units_that_are_not_available(self):
        from django.core.exceptions import ValidationError

        from ..services import create_delivery_record

        unit = ProductUnit.objects.get(serial_number="API-RESERVED")

        with self.assertRaises(ValidationError):
            create_delivery_record(
                unit_ids=[unit.pk],
                customer_name="Internal Department",
            )

        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        self.assertFalse(DeliveryRecord.objects.exists())
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_DELIVERED,
            ).exists()
        )

    def test_delivery_api_requires_a_client_record(self):
        user = self._flow_user()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/deliveries/",
            {"customer_name": "Free text only", "unit_ids": [unit.pk]},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(DeliveryRecord.objects.exists())
