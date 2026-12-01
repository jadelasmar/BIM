from django.contrib.auth.models import Permission, User
from django.utils import timezone

from ..selectors import delivery_record_count
from ..models import (
    Client,
    ClientReturnItem,
    ClientReturnRecord,
    DeliveryRecord,
    ProductUnit,
    RepairRecord,
    StockMovement,
)
from .helpers import InventoryApiTestCase


class ClientReturnApiTests(InventoryApiTestCase):
    def test_client_return_api_moves_sold_delivery_unit_to_available(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "reason": "Returned after replacement",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "notes": "Checked at counter",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        delivery.refresh_from_db()
        delivery_item.refresh_from_db()
        client_return = ClientReturnRecord.objects.get(pk=response.json()["id"])
        item = ClientReturnItem.objects.get(client_return=client_return, product_unit=unit)
        self.assertEqual(response.json()["return_number"][:9], f"RET-{timezone.localdate().year}-")
        self.assertEqual(client_return.delivery, delivery)
        self.assertEqual(client_return.customer_name, "Retail Client")
        self.assertEqual(client_return.client, delivery.client)
        self.assertEqual(client_return.received_by, user)
        self.assertEqual(client_return.total_units, 1)
        self.assertEqual(item.delivery_item, delivery_item)
        self.assertEqual(item.product, self.product)
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertIsNone(unit.sold_date)
        self.assertEqual(delivery.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertTrue(delivery_item.isactive)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_AVAILABLE)
        self.assertEqual(movement.delivery_record, delivery)
        self.assertEqual(movement.client_return_record, client_return)
        self.assertEqual(movement.performed_by, user)

    def test_client_return_api_derives_client_and_never_creates_one(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "client_name_input": "Harbor Logistics LLC",
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["client_id"], delivery.client_id)
        self.assertFalse(Client.objects.filter(name="Harbor Logistics LLC").exists())

    def test_client_return_rejects_non_sold_unit(self):
        self.client.force_login(self._flow_user())
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(ClientReturnRecord.objects.exists())

    def test_client_return_rejects_delivery_without_client(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery(with_client=False)

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn(
            "This delivery has no client. Fix the delivery's client first.",
            str(response.json()),
        )
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_client_return_rejects_units_from_different_clients(self):
        self.client.force_login(self._flow_user())
        ProductUnit.objects.create(product=self.product, serial_number="API-SECOND")
        unit_a, _d1, _i1 = self._sold_unit_with_delivery(customer_name="Client A")
        unit_b, _d2, _i2 = self._sold_unit_with_delivery(
            serial_number="API-SECOND", customer_name="Client B"
        )

        response = self._post_return([unit_a.pk, unit_b.pk])

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("different clients", str(response.json()))
        self.assertFalse(ClientReturnRecord.objects.exists())

    def test_client_return_rejects_client_that_does_not_match_latest_delivery(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery(customer_name="Client A")
        other = Client.objects.create(name="Client B")

        response = self._post_return([unit.pk], client=other.pk)

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("must match", str(response.json()))
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_client_return_to_repair_requires_a_vendor(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery()

        response = self._post_return([unit.pk], ProductUnit.STATUS_REPAIR)

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("repair_vendor", response.json())
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(RepairRecord.objects.exists())

    def test_client_return_to_available_does_not_need_a_vendor(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, _item = self._sold_unit_with_delivery()

        response = self._post_return([unit.pk])

        self.assertEqual(response.status_code, 201, response.content)

    def test_repair_return_to_original_client_creates_warranty_delivery(self):
        self.client.force_login(self._flow_user())
        unit, original_delivery, repair = self._warranty_repair()
        self.assertEqual(repair.vendor, self.supplier)
        self.assertEqual(repair.source_client, original_delivery.client)

        response = self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)
        self.assertTrue(warranty.is_warranty_return)
        self.assertEqual(warranty.client, original_delivery.client)
        self.assertEqual(warranty.invoice_number, "")
        self.assertEqual(warranty.status, DeliveryRecord.STATUS_COMPLETED)
        line = warranty.items.get()
        self.assertEqual(line.product_unit, unit)
        self.assertEqual(line.sale_price, 0)
        movement = StockMovement.objects.get(
            product_unit=unit, movement_type=StockMovement.TYPE_REPAIR_RETURNED_TO_CLIENT
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_REPAIR)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.delivery_record, warranty)
        self.assertEqual(movement.repair_record, repair)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit, to_status=ProductUnit.STATUS_AVAILABLE
            ).exists()
        )
        detail = self.client.get(f"/api/stock/repairs/{repair.pk}/").json()
        self.assertEqual(detail["return_delivery_number"], warranty.delivery_number)

    def test_repair_return_to_stock_ends_available_without_a_delivery(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, repair = self._warranty_repair()

        response = self._resolve_repair(repair, ProductUnit.STATUS_AVAILABLE)

        self.assertEqual(response.status_code, 200, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)
        self.assertFalse(DeliveryRecord.objects.filter(from_repair=repair).exists())

    def test_return_to_client_is_only_offered_for_repairs_from_a_client_return(self):
        self.client.force_login(self._flow_user())
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        response = self.client.post(
            "/api/stock/repairs/",
            {"repair_reason": "Bench test", "vendor": self.supplier.pk, "unit_ids": [unit.pk]},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get()

        response = self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(response.status_code, 400, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)

    def test_warranty_return_delivery_cannot_be_cancelled(self):
        self.client.force_login(self._flow_user())
        unit, _delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)

        response = self.client.post(
            f"/api/stock/deliveries/{warranty.pk}/cancel/",
            {"cancel_reason": "Mistake"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        warranty.refresh_from_db()
        unit.refresh_from_db()
        self.assertEqual(warranty.status, DeliveryRecord.STATUS_COMPLETED)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)

    def test_unit_with_two_delivery_lines_uses_the_latest_for_guards_and_returns(self):
        self.client.force_login(self._flow_user())
        unit, original_delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)
        warranty = DeliveryRecord.objects.get(from_repair=repair)

        self.assertEqual(unit.delivery_items.count(), 2)
        # The original sale is now history: it can no longer be cancelled/corrected.
        cancel = self.client.post(
            f"/api/stock/deliveries/{original_delivery.pk}/cancel/",
            {"cancel_reason": "Too late"},
            content_type="application/json",
        )
        self.assertEqual(cancel.status_code, 400, cancel.content)
        correction = self.client.patch(
            f"/api/stock/deliveries/{original_delivery.pk}/",
            {"delivery_date": "2026-01-01"},
            content_type="application/json",
        )
        self.assertEqual(correction.status_code, 400, correction.content)
        # The unit is sold again under the newer line, so it can be returned again.
        listing = self.client.get(
            "/api/stock/client-returns/returnable-units/", {"q": unit.serial_number}
        ).json()
        self.assertEqual(listing[0]["delivery_number"], warranty.delivery_number)
        self.assertEqual(listing[0]["blocked_reason"], "")
        second = self._post_return([unit.pk])
        self.assertEqual(second.status_code, 201, second.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_AVAILABLE)

    def test_warranty_returns_are_not_counted_as_deliveries(self):
        self.client.force_login(self._flow_user())
        _unit, _delivery, repair = self._warranty_repair()
        self._resolve_repair(repair, ProductUnit.STATUS_SOLD)

        self.assertEqual(DeliveryRecord.objects.count(), 2)
        self.assertEqual(delivery_record_count(), 1)

    def test_client_return_api_does_not_persist_new_client_on_save_failure(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        # An available (never-sold) unit -- client_return_record requires an active
        # sold unit, so this fails inside the service function after the new
        # client would otherwise have been created.
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "client_name_input": "Rollback Client Co",
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertFalse(Client.objects.filter(name="Rollback Client Co").exists())

    def test_client_return_api_moves_sold_delivery_unit_to_repair(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "return_date": str(timezone.localdate()),
                "reason": "Needs testing",
                "resolution": ProductUnit.STATUS_REPAIR,
                "repair_vendor": self.supplier.pk,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        unit.refresh_from_db()
        self.assertEqual(unit.status, ProductUnit.STATUS_REPAIR)
        self.assertIsNone(unit.sold_date)
        movement = StockMovement.objects.get(
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_REPAIR,
        )
        self.assertEqual(movement.from_status, ProductUnit.STATUS_SOLD)
        self.assertEqual(movement.to_status, ProductUnit.STATUS_REPAIR)
        repair = RepairRecord.objects.get(client_return__items__product_unit=unit)
        self.assertEqual(repair.vendor, self.supplier)
        self.assertEqual(repair.source, RepairRecord.SOURCE_CLIENT_RETURN)
        self.assertEqual(repair.source_client, delivery.client)

    def test_client_return_to_repair_can_create_a_new_supplier(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "received_from": "Client Receiver",
                "resolution": ProductUnit.STATUS_REPAIR,
                "repair_vendor_name_input": "Brand New Repair Supplier",
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        repair = RepairRecord.objects.get(client_return__items__product_unit=unit)
        self.assertEqual(repair.vendor.name, "Brand New Repair Supplier")

        # Sending to repair still needs a supplier one way or the other.
        from ..serializers import ClientReturnRecordSerializer

        missing = ClientReturnRecordSerializer(
            data={
                "resolution": ProductUnit.STATUS_REPAIR,
                "unit_ids": [unit.pk],
            }
        )
        self.assertFalse(missing.is_valid())
        self.assertIn("repair_vendor", missing.errors)

    def test_client_return_api_rejects_units_without_active_completed_delivery_item(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit = ProductUnit.objects.get(serial_number="API-AVAILABLE")
        unit.status = ProductUnit.STATUS_SOLD
        unit.sold_date = timezone.localdate()
        unit.save(update_fields=("status", "sold_date"))
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        unit.refresh_from_db()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(unit.status, ProductUnit.STATUS_SOLD)
        self.assertFalse(ClientReturnRecord.objects.exists())
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            ).exists()
        )

    def test_client_return_api_blocks_duplicate_or_changed_units(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "add_clientreturnrecord",
            "change_productunit",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        existing_return = ClientReturnRecord.objects.create(
            delivery=delivery,
            customer_name="Retail Client",
            resolution=ProductUnit.STATUS_AVAILABLE,
        )
        ClientReturnItem.objects.create(
            client_return=existing_return,
            delivery_item=delivery_item,
            product=self.product,
            product_unit=unit,
        )
        self.client.force_login(user)

        response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(ClientReturnRecord.objects.count(), 1)
        self.assertFalse(
            StockMovement.objects.filter(
                product_unit=unit,
                movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            ).exists()
        )

    def test_client_return_api_permissions_are_explicit(self):
        no_view_user = self._user_with_permissions("view_productunit")
        no_view_user.groups.clear()
        self.client.force_login(no_view_user)

        list_response = self.client.get("/api/stock/client-returns/")

        self.assertEqual(list_response.status_code, 403)

        create_user = User.objects.create_user(username="client-return-create", password="test-pass")
        create_user.user_permissions.add(
            Permission.objects.get(codename="view_clientreturnrecord"),
            Permission.objects.get(codename="add_clientreturnrecord"),
        )
        create_user.groups.clear()
        unit, delivery, _delivery_item = self._sold_unit_with_delivery()
        self.client.force_login(create_user)

        create_response = self.client.post(
            "/api/stock/client-returns/",
            {
                "delivery": delivery.pk,
                "customer_name": "Retail Client",
                "resolution": ProductUnit.STATUS_AVAILABLE,
                "unit_ids": [unit.pk],
            },
            content_type="application/json",
        )

        self.assertEqual(create_response.status_code, 403)

    def test_client_return_api_returns_list_detail_and_movement_history(self):
        user = self._user_with_permissions(
            "view_clientreturnrecord",
            "view_stockmovement",
        )
        unit, delivery, delivery_item = self._sold_unit_with_delivery()
        client_return = ClientReturnRecord.objects.create(
            delivery=delivery,
            customer_name="Retail Client",
            received_from="Client Receiver",
            reason="Returned after replacement",
            resolution=ProductUnit.STATUS_AVAILABLE,
            received_by=user,
        )
        ClientReturnItem.objects.create(
            client_return=client_return,
            delivery_item=delivery_item,
            product=self.product,
            product_unit=unit,
        )
        StockMovement.objects.create(
            product=self.product,
            product_unit=unit,
            movement_type=StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
            from_status=ProductUnit.STATUS_SOLD,
            to_status=ProductUnit.STATUS_AVAILABLE,
            performed_by=user,
            delivery_record=delivery,
            client_return_record=client_return,
            reference=client_return.return_number,
        )
        self.client.force_login(user)

        list_response = self.client.get("/api/stock/client-returns/", {"q": "Retail"})
        detail_response = self.client.get(f"/api/stock/client-returns/{client_return.pk}/")
        movements_response = self.client.get(f"/api/stock/products/{self.product.pk}/movements/")

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(list_response.json()[0]["return_number"], client_return.return_number)
        self.assertEqual(detail_response.status_code, 200)
        self.assertEqual(detail_response.json()["delivery"], delivery.pk)
        self.assertEqual(detail_response.json()["delivery_number"], delivery.delivery_number)
        self.assertEqual(detail_response.json()["items"][0]["delivery_item"], delivery_item.pk)
        self.assertEqual(detail_response.json()["items"][0]["serial_number"], "API-AVAILABLE")
        self.assertEqual(movements_response.status_code, 200)
        self.assertEqual(
            movements_response.json()[0]["movement_type"],
            StockMovement.TYPE_CLIENT_RETURNED_AVAILABLE,
        )
        self.assertEqual(movements_response.json()[0]["client_return"], client_return.pk)
        self.assertEqual(
            movements_response.json()[0]["client_return_number"],
            client_return.return_number,
        )
