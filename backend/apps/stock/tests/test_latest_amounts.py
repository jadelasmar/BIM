from decimal import Decimal

from django.contrib.auth.models import User
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart

from apps.stock.models import DeliveryItem, DeliveryRecord, Product, ProductUnit
from apps.stock.tests.test_client_requests import ClientRequestTestCase


class LatestAmountTests(ClientRequestTestCase):
    def _amounts(self):
        product = Product.objects.get(pk=self.product.pk)
        return product.last_cost, product.last_sale_price

    def test_the_product_page_reads_and_corrects_the_amounts(self):
        self.client.force_login(User.objects.create_superuser("boss", password="x"))
        url = f"/api/stock/products/{self.product.pk}/"
        edited = self.client.patch(url, {"last_cost": "300"}, content_type="application/json")
        self.assertEqual(edited.json()["last_cost"], "300.00", edited.content)
        # The edit form is multipart and sends an empty box as "".
        cleared = self.client.patch(url, encode_multipart(BOUNDARY, {"last_cost": ""}), content_type=MULTIPART_CONTENT)
        self.assertIsNone(cleared.json()["last_cost"], cleared.content)

    def test_the_newest_cost_and_sale_price_stay_on_the_product(self):
        first = ProductUnit.objects.create(product=self.product, serial_number="A1", cost=Decimal("10"))
        ProductUnit.objects.create(product=self.product, serial_number="A2", cost=Decimal("12"))
        ProductUnit.objects.create(product=self.product, serial_number="A3")
        delivery = DeliveryRecord.objects.create(customer_name="Makhlouf")
        DeliveryItem.objects.create(delivery=delivery, product_unit=first, sale_price=Decimal("20"))
        # A later status change on an older unit does not bring its cost back.
        first.save()
        self.assertEqual(self._amounts(), (Decimal("12"), Decimal("20")))

    def test_receive_and_deliver_as_the_board_sends_them_update_the_product(self):
        self.client.force_login(User.objects.create_superuser("boss", password="x"))
        request = self._request()

        def post(url, body):
            response = self.client.post(url, body, content_type="application/json")
            self.assertEqual(response.status_code, 201, response.content)
            return response.json()

        self._advance(request, "waiting_po", po_sent_date=self.today)
        self._advance(request, "po_approved", po_approved_date=self.today, po_number="PO-1")
        self._advance(request, "ordered", order_date=self.today, supplier=self.supplier)
        post(
            "/api/stock/receiving-records/",
            {
                "supplier": self.supplier.pk,
                "received_date": str(self.today),
                "item_inputs": [
                    {
                        "product": self.product.pk,
                        "quantity": 1,
                        "auto_serial_count": 1,
                        "cost": "310",
                        "request_line": self._line(request).pk,
                    }
                ],
            },
        )
        self.assertEqual(self._amounts()[0], Decimal("310"))
        unit = ProductUnit.objects.get(product=self.product)
        reservation = unit.reservation_items.get(isactive=True).reservation
        post(
            "/api/stock/deliveries/",
            {
                "client": request.client_id,
                "from_reservation": reservation.pk,
                "unit_ids": [unit.pk],
                "delivery_date": str(self.today),
                "unit_sale_prices": {str(unit.pk): "450"},
            },
        )
        self.assertEqual(self._amounts(), (Decimal("310"), Decimal("450")))
