from decimal import Decimal

from django.contrib.auth.models import User
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart

from apps.stock.models import DeliveryItem, DeliveryRecord, Product, ProductUnit
from apps.stock.tests.test_client_requests import ClientRequestTestCase


class LatestAmountTests(ClientRequestTestCase):
    def _amounts(self):
        product = Product.objects.get(pk=self.product.pk)
        return product.last_cost, product.last_sale_price

    def test_the_price_sent_by_the_screen_reaches_the_product_page(self):
        # Through the real requests: a field the serializer does not declare is
        # dropped without any error.
        self.client.force_login(User.objects.create_superuser("boss", password="x"))
        request = self._request()
        response = self.client.post(
            f"/api/stock/client-requests/{request.pk}/advance/",
            {
                "to_stage": "waiting_po",
                "po_sent_date": str(self.today),
                "line_prices": [{"line": self._line(request).pk, "price": "450"}],
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        product_url = f"/api/stock/products/{self.product.pk}/"
        self.assertEqual(self.client.get(product_url).json()["last_sale_price"], "450.00")
        edited = self.client.patch(product_url, {"last_cost": "300"}, content_type="application/json")
        self.assertEqual(edited.json()["last_cost"], "300.00", edited.content)
        # The edit form is multipart and sends an empty box as "".
        cleared = self.client.patch(
            product_url, encode_multipart(BOUNDARY, {"last_cost": ""}), content_type=MULTIPART_CONTENT
        )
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

    def test_the_po_email_price_is_kept_on_the_product(self):
        request = self._request()
        self._advance(
            request,
            "waiting_po",
            po_sent_date=self.today,
            line_prices=[{"line": self._line(request).pk, "price": "450"}],
        )
        self.assertEqual(self._amounts()[1], Decimal("450"))
