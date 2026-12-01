from django.contrib.auth.models import Permission, User
from django.utils import timezone

from ..models import Client, ProductUnit, ReservationItem, ReservationRecord, StockMovement
from .helpers import InventoryApiTestCase


class ReservationApiTests(InventoryApiTestCase):
    def test_reservation_api_creates_record_and_marks_units_reserved(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "internal",
                "internal_name_input": "Front Office POS refresh",
                "internal_kind_input": "department",
                "reason": "Hold for installation",
                "notes": "Install window pending",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        reservation = ReservationRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(response.json()["reservation_number"][:9], f"RSV-{timezone.localdate().year}-")
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(reservation.reserved_for, "Front Office POS refresh")
        self.assertEqual(reservation.reserved_by, user)
        self.assertIsNotNone(reservation.reserved_at)
        self.assertEqual(unit.status, ProductUnit.STATUS_RESERVED)
        item = ReservationItem.objects.get(reservation=reservation, product_unit=unit)
        self.assertTrue(item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.reference, reservation.reservation_number)
        self.assertEqual(movement.performed_by, user)

    def test_reservation_api_creates_new_client_and_supplier_from_name_input(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "client",
                "client_name_input": "Brand New Client",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        new_client = Client.objects.get(name="Brand New Client")
        reservation = ReservationRecord.objects.get(pk=response.json()["id"])
        self.assertEqual(reservation.reserved_for_client, new_client)
        self.assertEqual(reservation.reserved_for, "Brand New Client")

        # Editing the reservation can switch it to another brand-new supplier.
        edit = self.client.patch(
            f"/api/stock/reservations/{reservation.pk}/",
            {"reserved_for_type": "supplier", "supplier_name_input": "Brand New Supplier"},
            content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        reservation.refresh_from_db()
        self.assertEqual(reservation.reserved_for_type, ReservationRecord.TYPE_SUPPLIER)
        self.assertEqual(reservation.reserved_for_supplier.name, "Brand New Supplier")
        self.assertIsNone(reservation.reserved_for_client)

    def test_reservation_api_rejects_sold_reserved_and_inactive_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "add_reservationrecord",
            "change_productunit",
        )
        sold_unit = ProductUnit.objects.create(
            product=self.product,
            serial_number="RES-SOLD",
            status=ProductUnit.STATUS_SOLD,
            isactive=True,
        )
        reserved_unit = ProductUnit.objects.get(serial_number="API-RESERVED")
        inactive_unit = ProductUnit.objects.get(serial_number="API-INACTIVE")
        self.client.force_login(user)

        for unit in (sold_unit, reserved_unit, inactive_unit):
            response = self.client.post(
                "/api/stock/reservations/",
                {
                    "reserved_for_type": "internal",
                    "internal_name_input": "Blocked hold",
                    "internal_kind_input": "department",
                    "reason": "Not available",
                    "unit_ids": [unit.pk],
                },
                content_type="application/json",
            )
            self.assertEqual(response.status_code, 400, response.content)

        self.assertEqual(ReservationRecord.objects.count(), 0)
        self.assertFalse(StockMovement.objects.filter(movement_type=StockMovement.TYPE_RESERVED).exists())

    def test_reservation_api_returns_list_and_detail(self):
        user = self._user_with_permissions("view_reservationrecord")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
            notes="Keep charger attached",
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/reservations/", {"q": "Service"})
        detail_response = self.client.get(f"/api/stock/reservations/{reservation.pk}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 1)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["reservation_number"], reservation.reservation_number)
        self.assertEqual(detail_response.json()["reserved_for"], "Service desk")
        self.assertEqual(detail_response.json()["reserved_by_name"], user.username)
        self.assertEqual(detail_response.json()["total_units"], 1)
        self.assertEqual(detail_response.json()["items"][0]["product_unit"], unit.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(detail_response.json()["items"][0]["notes"], "Keep charger attached")

    def test_reservation_api_releases_active_reserved_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        item = ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "No longer needed"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        reservation.refresh_from_db()
        item.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_RELEASED)
        self.assertEqual(reservation.release_reason, "No longer needed")
        self.assertEqual(reservation.released_by, user)
        self.assertIsNotNone(reservation.released_at)
        self.assertFalse(item.isactive)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_RESERVED)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.reference, reservation.reservation_number)
        self.assertEqual(movement.reason, "No longer needed")

    def test_reservation_api_blocks_release_when_unit_was_changed(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Try release"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        reservation.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_ACTIVE)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
            ).exists()
        )

    def test_reservation_api_can_cancel_active_reservation_to_release_units(self):
        user = self._user_with_permissions(
            "view_reservationrecord",
            "change_reservationrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_RESERVED
        unit.save(update_fields=("status", "sold_date"))
        reservation = ReservationRecord.objects.create(
            reserved_for="Service desk",
            reason="Spare unit hold",
            reserved_by=user,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/cancel/",
            {"release_reason": "Wrong unit held"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200, response.content)
        reservation.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(reservation.status, ReservationRecord.STATUS_CANCELLED)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertTrue(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_RESERVATION_RELEASED,
                reason="Wrong unit held",
            ).exists()
        )

    def test_reservation_api_permissions_are_explicit(self):
        no_view_user = User.objects.create_user(username="reservation-no-view", password="test-pass")
        no_view_user.user_permissions.add(Permission.objects.get(codename="view_productunit"))
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)
        self.assertEqual(self.client.get("/api/stock/reservations/").status_code, 403)

        create_user = User.objects.create_user(username="reservation-create", password="test-pass")
        create_user.user_permissions.add(Permission.objects.get(codename="view_reservationrecord"))
        create_user.user_permissions.add(Permission.objects.get(codename="add_reservationrecord"))
        create_user.groups.clear()
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(create_user)
        create_response = self.client.post(
            "/api/stock/reservations/",
            {
                "reserved_for_type": "internal",
                "internal_name_input": "Missing product-unit permission",
                "internal_kind_input": "department",
                "reason": "Blocked",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )
        self.assertEqual(create_response.status_code, 403)

        release_user = User.objects.create_user(username="reservation-release", password="test-pass")
        release_user.user_permissions.add(Permission.objects.get(codename="view_reservationrecord"))
        release_user.user_permissions.add(Permission.objects.get(codename="change_reservationrecord"))
        release_user.groups.clear()
        reservation = ReservationRecord.objects.create(reserved_for="Service desk")
        self.client.force_login(release_user)
        release_response = self.client.post(
            f"/api/stock/reservations/{reservation.pk}/release/",
            {"release_reason": "Missing product-unit permission"},
            content_type="application/json",
        )
        self.assertEqual(release_response.status_code, 403)

    def test_product_movements_api_includes_reservation_movements(self):
        user = self._user_with_permissions("view_stockmovement")
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        reservation = ReservationRecord.objects.create(reserved_for="Front desk")
        StockMovement.objects.create(
            product=unit.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_RESERVED,
            from_status=ProductUnit.STATUS_AVAILABLE,
            to_status=ProductUnit.STATUS_RESERVED,
            performed_by=user,
            reservation_record=reservation,
            reference=reservation.reservation_number,
        )
        self.client.force_login(user)

        response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()[0]["movement_type"], StockMovement.TYPE_RESERVED)
        self.assertEqual(response.json()[0]["reservation"], reservation.pk)
        self.assertEqual(response.json()[0]["reservation_number"], reservation.reservation_number)
